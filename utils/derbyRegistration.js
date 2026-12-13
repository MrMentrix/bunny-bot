// Derby registration: posting, reminders, closing and the staff checklist.
import { ChannelType, PermissionFlagsBits } from "discord.js";
import { HOODS, STAFF_CATEGORY_ID, startNote, TYPES, UPCOMING_CHANNEL } from "../config/derby.js";
import { openQuestionsThread } from "./registrationLock.js";
import { derbyKey, getDerby, mutate, readState, updateDerby } from "./derbyStore.js";
import {
  buildChecklist,
  buildRegistration,
  DAY,
  HOUR,
  nextStart,
  opensAt,
  reminderMessages,
  stamp,
} from "./derbyViews.js";

const CHECKLIST_NAME = "👮🏼‍♀️∣│derby-checklist";
// Sent `before` the start; skipped if the bot only gets to it more than `grace` later.
const REMINDERS = [
  { id: "24h", before: 24 * HOUR, grace: 2 * HOUR },
  { id: "3h", before: 3 * HOUR, grace: HOUR },
];
const WAIT_LIMIT = 24 * HOUR;
const UNKNOWN_MESSAGE = 10008;
const UNKNOWN_WEBHOOK = 10015;

export const hoodByKey = (key) => HOODS.find((hood) => hood.key === key);
const typeFor = (start) => readState().types[start];
const messageUrl = (guildId, post) => `https://discord.com/channels/${guildId}/${post.channelId}/${post.messageId}`;

// Posting and editing run one after another, so nothing is posted twice and the newest state wins.
let queue = Promise.resolve();
function serial(task) {
  const result = queue.catch(() => {}).then(task);
  queue = result;
  return result;
}

export const findChannel = (guild, part) =>
  guild.channels.cache.find(
    (c) =>
      (c.type === ChannelType.GuildText || c.type === ChannelType.GuildAnnouncement) &&
      c.parentId !== STAFF_CATEGORY_ID &&
      c.name.toLowerCase().includes(part)
  );

// The bot's own webhook in the channel (needed for buttons), dressed like an existing webhook.
async function styledWebhook(guild, channel, pattern, fallback) {
  const hooks = await guild.fetchWebhooks();
  const style = hooks.find((hook) => pattern.test(hook.name));
  const hook =
    hooks.find((h) => h.channelId === channel.id && h.owner?.id === guild.client.user.id) ??
    (await channel.createWebhook({ name: "Bunny Notices" }));
  return { hook, as: { username: style?.name ?? fallback, avatarURL: style?.avatarURL({ size: 256 }) ?? undefined } };
}

export const grandMaster = (guild, channel) => styledWebhook(guild, channel, /grand\s*master/i, "Grand Master");

// Resolves to { status: "posted" | "exists" | "no-channel", url }. `manual` also replaces a deleted post.
export function openRegistration(guild, hood, start, { manual = false, now = Date.now() } = {}) {
  return serial(async () => {
    const old = getDerby(guild.id, hood.key, start)?.post;
    let ping = true;
    if (old) {
      if (!manual) return { status: "exists" };
      if (old.messageId) {
        const channel = guild.channels.cache.get(old.channelId);
        const gone = !channel || (await channel.messages.fetch(old.messageId).then(() => false, (e) => e.code === UNKNOWN_MESSAGE));
        if (!gone) return { status: "exists", url: messageUrl(guild.id, old) };
        ping = false;
      }
    }
    const channel = findChannel(guild, hood.registrationChannel);
    if (!channel) return { status: "no-channel" };
    const { hook, as } = await grandMaster(guild, channel);

    // Claim before sending: after a crash in between, the scheduler does not post a second time.
    const derby = updateDerby(guild.id, hood.key, start, (d) => {
      d.post = { channelId: channel.id, at: now };
      d.closed = false;
    });
    let message;
    try {
      message = await hook.send({
        ...as,
        ...buildRegistration(hood, derby, typeFor(start)),
        content: `<@&${hood.roleId}>`,
        allowedMentions: { parse: [], roles: ping ? [hood.roleId] : [] },
      });
    } catch (error) {
      updateDerby(guild.id, hood.key, start, (d) => {
        d.post = old;
      });
      throw error;
    }
    const saved = updateDerby(guild.id, hood.key, start, (d) => {
      d.post = { channelId: channel.id, messageId: message.id, webhookId: hook.id, at: now };
    });
    await openQuestionsThread(channel, message.id).catch((error) => console.error("Questions thread failed:", error.message));
    console.log(`Posted the ${hood.name} derby registration for ${new Date(start).toISOString()}.`);
    await updateChecklist(guild, hood, start).catch((error) => console.error("Failed to post the derby checklist:", error.message));
    return { status: "posted", url: messageUrl(guild.id, saved.post) };
  });
}

