// Violation warnings: the staff lists after derby start and end, and giving and removing warnings.
// Only staff give warnings; the bot just lists who might need one.
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
  PermissionFlagsBits,
  SnowflakeUtil,
} from "discord.js";
import { openTicketChannel } from "../commands/ticket.js";
import { HOODS, VIOLATIONS } from "../config/derby.js";
import { allMembers, checklistChannel, findChannel, hoodByKey } from "./derbyRegistration.js";
import {
  addWarning,
  derbyKey,
  getDerby,
  getWarning,
  getWarnings,
  readState,
  updateDerby,
  updateWarnings,
} from "./derbyStore.js";
import { buildViolationList, DAY, LIST_PAGE, stamp } from "./derbyViews.js";
import { ticketRow } from "./ticketButtons.js";
import { deleteTicket, getAllTickets } from "./ticketStore.js";

const UNKNOWN_MEMBER = 10007;
const DERBY_LENGTH = 6 * DAY; // Tuesday 08:00 to Monday 08:00 UTC
const LIST_DUE = { answer: (start) => start, tasks: (start) => start + DERBY_LENGTH };
const REASONS = {
  answer: (hood, start) => `No answer to the ${hood.name} derby registration (derby of ${stamp(start, "D")}).`,
  tasks: (hood, start) => `Opted in, but no image in the ${hood.name} task log (derby of ${stamp(start, "D")}).`,
};

// Warnings and list changes run one after another, so nothing happens twice.
let queue = Promise.resolve();
function serial(task) {
  const result = queue.catch(() => {}).then(task);
  queue = result;
  return result;
}

const isStaff = (interaction) => interaction.memberPermissions.has(PermissionFlagsBits.ManageMessages);
const staffName = (interaction) => interaction.member.displayName;
const tell = (interaction, content, components = []) =>
  interaction.followUp({ content, components, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });

/* ---------- lists ---------- */

const isImage = (file) => file.contentType?.startsWith("image/") || /\.(png|jpe?g|gif|webp|heic|heif)$/i.test(file.name ?? "");
const hasImage = (message) =>
  [message, ...(message.messageSnapshots?.values() ?? [])].some((m) => [...(m.attachments?.values() ?? [])].some(isImage));

// Who posted an image in the task log between `from` and `to`. Throws unless the whole period could be read.
async function taskPosters(guild, hood, from, to) {
  const channel = findChannel(guild, hood.taskLogChannel);
  if (!channel) throw new Error(`No channel with "${hood.taskLogChannel}" in its name.`);
  // Without these permissions Discord can answer with an empty list instead of an error.
  const needed = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory];
  if (!channel.permissionsFor(guild.members.me)?.has(needed)) throw new Error("I can't read the task log history.");

  const posters = new Set();
  let before = String(SnowflakeUtil.generate({ timestamp: to }));
  for (;;) {
    const batch = [...(await channel.messages.fetch({ limit: 100, before, cache: false })).values()];
    for (const message of batch) {
      const at = message.createdTimestamp;
      if (at >= from && at < to && hasImage(message)) posters.add(message.author.id);
    }
    if (batch.length < 100) return posters;
    const oldest = batch.reduce((a, b) => (BigInt(a.id) < BigInt(b.id) ? a : b));
    if (oldest.createdTimestamp < from) return posters;
    before = oldest.id;
  }
}

// Who belongs on a list, as [member], or null if it's worth trying again later.
async function candidates(guild, hood, derby, kind) {
  const members = await allMembers(guild, true);
  if (!members) return null;
  if (kind === "answer") {
    return [...members.values()].filter(
      (m) => !m.user.bot && m.roles.cache.has(hood.roleId) && !derby.answers[m.id] && !(m.joinedTimestamp > derby.start)
    );
  }
  const optedIn = Object.entries(derby.answers)
    .filter(([id, answer]) => answer.status === "in" && members.get(id) && !members.get(id).user.bot)
    .map(([id]) => members.get(id));
  if (!optedIn.length) return [];
  const posted = await taskPosters(guild, hood, derby.start, derby.start + DERBY_LENGTH);
  return optedIn.filter((m) => !posted.has(m.id));
}

