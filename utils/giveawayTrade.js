// Trade status of a prize claim: the card in the claim thread, the staff log and the reminders.
// State lives in claim.trade inside the giveaway store; claims from before have none and are left alone.
// Functions that take a giveaway must run inside withLock(messageId).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, EmbedBuilder, PermissionFlagsBits } from "discord.js";
import { PANEL_COLOR } from "../config/theme.js";
import { saveGiveaway } from "./giveawayStore.js";

const STAFF_CATEGORY_ID = "1548676088341856396";
const LOG_CHANNEL_NAME = "giveaway-log";
const DAY_MS = 24 * 60 * 60 * 1000;
const REPLY_CHECK_MS = 60 * 60 * 1000;
const REPLY_WATCH_MS = 14 * DAY_MS; // after this, stop looking for a first reply
const RETRY_MS = 10 * 60 * 1000;
const UNKNOWN_CHANNEL = 10003;
const UNKNOWN_MESSAGE = 10008;
const NO_PINGS = { parse: [] };

export const newTrade = () => ({ openedAt: Date.now(), dirty: true });

const isClosed = (trade) => Boolean(trade.completedAt || trade.rerolledAt || trade.gone);

function statusText(trade) {
  if (trade.rerolledAt) return "🔂 Rerolled";
  if (trade.completedAt) return "✅ Completed";
  if (trade.missing) return `⚠️ Missing items: ${trade.missing}`;
  if (trade.sentAt) return "📦 Sent, waiting for the winner to confirm";
  if (trade.notCollected) return "💤 Not collected";
  return "⏳ Waiting for the giveaway to take place";
}

function staffNotes(trade) {
  if (isClosed(trade)) return trade.gone && !trade.completedAt && !trade.rerolledAt ? ["The claim thread was deleted."] : [];
  if (trade.sentAt) {
    return trade.rerollReminded && Date.now() >= trade.sentAt + 2 * DAY_MS
      ? ["Not confirmed 48 hours after sending. The host was told about `/giveaway reroll`."]
      : [];
  }
  return trade.staffTold && !trade.missing ? ["The giveaway still hasn't taken place 48 hours after the winner replied."] : [];
}

export function buildCard(messageId, giveaway, claim) {
  const { trade } = claim;
  const closed = isClosed(trade);
  // A finished trade gets its own unmistakable card: green, no instructions, no buttons.
  if (trade.completedAt) {
    return {
      embeds: [
        new EmbedBuilder()
          .setTitle("✅ GIVEAWAY COMPLETED")
          .setDescription(
            [
              `**Prize:** ${giveaway.prize}`,
              `**Host:** <@${giveaway.hostId}>`,
              `**Winner:** <@${claim.winnerId}>`,
              `**Confirmed:** <t:${Math.floor(trade.completedAt / 1000)}:f>`,
            ].join("\n")
          )
          .setColor(0x57f287),
      ],
      components: [],
      allowedMentions: NO_PINGS,
    };
  }
  const button = (action, label, style, disabled) =>
    new ButtonBuilder().setCustomId(`giveaway:${action}:${messageId}`).setLabel(label).setStyle(style).setDisabled(disabled);
  return {
    embeds: [
      new EmbedBuilder()
        .setTitle("🎁 Giveaway status")
        .setDescription(
          [
            `**Prize:** ${giveaway.prize}`,
            `**Host:** <@${giveaway.hostId}>`,
            `**Winner:** <@${claim.winnerId}>`,
            `**Status:** ${statusText(trade)}`,
            "",
            "Host: press **Items sent** once you've sent everything.",
            "Winner: press **I got everything** only when the full amount has arrived.",
          ].join("\n")
        )
        .setColor(PANEL_COLOR),
    ],
    components: [
      new ActionRowBuilder().addComponents(
        button("sent", "Items sent", ButtonStyle.Primary, closed || Boolean(trade.sentAt)),
        button("got", "I got everything", ButtonStyle.Success, closed),
        button("missing", "Something's missing", ButtonStyle.Danger, closed)
      ),
    ],
    allowedMentions: NO_PINGS,
  };
}

export function buildLogEntry(giveaway, claim) {
  const lines = [
    `**Host:** <@${giveaway.hostId}>`,
    `**Winner:** <@${claim.winnerId}>`,
    `**Prize:** ${giveaway.prize}`,
    `**Status:** ${statusText(claim.trade)}`,
    ...staffNotes(claim.trade).map((note) => `❗ ${note}`),
    `**Claim thread:** <#${claim.threadId}>`,
  ];
  return { embeds: [new EmbedBuilder().setDescription(lines.join("\n")).setColor(PANEL_COLOR)], allowedMentions: NO_PINGS };
}

const logIdPath = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data", "giveawayLog.json");
const readLogIds = () => (fs.existsSync(logIdPath) ? JSON.parse(fs.readFileSync(logIdPath, "utf8")) : {});
const saveLogId = (guildId, id) => fs.writeFileSync(logIdPath, JSON.stringify({ ...readLogIds(), [guildId]: id }));