async function editRegistration(guild, hood, start, closed) {
  const derby = getDerby(guild.id, hood.key, start);
  if (!derby?.post?.messageId) return;
  const hook = (await guild.fetchWebhooks()).find((h) => h.id === derby.post.webhookId);
  if (!hook) throw Object.assign(new Error("The registration webhook is gone."), { code: UNKNOWN_WEBHOOK });
  await hook.editMessage(derby.post.messageId, {
    ...buildRegistration(hood, derby, typeFor(start), closed),
    allowedMentions: { parse: [] },
  });
}

export const refreshRegistration = (guild, hood, start, now = Date.now()) =>
  serial(() => editRegistration(guild, hood, start, now >= start));

export async function checklistChannel(guild) {
  const category = guild.channels.cache.get(STAFF_CATEGORY_ID);
  if (!category) return null;
  let channel =
    guild.channels.cache.get(readState().checklistChannels?.[guild.id]) ??
    guild.channels.cache.find((c) => c.parentId === category.id && c.name.endsWith("derby-checklist"));
  if (!channel) {
    channel = await guild.channels.create({ name: CHECKLIST_NAME, type: ChannelType.GuildText, parent: category, reason: "Derby checklist" });
    if (channel.permissionsFor(guild.roles.everyone).has(PermissionFlagsBits.ViewChannel)) {
      await channel.permissionOverwrites.edit(guild.roles.everyone, { ViewChannel: false });
    }
    console.log(`Created the derby checklist channel ${channel.id}.`);
  }
  mutate((state) => {
    (state.checklistChannels ??= {})[guild.id] = channel.id;
  });
  return channel;
}

// Creates or edits the checklist message; does nothing if it would not change. Not queued itself.
async function updateChecklist(guild, hood, start) {
  const derby = getDerby(guild.id, hood.key, start);
  if (!derby?.post) return;
  const channel = await checklistChannel(guild);
  if (!channel) return;
  const members = guild.roles.cache.get(hood.roleId)?.members;
  const missing = [...(members?.values() ?? [])]
    .filter((m) => !m.user.bot && !derby.answers[m.id])
    .map((m) => m.displayName)
    .sort((a, b) => a.localeCompare(b));
  const payload = buildChecklist(hood, derby, typeFor(start), missing);
  const hash = JSON.stringify([payload.embeds, payload.components]);
  if (derby.checklist?.hash === hash) return;

  let message = null;
  if (derby.checklist) {
    message = await channel.messages.fetch(derby.checklist.messageId).catch((error) => {
      if (error.code === UNKNOWN_MESSAGE) return null;
      throw error; // a passing error must not create a second checklist
    });
  }
  message = message ? await message.edit(payload) : await channel.send(payload);
  updateDerby(guild.id, hood.key, start, (d) => {
    d.checklist = { messageId: message.id, hash };
  });
}

export const refreshChecklist = (guild, hood, start) => serial(() => updateChecklist(guild, hood, start));

// All members, or null if the list is incomplete and it's worth trying again later.
export async function allMembers(guild, mayRetry) {
  try {
    return await guild.members.fetch({ time: 20_000 });
  } catch (error) {
    console.error("Derby: could not load all members:", error.message);
    const cache = guild.members.cache;
    return mayRetry && cache.size < guild.memberCount * 0.95 ? null : cache;
  }
}

async function sendReminder(guild, hood, derby, reminder, now) {
  const end = Math.min(derby.start - reminder.before + reminder.grace, derby.start);
  const members = await allMembers(guild, end - now > 10 * 60 * 1000);
  if (!members) return;
  const answers = getDerby(guild.id, hood.key, derby.start).answers;
  const ids = [...members.values()]
    .filter((m) => !m.user.bot && m.roles.cache.has(hood.roleId) && !answers[m.id])
    .map((m) => m.id);
  const mark = (value) =>
    updateDerby(guild.id, hood.key, derby.start, (d) => {
      if (value) d.reminders[reminder.id] = value;
      else delete d.reminders[reminder.id];
    });
  const channel = guild.channels.cache.get(derby.post.channelId);
  if (!ids.length || !channel) return mark(now);

  const { hook, as } = await grandMaster(guild, channel);
  const intro =
    `⏰ **Derby registration closes ${stamp(derby.start, "R")}!** ` +
    `Please [answer here](${messageUrl(guild.id, derby.post)}), even if you're opting out.\n` +
    startNote(typeFor(derby.start));
  mark(now); // before sending, so a restart never pings twice
  let sent = 0;
  try {
    for (const message of reminderMessages(intro, ids)) {
      await hook.send({ ...as, ...message });
      sent++;
    }
  } catch (error) {
    if (!sent) mark(null);
    throw error;
  }
  console.log(`Sent the ${reminder.id} derby reminder to ${ids.length} member(s).`);
}