// Members with the hood role who haven't answered the registration of the derby starting at `start`.
export async function unregistered(guild, hood, start) {
  const derby = getDerby(guild.id, hood.key, start);
  if (!derby?.post) return null;
  const found = await candidates(guild, hood, derby, "answer");
  return found?.map((m) => m.displayName).sort((a, b) => a.localeCompare(b)) ?? null;
}

// Live check for /derby check: opted-in members without a task log image so far. Declined/unanswered members are never counted.
export async function missingTaskLogs(guild, hood, start) {
  const derby = getDerby(guild.id, hood.key, start);
  if (!derby) return null;
  if (readState().types?.[start] === "chill") return [];
  const found = await candidates(guild, hood, derby, "tasks");
  return found?.map((m) => m.displayName).sort((a, b) => a.localeCompare(b)) ?? null;
}

async function postList(guild, hood, start, kind, now) {
  const save = (change) => updateDerby(guild.id, hood.key, start, change);
  let derby = getDerby(guild.id, hood.key, start);
  const channel = await checklistChannel(guild);
  if (!channel) return;

  if (!derby.lists?.[kind]) {
    const found = await candidates(guild, hood, derby, kind);
    if (!found) return;
    found.sort((a, b) => a.displayName.localeCompare(b.displayName));
    const pages = [];
    for (let i = 0; i < found.length; i += LIST_PAGE) pages.push({ ids: found.slice(i, i + LIST_PAGE).map((m) => m.id) });
    derby = save((d) => {
      (d.lists ??= {})[kind] = {
        at: now,
        done: !pages.length,
        members: Object.fromEntries(found.map((m) => [m.id, { name: m.displayName }])),
        pages,
      };
    });
  }

  const list = derby.lists[kind];
  for (const [index, page] of list.pages.entries()) {
    if (page.claimed) continue;
    const mark = (change) => save((d) => change(d.lists[kind].pages[index]));
    mark((p) => (p.claimed = true)); // before sending, so a restart never posts twice
    let message;
    try {
      message = await channel.send(buildViolationList(hood, start, kind, list, index));
    } catch (error) {
      mark((p) => delete p.claimed);
      throw error;
    }
    mark((p) => (p.messageId = message.id));
  }
  if (list.pages.length) {
    save((d) => (d.lists[kind].done = true));
    console.log(`Posted the ${hood.name} "${kind}" violation list (${Object.keys(list.members).length} member(s)).`);
  }
}

// Everything due at `now`. Safe to call as often as wanted.
export async function tickViolations(guild, now = Date.now()) {
  for (const hood of HOODS) {
    if (!guild.roles.cache.has(hood.roleId)) continue;
    for (const [key, derby] of Object.entries(readState().derbies)) {
      if (key !== derbyKey(guild.id, hood.key, derby.start) || !derby.post?.messageId) continue;
      for (const [kind, due] of Object.entries(LIST_DUE)) {
        // A chill derby has no task logs, so nobody is listed for missing ones.
        if (kind === "tasks" && readState().types?.[derby.start] === "chill") continue;
        const at = due(derby.start);
        // Lists that were due more than a day ago are skipped.
        if (now < at || now >= at + DAY || derby.lists?.[kind]?.done) continue;
        await serial(() => postList(guild, hood, derby.start, kind, now)).catch((error) =>
          console.error(`Derby "${kind}" violation list failed:`, error.message)
        );
      }
    }
  }
}

let running = false;
export function startDerbyViolations(client) {
  const run = async () => {
    if (running) return;
    running = true;
    for (const guild of client.guilds.cache.values()) {
      await tickViolations(guild).catch((error) => console.error("Derby violation scheduler failed:", error.message));
    }
    running = false;
  };
  setTimeout(run, 80_000);
  setInterval(run, 60_000);
}

/* ---------- warnings ---------- */

const violationRole = (guild, kind) => guild.roles.cache.find((role) => VIOLATIONS[kind].role.test(role.name));

const removeButton = (warning) =>
  new ButtonBuilder().setCustomId(`derby:unwarn:${warning.id}`).setLabel("Remove warning").setStyle(ButtonStyle.Secondary);

