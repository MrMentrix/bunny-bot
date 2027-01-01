// Giveaway posts, drawing and the scheduler that ends due giveaways.
import { randomInt } from "node:crypto";
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, EmbedBuilder } from "discord.js";
import { PANEL_COLOR } from "../config/theme.js";
import { getAllGiveaways, getGiveaway, saveGiveaway, withLock } from "./giveawayStore.js";
import { announceAction, applyAction, needsTradeWork, newTrade, noteReply, refusal, runTradeWork, syncClaim } from "./giveawayTrade.js";

// Members need at least one of these roles to enter and to win.
// A giveaway can be limited to some of them.
export const ENTRY_ROLES = [
  { label: "SugarBunnies", id: "1544221467271761970" },
  { label: "HoneyBunnies", id: "1544222283818737804" },
  { label: "FudgeBunnies", id: "1544222918345629758" },
  { label: "ButterBunnies", id: "1544223178467835944" },
  { label: "CreamBunnies", id: "1544223386924753006" },
  { label: "Guests", id: "1556457667218907216" },
];
export const ELIGIBLE_ROLE_IDS = ENTRY_ROLES.map((role) => role.id);
// Highest neighbourhood first, guests last. Unknown roles go to the end.
const rankOfRole = (id) => (ELIGIBLE_ROLE_IDS.indexOf(id) + 1 || 99);
export const byRank = (roleIds) => [...roleIds].sort((a, b) => rankOfRole(a) - rankOfRole(b));
const CLAIM_CHANNEL_ID = "1549587512379310080";
const CHECK_INTERVAL_MS = 15 * 1000;
const MAX_RETRY_DELAY_MS = 10 * 60 * 1000;
const CLAIM_DEADLINE_MS = 24 * 60 * 60 * 1000;
const UNKNOWN_THREAD_CODES = [10003, 10008];
const UNKNOWN_CHANNEL = 10003;
const UNKNOWN_MEMBER = 10007;
const UNKNOWN_MESSAGE = 10008;
const UNKNOWN_USER = 10013;

export const NO_PINGS = { parse: [] };

export function isEligible(member, roleIds = ELIGIBLE_ROLE_IDS) {
  return roleIds.some((roleId) => member?.roles?.cache?.has(roleId));
}

import { pictureFile } from "./giveawayPicture.js";
import { explain } from "../config/giveawayTerms.js";
// Who is named as the host in public texts; an anonymous giveaway never shows a name.
export const hostLabel = (giveaway) => (giveaway.anonymous ? "an anonymous member" : `<@${giveaway.hostId}>`);
const mentions = (userIds) => userIds.map((id) => `<@${id}>`).join(", ");

export function buildGiveawayEmbed(giveaway, thumbnailUrl) {
  const time = Math.floor(giveaway.endsAt / 1000);
  const ended = giveaway.status === "ended";
  const lines = [
    `**Winners:** ${giveaway.winnerCount}`,
    `**Open to:** ${byRank(giveaway.roleIds ?? ELIGIBLE_ROLE_IDS).map((id) => `<@&${id}>`).join(", ")}`,
    `**${ended ? "Ended" : "Ends"}:** <t:${time}:F> (<t:${time}:R>)`,
    `**Hosted by:** ${hostLabel(giveaway)}`,
  ];
  if (ended) {
    lines.push("", giveaway.winners.length ? `**Won by:** ${giveaway.winners.map((id) => `<@${id}>${isCompleted(giveaway, id) ? " ✅" : ""}`).join(", ")}` : "**No eligible entries.**");
    if (giveaway.rerolled?.length) lines.push(`**Rerolled winners:** ${mentions(giveaway.rerolled)}`);
  }
  return new EmbedBuilder()
    .setTitle(giveaway.prize)
    .setDescription([...(giveaway.message ? [giveaway.message, ""] : []), ...explain(giveaway.prize).flatMap((t) => [t, ""]), ...lines].join("\n"))
    .setThumbnail(thumbnailUrl)
    .setImage(giveaway.picture ? `attachment://${giveaway.picture}` : null)
    .setColor(PANEL_COLOR);
}