const logChannels = new Map(); // guildId -> promise, so the channel is only created once

export function setupGiveawayLog(guild) {
  const cached = logChannels.get(guild.id) ?? Promise.resolve(null);
  const next = cached
    .catch(() => null)
    .then(async (known) => {
      if (known && guild.channels.cache.has(known.id)) return known;
      const category = guild.channels.cache.get(STAFF_CATEGORY_ID);
      if (!category) throw new Error("staff category not found");
      // The saved id comes first, so the channel may be renamed or moved. Then any channel with the name, anywhere.
      const saved = readLogIds()[guild.id];
      const existing =
        (saved && guild.channels.cache.get(saved)) ||
        guild.channels.cache.find((c) => c.isTextBased() && c.name.endsWith(LOG_CHANNEL_NAME));
      if (existing) {
        saveLogId(guild.id, existing.id);
        return existing;
      }
      const channel = await guild.channels.create({ name: LOG_CHANNEL_NAME, type: ChannelType.GuildText, parent: category, reason: "Giveaway log" });
      if (channel.permissionsFor(guild.roles.everyone).has(PermissionFlagsBits.ViewChannel)) {
        await channel.permissionOverwrites.edit(guild.roles.everyone, { ViewChannel: false });
      }
      saveLogId(guild.id, channel.id);
      console.log(`Created the giveaway log channel ${channel.id}.`);
      return channel;
    });
  logChannels.set(guild.id, next);
  return next;
}

// Edits the saved message, or posts it if there is none (any more).
async function upsert(channel, savedId, payload, nonce) {
  if (savedId) {
    try {
      const message = await channel.messages.fetch(savedId);
      await message.edit(payload);
      return savedId;
    } catch (error) {
      if (error.code !== UNKNOWN_MESSAGE) throw error;
    }
  }
  const sent = await channel.send(savedId ? payload : { ...payload, nonce, enforceNonce: true });
  return sent.id;
}

// Brings card and staff log up to date. A failure leaves the claim marked, so the scheduler retries.
export async function syncClaim(client, messageId, giveaway, claim) {
  const { trade } = claim;
  trade.dirty = true;
  saveGiveaway(messageId, giveaway);
  try {
    if (!trade.gone) {
      try {
        const thread = await client.channels.fetch(claim.threadId);
        if (thread.archived) await thread.setArchived(false);
        trade.cardId = await upsert(thread, trade.cardId, buildCard(messageId, giveaway, claim), `${claim.threadId}t`.slice(-25));
        saveGiveaway(messageId, giveaway);
      } catch (error) {
        if (error.code !== UNKNOWN_CHANNEL) throw error;
        trade.gone = true;
      }
    }
    const guild = await client.guilds.fetch(giveaway.guildId);
    const log = await setupGiveawayLog(guild);
    trade.logId = await upsert(log, trade.logId, buildLogEntry(giveaway, claim), `${claim.threadId}g`.slice(-25));
    trade.dirty = false;
    delete trade.retryAt;
  } catch (error) {
    console.error(`Failed to update the trade status of ${claim.threadId}:`, error.message);
    trade.retryAt = Date.now() + RETRY_MS;
  }
  saveGiveaway(messageId, giveaway);
}

// The reminders that are due now: [flag, user to tag or null for the staff log only, text].
function dueReminders(messageId, giveaway, claim, now) {
  const { trade } = claim;
  if (isClosed(trade) || trade.remindAt > now) return [];
  const due = (flag, since, delay) => since && !trade[flag] && now >= since + delay;
  const host = giveaway.hostId;
  const found = [];
  if (trade.sentAt) {
    if (due("winnerReminded", trade.sentAt, DAY_MS)) {
      found.push(["winnerReminded", claim.winnerId, "the items were marked as sent. Please press **I got everything** or **Something's missing** on the giveaway status card."]);
    }
    if (due("rerollReminded", trade.sentAt, 2 * DAY_MS)) {
      found.push(["rerollReminded", host, `the winner has not confirmed for 48 hours. You can draw a new winner with \`/giveaway reroll\` (pick this giveaway in the \`giveaway\` option) and pick this winner in the \`winner\` option.`]);
    }
  } else if (!trade.missing) {
    if (due("hostReminded", trade.repliedAt, DAY_MS)) {
      found.push(["hostReminded", [host, claim.winnerId], "this giveaway hasn't taken place yet. Please agree on a time that suits you both, and be online together before the items go in the shop. Then press **Items sent**."]);
    }
    if (due("staffTold", trade.repliedAt, 2 * DAY_MS)) found.push(["staffTold", null]);
  }
  return found;
}

const awaitsReply = (trade, now) =>
  !isClosed(trade) &&
  !trade.repliedAt &&
  !trade.sentAt &&
  !trade.missing &&
  now >= (trade.replyCheckAt ?? trade.openedAt + DAY_MS) &&
  now < trade.openedAt + REPLY_WATCH_MS;

