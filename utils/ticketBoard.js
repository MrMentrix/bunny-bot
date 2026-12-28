// The board with all open tickets for staff: one message, edited in place, that shows who has to answer next.
import { ChannelType, EmbedBuilder, PermissionFlagsBits, SnowflakeUtil } from "discord.js";
import { BRAND_COLOR } from "../config/theme.js";
import { TICKET_TYPES } from "../config/ticketTypes.js";
import { getGuildConfig, setGuildValue } from "./configStore.js";
import { copyOverwrites } from "./ticketForum.js";
import { getAllTickets, getTicket } from "./ticketStore.js";

const CHANNEL_NAME = "👮🏼‍♀️∣│open-tickets";
const MODEL_CHANNEL_ID = "1579961808658239599"; // staff-duties: same category and permissions
const SETTING = "ticket-board";
const MESSAGE_SETTING = "ticket-board-message";
const TITLE = "Open tickets";
const MAX_LINES = 28; // both groups together, stays below 4096 characters
const REFRESH_MS = 5 * 60 * 1000;
const UNKNOWN_CHANNEL = 10003;
const UNKNOWN_MESSAGE = 10008;
const BOT_ACCESS = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks];
const WRITING = [PermissionFlagsBits.SendMessages, PermissionFlagsBits.SendMessagesInThreads, PermissionFlagsBits.CreatePublicThreads, PermissionFlagsBits.CreatePrivateThreads];

// --- pure helpers (tested in scripts/smoke-test.js) ---
// last: { authorId, at } of the last message by a person, or null if nobody has written yet.
export function boardEntry(channelId, ticket, last) {
  const opened = ticket.createdAt ?? SnowflakeUtil.timestampFrom(channelId);
  return {
    channelId,
    type: ticket.type,
    creatorId: ticket.creatorId,
    claimedBy: ticket.claimedBy ?? null,
    waitingFor: (last ? last.authorId === ticket.creatorId : ticket.type !== "invite") ? "staff" : "member",
    since: last?.at ?? opened,
  };
}

const lineOf = (t) =>
  `<#${t.channelId}> ${TICKET_TYPES[t.type]?.emoji ?? "🎫"} <@${t.creatorId}> · waiting since <t:${Math.floor(t.since / 1000)}:R>${t.claimedBy ? ` · taken by <@${t.claimedBy}>` : ""}`;

export function buildBoard(entries) {
  const group = (who) => entries.filter((t) => t.waitingFor === who).sort((a, b) => a.since - b.since);
  const staff = group("staff");
  const member = group("member");
  const staffMax = MAX_LINES - Math.min(member.length, 10);
  const memberMax = MAX_LINES - Math.min(staff.length, staffMax);
  const section = (title, list, max) => {
    if (!list.length) return [];
    const more = list.length > max ? [`and ${list.length - max} more`] : [];
    return [[`**${title}** (${list.length})`, ...list.slice(0, max).map(lineOf), ...more].join("\n")];
  };
  const text = [...section("🔴 Waiting for staff", staff, staffMax), ...section("🟡 Waiting for the member", member, memberMax)].join("\n\n");
  return new EmbedBuilder().setTitle(TITLE).setColor(BRAND_COLOR).setDescription(text || "No open tickets right now. Well done, everyone! 🐰");
}

// --- who wrote last ---
const lastHuman = new Map(); // channel id -> { authorId, at }, or null if nobody has written yet
const isHuman = (message) => !message.author.bot && !message.webhookId && !message.system;

async function lastHumanOf(channel) {
  if (lastHuman.has(channel.id)) return lastHuman.get(channel.id);
  let before;
  let found = null;
  for (;;) {
    const batch = [...(await channel.messages.fetch({ limit: 100, cache: false, ...(before ? { before } : {}) })).values()];
    const message = batch.find(isHuman);
    if (message) found = { authorId: message.author.id, at: message.createdTimestamp };
    if (message || batch.length < 100) break;
    before = batch.at(-1).id;
  }
  // A message that came in while loading is newer.
  if (!lastHuman.has(channel.id)) lastHuman.set(channel.id, found);
  return lastHuman.get(channel.id);
}

export function handleTicketMessage(message) {
  if (!message.guild || !isHuman(message) || !getTicket(message.channelId)) return;
  lastHuman.set(message.channelId, { authorId: message.author.id, at: message.createdTimestamp });
  refreshBoardSoon(message.guild);
}

// --- the message ---
async function boardChannel(guild) {
  const saved = guild.channels.cache.get(getGuildConfig(guild.id)[SETTING]);
  if (saved) return saved;
  const model = guild.channels.cache.get(MODEL_CHANNEL_ID);
  if (!model) return null;
  const channel =
    guild.channels.cache.find((c) => c.type === ChannelType.GuildText && c.name === CHANNEL_NAME) ??
    (await guild.channels.create({
      name: CHANNEL_NAME,
      type: ChannelType.GuildText,
      parent: model.parentId,
      permissionOverwrites: copyOverwrites(model, BOT_ACCESS, WRITING),
      reason: "Overview of the open tickets",
    }));
  setGuildValue(guild.id, SETTING, channel.id);
  return channel;
}

async function collect(guild) {
  const tickets = getAllTickets();
  for (const id of lastHuman.keys()) if (!tickets[id]) lastHuman.delete(id);
  const entries = [];
  for (const [channelId, ticket] of Object.entries(tickets)) {
    const channel = guild.channels.cache.get(channelId);
    if (ticket.guildId !== guild.id || !channel) continue;
    try {
      entries.push(boardEntry(channelId, ticket, await lastHumanOf(channel)));
    } catch (error) {
      if (error.code === UNKNOWN_CHANNEL) continue; // deleted in the meantime
      console.error(`Ticket board: could not read ticket ${channelId}:`, error.message);
      entries.push(boardEntry(channelId, ticket, null));
    }
  }
  return entries;
}

async function updateBoard(guild) {
  const channel = await boardChannel(guild);
  if (!channel) return;
  const embed = buildBoard(await collect(guild));
  const messageId = getGuildConfig(guild.id)[MESSAGE_SETTING];
  const message = messageId
    ? await channel.messages.fetch({ message: messageId, force: true }).catch((error) => {
        if (error.code === UNKNOWN_MESSAGE) return null;
        throw error; // a passing error must not create a second board
      })
    : null;
  const payload = { embeds: [embed], allowedMentions: { parse: [] } };
  if (!message) setGuildValue(guild.id, MESSAGE_SETTING, (await channel.send(payload)).id);
  else if (message.embeds[0]?.description !== embed.data.description) await message.edit(payload);
}

// Updates run one after another, so the board is never posted twice.
let queue = Promise.resolve();
export function refreshBoard(guild) {
  queue = queue.then(() => updateBoard(guild)).catch((error) => console.error("Ticket board failed:", error.message));
  return queue;
}

// Several changes within the delay become one update.
const planned = new Map(); // guild id -> { timer, due }
export function refreshBoardSoon(guild, delay = 10_000) {
  const due = Date.now() + delay;
  const old = planned.get(guild.id);
  if (old && old.due <= due) return;
  clearTimeout(old?.timer);
  const timer = setTimeout(() => {
    planned.delete(guild.id);
    refreshBoard(guild);
  }, delay);
  planned.set(guild.id, { timer, due });
}

export function startTicketBoard(guild) {
  refreshBoard(guild);
  setInterval(() => refreshBoard(guild), REFRESH_MS);
}