export function buildGiveawayButtons(giveaway) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId("giveaway:enter")
      .setLabel(`Enter (${giveaway.entries.length})`)
      .setEmoji("🎉")
      .setStyle(ButtonStyle.Primary)
      .setDisabled(giveaway.status !== "active"),
    new ButtonBuilder().setCustomId("giveaway:list").setLabel("Show participants").setStyle(ButtonStyle.Secondary)
  );
}

// withPicture: upload the picture (a new post); later edits keep the uploaded one.
export function buildGiveawayMessage(client, giveaway, withPicture = false) {
  return {
    ...(withPicture && giveaway.picture ? { files: [pictureFile(giveaway.picture)] } : {}),
    embeds: [buildGiveawayEmbed(giveaway, client.user.displayAvatarURL({ size: 256 }))],
    components: [buildGiveawayButtons(giveaway)],
    allowedMentions: NO_PINGS,
  };
}

// Draws up to `count` users, re-checking each one's roles now. Other errors are thrown so the draw is retried.
export async function drawWinners(guild, userIds, count, roleIds) {
  const pool = [...userIds];
  const winners = [];
  while (pool.length && winners.length < count) {
    const [userId] = pool.splice(randomInt(pool.length), 1);
    let member;
    try {
      member = await guild.members.fetch({ user: userId, force: true });
    } catch (error) {
      if (error.code === UNKNOWN_MEMBER || error.code === UNKNOWN_USER) continue; // left the server
      throw error;
    }
    if (isEligible(member, roleIds)) winners.push(userId);
  }
  return winners;
}

async function fetchPost(client, giveaway, messageId) {
  const channel = await client.channels.fetch(giveaway.channelId);
  const message = await channel.messages.fetch({ message: messageId, force: true });
  return { channel, message };
}

const isGone = (error) => error.code === UNKNOWN_CHANNEL || error.code === UNKNOWN_MESSAGE;

// Announcements ping the given winners and the host.
function announcement(messageId, content, nonceSuffix, userIds) {
  return {
    content,
    allowedMentions: { parse: [], users: [...new Set(userIds)] },
    reply: { messageReference: messageId, failIfNotExists: false },
    // Discord drops a repeated send with the same nonce (short time window).
    nonce: `${messageId}${nonceSuffix}`.slice(-25),
    enforceNonce: true,
  };
}

const queueClaims = (giveaway, announcementId, winnerIds, reroll = false) => {
  giveaway.pendingClaims = [
    ...(giveaway.pendingClaims ?? []),
    ...winnerIds.map((winnerId) => ({ winnerId, announcementId, ...(reroll && { reroll: true }) })),
  ];
};

// One thread per winner in the claim channel: the forwarded announcement plus a ping for winner and host.
// Pending claims and each finished step are saved, so a failure or restart continues where it stopped.
// Resolves to false if something is still pending.
async function openClaimThreads(client, messageId, giveaway, channel) {
  for (const pending of [...(giveaway.pendingClaims ?? [])]) {
    const { winnerId, announcementId } = pending;
    try {
      let thread;
      if (pending.threadId) {
        thread = await client.channels.fetch(pending.threadId);
      } else {
        const claimChannel = await client.channels.fetch(CLAIM_CHANNEL_ID);
        const user = await client.users.fetch(winnerId);
        thread = await claimChannel.threads.create({
          name: `@${user.username}`.slice(0, 100),
          type: ChannelType.PublicThread,
          autoArchiveDuration: 10080,
          reason: "Giveaway prize claim",
        });
        pending.threadId = thread.id;
        saveGiveaway(messageId, giveaway);
      }
      if (!pending.forwarded) {
        const message = await channel.messages.fetch(announcementId);
        await message.forward(thread).catch(async (error) => {
          console.error("Failed to forward giveaway announcement:", error.message);
          await thread.send({ content: message.content, allowedMentions: NO_PINGS });
        });
        pending.forwarded = true;
        saveGiveaway(messageId, giveaway);
      }
      await thread.send({
        content: pending.reroll
          ? `<@${winnerId}> <@${giveaway.hostId}>\nYou were drawn in a **reroll**, because the previous winner didn't claim this prize. Please reply here within 24 hours to claim it.`
          : `<@${winnerId}> <@${giveaway.hostId}>\nPlease reply here within 24 hours to claim your prize.`,
        allowedMentions: { parse: [], users: [...new Set([winnerId, giveaway.hostId])] },
        nonce: `${thread.id}c`.slice(-25),
        enforceNonce: true,
      });
      const claim = { threadId: thread.id, winnerId, dueAt: Date.now() + CLAIM_DEADLINE_MS, trade: newTrade() };
      giveaway.claims = [...(giveaway.claims ?? []), claim];
      giveaway.pendingClaims = giveaway.pendingClaims.filter((other) => other !== pending);
      saveGiveaway(messageId, giveaway);
      await syncClaim(client, messageId, giveaway, claim);
    } catch (error) {
      console.error(`Failed to open a claim thread for ${winnerId}:`, error.message);
    }
  }
  return !giveaway.pendingClaims?.length;
}