async function closeRegistration(guild, hood, derby, now) {
  try {
    await editRegistration(guild, hood, derby.start, true);
  } catch (error) {
    // Try again next minute, unless the post is gone or it keeps failing.
    if (![UNKNOWN_MESSAGE, UNKNOWN_WEBHOOK].includes(error.code) && now < derby.start + DAY) throw error;
  }
  updateDerby(guild.id, hood.key, derby.start, (d) => {
    d.closed = true;
  });
}

// Everything due at `now`. Safe to call as often as wanted.
export async function tick(guild, now = Date.now()) {
  for (const hood of HOODS) {
    if (!guild.roles.cache.has(hood.roleId)) continue;
    const attempt = (what, task) => task().catch((error) => console.error(`Derby ${what} failed:`, error.message));

    const upcoming = nextStart(now);
    // Waits for /registration upcoming; without a type it opens anyway once only 24 hours (Monday 08:00 UTC) are left.
    const ready = typeFor(upcoming) || now >= upcoming - WAIT_LIMIT;
    if (ready && now >= opensAt(upcoming) && !getDerby(guild.id, hood.key, upcoming)?.post) {
      await attempt("registration", () => openRegistration(guild, hood, upcoming, { now }));
    }

    for (const [key, derby] of Object.entries(readState().derbies)) {
      if (key !== derbyKey(guild.id, hood.key, derby.start) || !derby.post?.messageId) continue;
      if (now >= derby.start && !derby.closed) {
        await attempt("closing", () => serial(() => closeRegistration(guild, hood, derby, now)));
      }
      for (const reminder of REMINDERS) {
        const due = derby.start - reminder.before;
        // Not for a registration that was only opened after the reminder time.
        if (now < due || now >= due + reminder.grace || now >= derby.start) continue;
        if (derby.post.at > due || getDerby(guild.id, hood.key, derby.start).reminders[reminder.id]) continue;
        await attempt("reminder", () => serial(() => sendReminder(guild, hood, derby, reminder, now)));
      }
      // Picks up role changes and anything that failed before, until the derby ends.
      if (now < derby.start + 6 * DAY) await attempt("checklist", () => refreshChecklist(guild, hood, derby.start));
    }
  }
}

// Stores the type of the upcoming derby and updates what's already posted.
export async function setType(guild, type, now = Date.now()) {
  const start = nextStart(now);
  mutate((state) => {
    for (const old of Object.keys(state.types)) if (Number(old) < now - 60 * DAY) delete state.types[old];
    state.types[start] = type;
  });
  const failed = [];
  for (const hood of HOODS) {
    if (!getDerby(guild.id, hood.key, start)?.post) {
      // The type was the last thing missing: open the registration now if it's time.
      if (now >= opensAt(start)) {
        await openRegistration(guild, hood, start, { now }).catch((error) => {
          console.error("Failed to open the derby registration:", error.message);
          failed.push(hood.name);
        });
      }
      continue;
    }
    await refreshRegistration(guild, hood, start, now).catch((error) => {
      console.error("Failed to update the derby registration:", error.message);
      failed.push(hood.name);
    });
    await refreshChecklist(guild, hood, start).catch((error) => console.error("Failed to update the derby checklist:", error.message));
  }
  return { start, failed };
}

export async function postDerbyPhoto(guild, type, start, photo) {
  const channel = findChannel(guild, UPCOMING_CHANNEL);
  if (!channel) throw new Error(`No channel with "${UPCOMING_CHANNEL}" in its name.`);
  const { hook, as } = await styledWebhook(guild, channel, /alfred/i, "Alfred");
  const role = guild.roles.cache.find((r) => /upcoming\s*events/i.test(r.name));
  await hook.send({
    ...as,
    content: `${role ? `<@&${role.id}> ` : ""}**Next derby: ${TYPES[type]}** · starts ${stamp(start)}`,
    files: [{ attachment: photo.url, name: photo.name }],
    allowedMentions: { parse: [], roles: role ? [role.id] : [] },
  });
  return channel;
}

let running = false;
export function startDerbyRegistration(client) {
  const run = async () => {
    if (running) return;
    running = true;
    for (const guild of client.guilds.cache.values()) {
      await tick(guild).catch((error) => console.error("Derby scheduler failed:", error.message));
    }
    running = false;
  };
  // Not right at startup: the role counters are loading all members then.
  setTimeout(run, 45_000);
  setInterval(run, 60_000);
}