// The member's open violation ticket, forgetting tickets whose channel is gone.
function openViolationTicket(guild, userId) {
  for (const [channelId, ticket] of Object.entries(getAllTickets())) {
    if (ticket.type !== "violation" || ticket.guildId !== guild.id || ticket.creatorId !== userId) continue;
    const channel = guild.channels.cache.get(channelId);
    if (channel) return channel;
    deleteTicket(channelId);
  }
  return null;
}

// Puts the warning into the member's violation ticket, opening one if needed.
async function ticketFor(guild, member, warning) {
  let channel = openViolationTicket(guild, member.id);
  const isNew = !channel;
  channel ??= await openTicketChannel(guild, "violation", member.user, null, warning.kind);
  const row = isNew ? ticketRow(removeButton(warning)) : new ActionRowBuilder().addComponents(removeButton(warning));
  await channel.send({
    content: [
      `⚠️ **${VIOLATIONS[warning.kind].label}** warning for <@${member.id}>`,
      `**Reason:** ${warning.reason}`,
      `**Given by:** ${warning.byName} · ${stamp(warning.at, "D")}`,
      "It's removed after your next successful derby or at staff's discretion. You can talk it over with staff here.",
    ].join("\n"),
    components: [row],
    allowedMentions: { parse: [] },
  });
  return { channel, isNew };
}

// Resolves to { status: "warned" | "duplicate" | "failed", text, components, warning }. Not queued itself.
async function giveWarning(guild, { userId, kind, reason, source, hoodKey = null, start = null, staff }) {
  const { label } = VIOLATIONS[kind];
  const failed = (why) => ({ status: "failed", text: `${why} Nothing was recorded.` });
  const member = await guild.members.fetch(userId).catch(() => null);
  if (!member) return failed("I can't find that member on the server.");
  if (member.user.bot) return failed("Bots can't be warned.");

  const duplicate = getWarnings(guild.id, userId).find((w) =>
    source === "manual"
      ? !w.removed && w.source === source && w.kind === kind && w.reason.toLowerCase() === reason.toLowerCase()
      : w.source === source && w.hood === hoodKey && w.derbyStart === start
  );
  if (duplicate) {
    return { status: "duplicate", warning: duplicate, text: `${member.displayName} was already warned for this by ${duplicate.byName}.` };
  }

  const role = violationRole(guild, kind);
  if (!role) return failed(`I can't find a ${label} role on this server.`);
  const cannot = `I can't assign the **${role.name}** role. Check that I have Manage Roles and that my role is above it.`;
  if (!role.editable) return failed(cannot);
  try {
    await member.roles.add(role, `${label} warning by ${staff.name}`);
  } catch (error) {
    console.error("Failed to add a violation role:", error.message);
    return failed(cannot);
  }

  const warning = addWarning({
    guildId: guild.id,
    userId,
    name: member.displayName,
    kind,
    reason,
    source,
    hood: hoodKey,
    derbyStart: start,
    at: Date.now(),
    by: staff.id,
    byName: staff.name,
    removed: null,
  });
  const lines = [`⚠️ ${member.displayName} got a **${label}** warning.`];

  let ticket = null;
  try {
    ticket = await ticketFor(guild, member, warning);
    lines.push(ticket.isNew ? `Ticket opened: <#${ticket.channel.id}>` : `Added to their open ticket: <#${ticket.channel.id}>`);
  } catch (error) {
    console.error("Failed to open a violation ticket:", error.message);
    lines.push("❌ I couldn't open or post in a ticket. The warning stays; please contact them yourself.");
  }

  try {
    await member.send({
      content: [
        `You've received a **${label}** warning in ${guild.name}.`,
        `**Reason:** ${reason}`,
        "It will be removed after your next successful derby or at staff's discretion.",
        ticket ? `A ticket has been opened where you can talk with staff: <#${ticket.channel.id}>` : "Staff will be in touch about it.",
      ].join("\n"),
      allowedMentions: { parse: [] },
    });
  } catch (error) {
    console.error("Failed to DM a violation warning:", error.message);
    lines.push("❌ I couldn't DM them (their DMs may be closed). The warning stays.");
  }

  // Without a ticket message the button has to be here.
  const components = ticket ? [] : [new ActionRowBuilder().addComponents(removeButton(warning))];
  return { status: "warned", warning, text: lines.join("\n"), components };
}