// Retries claim threads that are still missing.
export function openPendingClaims(client, messageId) {
  return withLock(messageId, async () => {
    const giveaway = getGiveaway(messageId);
    if (!giveaway?.pendingClaims?.length) return;
    const channel = await client.channels.fetch(giveaway.channelId);
    if (!(await openClaimThreads(client, messageId, giveaway, channel))) throw new Error("claim threads still missing");
  });
}

// Ends a giveaway. Winners are saved before anything is posted, so a retry never draws again.
// Resolves to "ended", "already-ended", "gone" or "not-found".
export function endGiveaway(client, messageId) {
  return withLock(messageId, async () => {
    const giveaway = getGiveaway(messageId);
    if (!giveaway) return "not-found";
    if (giveaway.status === "cancelled") return "gone";
    if (giveaway.status === "ended" && giveaway.announced) return "already-ended";

    // Closes entries right away; if something fails below, the scheduler picks the giveaway up again.
    if (giveaway.status === "active" && giveaway.endsAt > Date.now()) {
      giveaway.endsAt = Date.now();
      saveGiveaway(messageId, giveaway);
    }

    try {
      const { channel, message } = await fetchPost(client, giveaway, messageId);

      if (giveaway.status === "active") {
        giveaway.winners = await drawWinners(channel.guild, giveaway.entries, giveaway.winnerCount, giveaway.roleIds);
        giveaway.status = "ended";
        giveaway.announced = false;
        saveGiveaway(messageId, giveaway);
      }

      await message.edit(buildGiveawayMessage(client, giveaway));
      const content = giveaway.winners.length
        ? `🎉 Congratulations ${mentions(giveaway.winners)}! You won **${giveaway.prize}**. Please claim your prize in <#${CLAIM_CHANNEL_ID}>.\nHosted by ${hostLabel(giveaway)}`
        : `The giveaway for **${giveaway.prize}** has ended with no eligible entries. Hosted by ${hostLabel(giveaway)}`;
      const sent = await channel.send(announcement(messageId, content, "e", [...giveaway.winners, giveaway.hostId]));
      giveaway.announced = true;
      queueClaims(giveaway, sent.id, giveaway.winners);
      saveGiveaway(messageId, giveaway);
      await openClaimThreads(client, messageId, giveaway, channel);
      return "ended";
    } catch (error) {
      if (!isGone(error)) throw error;
      giveaway.status = "cancelled";
      saveGiveaway(messageId, giveaway);
      console.error(`Giveaway ${messageId} dropped, its message or channel is gone.`);
      return "gone";
    }
  });
}

const isCompleted = (giveaway, winnerId) =>
  giveaway.claims?.some((claim) => claim.winnerId === winnerId && claim.trade?.completedAt);

// Winners whose prize is still open and who haven't been replaced.
const openWinners = (giveaway) =>
  [...giveaway.winners, ...(giveaway.rerolled ?? [])].filter(
    (id) => !giveaway.replaced?.includes(id) && !isCompleted(giveaway, id)
  );

// Whom a reroll replaces when the host didn't say: the only open winner, or the only one who didn't collect.
function guessReplaced(giveaway) {
  const open = openWinners(giveaway);
  if (open.length === 1) return open[0];
  const idle = open.filter((id) => giveaway.claims?.some((claim) => claim.winnerId === id && claim.trade?.notCollected));
  return idle.length === 1 ? idle[0] : undefined;
}