export function needsTradeWork(messageId, giveaway, claim, now = Date.now()) {
  const { trade } = claim;
  if (!trade) return false;
  if (trade.dirty && !(trade.retryAt > now)) return true;
  return awaitsReply(trade, now) || dueReminders(messageId, giveaway, claim, now).length > 0;
}

// Records the winner's first message in the claim thread.
export function noteReply(claim, messages) {
  const times = [...messages.values()].filter((m) => m.author.id === claim.winnerId).map((m) => m.createdTimestamp);
  if (!times.length) return false;
  if (claim.trade && !claim.trade.repliedAt) {
    claim.trade.repliedAt = Math.min(...times);
    claim.trade.notCollected = false;
    claim.trade.dirty = true;
  }
  return true;
}

export async function runTradeWork(client, messageId, giveaway, claim) {
  const { trade } = claim;
  const now = Date.now();
  if (!needsTradeWork(messageId, giveaway, claim, now)) return;
  try {
    if (awaitsReply(trade, now)) {
      const thread = await client.channels.fetch(claim.threadId);
      if (!noteReply(claim, await thread.messages.fetch({ limit: 100 }))) trade.replyCheckAt = now + REPLY_CHECK_MS;
      saveGiveaway(messageId, giveaway);
    }
    for (const [flag, userId, text] of dueReminders(messageId, giveaway, claim, now)) {
      if (userId) {
        const users = [...new Set([userId].flat())];
        const thread = await client.channels.fetch(claim.threadId);
        await thread.send({
          content: `${users.map((id) => `<@${id}>`).join(" ")} ${text}`,
          allowedMentions: { parse: [], users },
          nonce: `${claim.threadId}${flag[0]}`.slice(-25),
          enforceNonce: true,
        });
      }
      trade[flag] = true;
      if (flag === "staffTold" || flag === "rerollReminded") trade.dirty = true;
      saveGiveaway(messageId, giveaway);
    }
  } catch (error) {
    if (error.code === UNKNOWN_CHANNEL) {
      trade.gone = true;
      trade.dirty = true;
    } else {
      console.error(`Failed to remind in claim thread ${claim.threadId}:`, error.message);
      trade.remindAt = now + RETRY_MS;
      trade.replyCheckAt = now + RETRY_MS;
    }
    saveGiveaway(messageId, giveaway);
  }
  if (trade.dirty && !(trade.retryAt > Date.now())) await syncClaim(client, messageId, giveaway, claim);
}

// The message that follows a button press, so everyone sees what happened.
export function actionNotice(action, giveaway, claim) {
  const winner = claim.winnerId;
  const host = giveaway.hostId;
  if (action === "got") {
    return { content: `✅ **Giveaway completed!** <@${winner}> confirmed they got everything from <@${host}>.`, allowedMentions: NO_PINGS };
  }
  const [userId, content] =
    action === "sent"
      ? [winner, `📦 <@${winner}> your items are marked as sent. Once they've all arrived, press **I got everything**.`]
      : [host, `⚠️ <@${host}> something's missing: ${claim.trade.missing}`];
  return { content, allowedMentions: { parse: [], users: [userId] } };
}

// A green tick in front of the thread name shows finished trades in the thread list.
export async function announceAction(client, action, giveaway, claim) {
  try {
    const thread = await client.channels.fetch(claim.threadId);
    await thread.send(actionNotice(action, giveaway, claim));
    if (action === "got" && !thread.name.startsWith("✅")) await thread.setName(`✅ ${thread.name.replace(/^(🎁|🔂)\s*/u, "")}`.slice(0, 100));
  } catch (error) {
    console.error(`Failed to announce the trade step in ${claim.threadId}:`, error.message);
  }
}

// Why this user may not press the button, or null if they may.
export function refusal(action, giveaway, claim, userId) {
  if (!claim?.trade) return "This claim can't be updated.";
  if (action === "sent" && userId !== giveaway.hostId) return "Only the host can press this.";
  if (action !== "sent" && (userId !== claim.winnerId || userId === giveaway.hostId)) return "Only the winner can press this.";
  if (claim.trade.rerolledAt) return "This winner has been rerolled.";
  if (claim.trade.completedAt) return "This giveaway is already completed.";
  if (action === "sent" && claim.trade.sentAt) return "The items are already marked as sent.";
  return null;
}

export function applyAction(action, claim, text) {
  const { trade } = claim;
  const now = Date.now();
  trade.notCollected = false;
  if (action === "sent") {
    trade.sentAt = now;
    delete trade.missing;
    return;
  }
  trade.repliedAt ??= now;
  if (action === "got") {
    trade.completedAt = now;
    delete trade.missing;
    claim.done = true;
  } else {
    trade.missing = text;
    delete trade.sentAt; // the host has to send the rest
  }
}