// The list behind a button or menu, or null if it can't be used any more.
function listFor(interaction) {
  const [, , hoodKey, startText, kind] = interaction.customId.split(":");
  const hood = hoodByKey(hoodKey);
  const start = Number(startText);
  const list = hood && getDerby(interaction.guildId, hood.key, start)?.lists?.[kind];
  return list ? { hood, start, kind } : null;
}

// Redraws the list message that was used, from the newest state.
async function redraw(interaction, { hood, start, kind }) {
  const list = getDerby(interaction.guildId, hood.key, start).lists[kind];
  const page = list.pages.findIndex((p) => p.messageId === interaction.message.id);
  if (page >= 0) return interaction.editReply(buildViolationList(hood, start, kind, list, page));
  // The message ID is unknown after a crash right after sending; the menu or button tells the page too.
  const [, action, , , , last] = interaction.customId.split(":");
  const lost = action === "excuse" ? Number(last) : list.pages.findIndex((p) => p.ids.includes(last));
  if (list.pages[lost]) await interaction.editReply(buildViolationList(hood, start, kind, list, lost));
}

async function listInteraction(interaction, action) {
  if (!isStaff(interaction)) {
    return interaction.reply({ content: "Only staff can do that.", flags: MessageFlags.Ephemeral });
  }
  const target = listFor(interaction);
  if (!target) return interaction.reply({ content: "This list is no longer active.", flags: MessageFlags.Ephemeral });
  await interaction.deferUpdate();
  await serial(async () => {
    const result = await action(target);
    await redraw(interaction, target).catch((error) => console.error("Failed to update a violation list:", error.message));
    await tell(interaction, result.text, result.components);
  });
}

const entryOf = (guildId, { hood, start, kind }, userId) => getDerby(guildId, hood.key, start).lists[kind].members[userId];

function markEntry(guildId, { hood, start, kind }, userId, status, by) {
  updateDerby(guildId, hood.key, start, (d) => Object.assign(d.lists[kind].members[userId], { status, by }));
}

export const handleWarnButton = (interaction) =>
  listInteraction(interaction, async (target) => {
    const userId = interaction.customId.split(":")[5];
    const entry = entryOf(interaction.guildId, target, userId);
    if (!entry) return { text: "That member isn't on this list." };
    if (entry.status) return { text: `${entry.name} was already ${entry.status} by ${entry.by}.` };
    const result = await giveWarning(interaction.guild, {
      userId,
      kind: "community",
      reason: REASONS[target.kind](target.hood, target.start),
      source: target.kind,
      hoodKey: target.hood.key,
      start: target.start,
      staff: { id: interaction.user.id, name: staffName(interaction) },
    });
    if (result.status !== "failed") markEntry(interaction.guildId, target, userId, "warned", result.warning.byName);
    return result;
  });

export const handleExcuse = (interaction) =>
  listInteraction(interaction, async (target) => {
    const excused = [];
    for (const userId of interaction.values) {
      const entry = entryOf(interaction.guildId, target, userId);
      if (!entry || entry.status) continue;
      markEntry(interaction.guildId, target, userId, "excused", staffName(interaction));
      excused.push(entry.name);
    }
    return { text: excused.length ? `Excused: ${excused.join(", ")}` : "Nobody left to excuse there." };
  });

// /derby warn (the reply is already deferred)
export async function manualWarning(interaction) {
  const reason = interaction.options.getString("reason").trim();
  if (!reason) return interaction.editReply("Please give a reason.");
  const result = await serial(() =>
    giveWarning(interaction.guild, {
      userId: interaction.options.getUser("member").id,
      kind: interaction.options.getString("type"),
      reason,
      source: "manual",
      staff: { id: interaction.user.id, name: staffName(interaction) },
    })
  );
  await interaction.editReply({ content: result.text, components: result.components ?? [], allowedMentions: { parse: [] } });
}