// Stops all reminders for a replaced winner and updates their card.
async function closeClaims(client, messageId, giveaway, winnerId, newWinnerId) {
  giveaway.replaced = [...(giveaway.replaced ?? []), winnerId];
  giveaway.pendingClaims = (giveaway.pendingClaims ?? []).filter((pending) => pending.winnerId !== winnerId);
  const claims = (giveaway.claims ?? []).filter((claim) => claim.winnerId === winnerId);
  for (const claim of claims) {
    claim.done = true;
    if (claim.trade) Object.assign(claim.trade, { rerolledAt: Date.now(), dirty: true });
  }
  saveGiveaway(messageId, giveaway);
  for (const claim of claims) if (claim.trade) await syncClaim(client, messageId, giveaway, claim);
  // The replaced member is told in their own claim thread.
  for (const claim of claims) {
    const hours = Math.max(1, Math.round((Date.now() - (claim.dueAt - CLAIM_DEADLINE_MS)) / (60 * 60 * 1000)));
    try {
      const thread = await client.channels.fetch(claim.threadId);
      if (!/^[✅🔂]/u.test(thread.name)) await thread.setName(`🔂 ${thread.name}`.slice(0, 100)).catch((error) => console.error("Failed to rename the rerolled thread:", error.message));
      await thread.send({
        content: `<@${winnerId}> you haven't ${claim.trade?.repliedAt ? "collected the prize" : "replied"} in ${hours} hour${hours === 1 ? "" : "s"}, so this prize was rerolled and <@${newWinnerId}> is the new winner. If this is a mistake, please tell <@${giveaway.hostId}>.`,
        allowedMentions: { parse: [], users: [winnerId, giveaway.hostId] },
      });
    } catch (error) {
      console.error(`Failed to tell the replaced winner in ${claim.threadId}:`, error.message);
    }
  }
}

// A button on a trade status card. Resolves to the reason it was refused, or null.
export function tradeAction(client, messageId, threadId, userId, action, text) {
  return withLock(messageId, async () => {
    const giveaway = getGiveaway(messageId);
    const claim = giveaway?.claims?.find((c) => c.threadId === threadId);
    const reason = refusal(action, giveaway, claim, userId);
    if (reason) return reason;
    applyAction(action, claim, text);
    await syncClaim(client, messageId, giveaway, claim);
    await announceAction(client, action, giveaway, claim);
    if (action === "got") {
      // Ticks the winner on the giveaway post.
      await fetchPost(client, giveaway, messageId)
        .then(({ message }) => message.edit(buildGiveawayMessage(client, giveaway)))
        .catch((error) => console.error("Failed to tick the giveaway post:", error.message));
    }
    return null;
  });
}

export function checkTrades(client, messageId) {
  return withLock(messageId, async () => {
    const giveaway = getGiveaway(messageId);
    for (const claim of giveaway?.claims ?? []) await runTradeWork(client, messageId, giveaway, claim);
  });
}

// Draws one additional winner, replacing `replacedId` if given. Resolves to { result, winnerId, replacedId }.
export function rerollGiveaway(client, messageId, replacedId) {
  return withLock(messageId, async () => {
    const giveaway = getGiveaway(messageId);
    if (!giveaway) return { result: "not-found" };
    if (giveaway.status !== "ended" || !giveaway.announced) return { result: "not-ended" };

    const rerolled = giveaway.rerolled ?? [];
    const previous = new Set([...giveaway.winners, ...rerolled]);
    if (replacedId && !openWinners(giveaway).includes(replacedId)) return { result: "no-claim" };
    const replaced = replacedId ?? guessReplaced(giveaway);
    try {
      const { channel, message } = await fetchPost(client, giveaway, messageId);
      const [winnerId] = await drawWinners(channel.guild, giveaway.entries.filter((id) => !previous.has(id)), 1, giveaway.roleIds);
      if (!winnerId) return { result: "no-eligible" };

      const content = `🎉 New winner: <@${winnerId}>! You won **${giveaway.prize}**. Please claim your prize in <#${CLAIM_CHANNEL_ID}>.\nHosted by ${hostLabel(giveaway)}`;
      const sent = await channel.send(announcement(messageId, content, `r${rerolled.length}`, [winnerId, giveaway.hostId]));
      giveaway.rerolled = [...rerolled, winnerId];
      queueClaims(giveaway, sent.id, [winnerId], true);
      saveGiveaway(messageId, giveaway);
      if (replaced) await closeClaims(client, messageId, giveaway, replaced, winnerId);
      await openClaimThreads(client, messageId, giveaway, channel);
      await message.edit(buildGiveawayMessage(client, giveaway)).catch((error) => {
        console.error(`Failed to update giveaway ${messageId}:`, error.message);
      });
      return { result: "rerolled", winnerId, replacedId: replaced };
    } catch (error) {
      if (isGone(error)) return { result: "gone" };
      throw error;
    }
  });
}

// After the deadline: if the winner never wrote in the claim thread, remind the host to reroll (once).
export function checkClaims(client, messageId) {
  return withLock(messageId, async () => {
    const giveaway = getGiveaway(messageId);
    for (const claim of giveaway?.claims ?? []) {
      if (claim.done || claim.dueAt > Date.now()) continue;
      try {
        const thread = await client.channels.fetch(claim.threadId);
        const messages = await thread.messages.fetch({ limit: 100 });
        // Pressing a winner button counts as a reply too.
        const replied = noteReply(claim, messages) || Boolean(claim.trade?.repliedAt);
        if (!replied) {
          await thread.send({
            content: `<@${giveaway.hostId}> the winner has not replied within 24 hours. To draw a new winner: \`/giveaway reroll\` (pick this giveaway in the \`giveaway\` option)`,
            allowedMentions: { parse: [], users: [giveaway.hostId] },
          });
          if (claim.trade) Object.assign(claim.trade, { notCollected: true, dirty: true });
        }
      } catch (error) {
        if (!UNKNOWN_THREAD_CODES.includes(error.code)) {
          console.error(`Failed to check claim thread ${claim.threadId}:`, error.message);
          claim.dueAt = Date.now() + MAX_RETRY_DELAY_MS;
          saveGiveaway(messageId, giveaway);
          continue;
        }
      }
      claim.done = true;
      saveGiveaway(messageId, giveaway);
    }
  });
}

const retries = new Map(); // messageId -> { failures, nextAt }

export async function checkGiveaways(client) {
  const now = Date.now();
  for (const [messageId, giveaway] of Object.entries(getAllGiveaways())) {
    if (giveaway.claims?.some((claim) => !claim.done && claim.dueAt <= now)) await checkClaims(client, messageId);
    if (giveaway.claims?.some((claim) => needsTradeWork(messageId, giveaway, claim, now))) await checkTrades(client, messageId);
    if (giveaway.pendingClaims?.length && !(retries.get(`claim:${messageId}`)?.nextAt > now)) {
      const key = `claim:${messageId}`;
      try {
        await openPendingClaims(client, messageId);
        retries.delete(key);
      } catch (error) {
        const failures = (retries.get(key)?.failures ?? 0) + 1;
        retries.set(key, { failures, nextAt: Date.now() + Math.min(CHECK_INTERVAL_MS * 2 ** (failures - 1), MAX_RETRY_DELAY_MS) });
        console.error(`Failed to open claim threads for ${messageId} (attempt ${failures}):`, error.message);
      }
    }
    const due =
      (giveaway.status === "active" && giveaway.endsAt <= now) || (giveaway.status === "ended" && !giveaway.announced);
    if (!due || retries.get(messageId)?.nextAt > now) continue;

    try {
      await endGiveaway(client, messageId);
      retries.delete(messageId);
    } catch (error) {
      const failures = (retries.get(messageId)?.failures ?? 0) + 1;
      const delay = Math.min(CHECK_INTERVAL_MS * 2 ** (failures - 1), MAX_RETRY_DELAY_MS);
      retries.set(messageId, { failures, nextAt: Date.now() + delay });
      console.error(`Failed to end giveaway ${messageId} (attempt ${failures}):`, error.message);
    }
  }
}

export function startGiveawayScheduler(client) {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await checkGiveaways(client);
    } catch (error) {
      console.error("Giveaway check failed:", error.message);
    } finally {
      running = false;
    }
  };
  tick();
  return setInterval(tick, CHECK_INTERVAL_MS);
}