/* ---------- removing ---------- */

// The member, null if they left, or a thrown error if Discord couldn't tell.
const memberOrGone = (guild, userId) =>
  guild.members.fetch(userId).catch((error) => {
    if (error.code === UNKNOWN_MEMBER) return null;
    throw error;
  });

// Takes the role away; resolves to the reason if that isn't possible.
async function takeRole(guild, member, kind, by) {
  const role = violationRole(guild, kind);
  if (!role) return `I can't find a ${VIOLATIONS[kind].label} role on this server.`;
  if (!member?.roles.cache.has(role.id)) return null;
  const cannot = `I can't remove the **${role.name}** role. Check that I have Manage Roles and that my role is above it.`;
  if (!role.editable) return cannot;
  try {
    await member.roles.remove(role, `Warning removed by ${by}`);
  } catch (error) {
    console.error("Failed to remove a violation role:", error.message);
    return cannot;
  }
  return null;
}

const markRemoved = (ids, staff) => updateWarnings(ids, (w) => (w.removed = { at: Date.now(), by: staff.id, byName: staff.name }));

export async function handleRemoveButton(interaction) {
  if (!isStaff(interaction)) {
    return interaction.reply({ content: "Only staff can do that.", flags: MessageFlags.Ephemeral });
  }
  const id = Number(interaction.customId.split(":")[2]);
  await interaction.deferUpdate();
  const staff = { id: interaction.user.id, name: staffName(interaction) };
  await serial(async () => {
    const warning = getWarning(id);
    if (!warning || warning.guildId !== interaction.guildId) return tell(interaction, "I don't have a record of this warning.");
    let text = `This warning was already removed by ${warning.removed?.byName}.`;
    if (!warning.removed) {
      const others = getWarnings(warning.guildId, warning.userId).filter((w) => !w.removed && w.id !== id && w.kind === warning.kind);
      if (!others.length) {
        const member = await memberOrGone(interaction.guild, warning.userId);
        const problem = await takeRole(interaction.guild, member, warning.kind, staff.name);
        if (problem) return tell(interaction, `${problem} Nothing was changed.`);
      }
      markRemoved([id], staff);
      text = others.length
        ? `Warning removed. The role stays: ${others.length} other active warning(s) of this kind.`
        : "Warning and role removed.";
    }
    // Drop only this button; Close Ticket stays.
    const components = interaction.message.components
      .map((row) => row.components.filter((c) => c.customId !== interaction.customId))
      .filter((buttons) => buttons.length)
      .map((buttons) => new ActionRowBuilder().addComponents(buttons.map((c) => ButtonBuilder.from(c.toJSON()))));
    const note = `✅ Warning removed by ${getWarning(id).removed.byName}.`;
    await interaction
      .editReply({ content: `${interaction.message.content}\n${note}`.slice(0, 2000), components, allowedMentions: { parse: [] } })
      .catch((error) => console.error("Failed to update the warning message:", error.message));
    await tell(interaction, text);
  });
}

// /derby unwarn (the reply is already deferred): all warnings and violation roles of a member.
export async function unwarnMember(interaction) {
  const userId = interaction.options.getUser("member").id;
  const staff = { id: interaction.user.id, name: staffName(interaction) };
  const lines = await serial(async () => {
    const member = await memberOrGone(interaction.guild, userId);
    const result = [];
    for (const [kind, { label }] of Object.entries(VIOLATIONS)) {
      const active = getWarnings(interaction.guildId, userId).filter((w) => !w.removed && w.kind === kind);
      const role = violationRole(interaction.guild, kind);
      if (!active.length && !(role && member?.roles.cache.has(role.id))) continue;
      const problem = await takeRole(interaction.guild, member, kind, staff.name);
      if (problem) {
        result.push(`❌ ${problem} The ${label} warning was not changed.`);
        continue;
      }
      markRemoved(active.map((w) => w.id), staff);
      result.push(`✅ ${label}: ${active.length} warning(s) removed, role cleared.`);
    }
    return result;
  });
  await interaction.editReply(lines.join("\n") || "That member has no active warnings or violation roles.");
}
