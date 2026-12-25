// Chat levels: people collect points by chatting (at most once a minute) and get a bakery rank with its role.
// data/levels.json: { importedAt, announce, roles: { first level of the rank: role id }, users: { id: { xp, last } } }
// announce: false = count and give roles, but post nothing (while the old level bot is still switched on).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { EmbedBuilder } from "discord.js";
import { LEVELS_ON, RANKS } from "../config/ranks.js";
import { PANEL_COLOR } from "../config/theme.js";
import { getTicket } from "./ticketStore.js";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const filePath = path.join(root, "data", "levels.json");
const CHANNEL_ID = "1544543543199014953"; // bunny-levels
const WHITE = 0xffffff; // like the other profile roles; the neighbourhood roles are higher, so names keep their color
const COOLDOWN_MS = 60 * 1000;
const OLD_MESSAGE = /<@!?(\d+)>.*?level \**(\d+)/i; // "<member>, you just hopped to level 5!"

// --- pure helpers (tested in scripts/smoke-test.js) ---
// Points needed from one level to the next, the same curve as before, so carried over levels grow at the same speed.
export const xpForNext = (level) => 5 * level * level + 50 * level + 100;
export function xpAt(level) {
  let xp = 0;
  for (let l = 0; l < level; l++) xp += xpForNext(l);
  return xp;
}
export function levelOf(xp) {
  let level = 0;
  while (xp >= xpAt(level + 1)) level++;
  return level;
}
export const rankOf = (level) => RANKS.findLast((r) => level >= r.level) ?? null;
export const nextRank = (level) => RANKS.find((r) => r.level > level) ?? null;
export const highestLevels = (messages) => {
  const found = {};
  for (const content of messages) {
    const [, id, level] = content.match(OLD_MESSAGE) ?? [];
    if (id) found[id] = Math.max(found[id] ?? 0, Number(level));
  }
  return found;
};

const load = () => (fs.existsSync(filePath) ? JSON.parse(fs.readFileSync(filePath, "utf8")) : { users: {}, roles: {}, announce: false });
let store = null;
const data = () => (store ??= load());
function save() {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(`${filePath}.tmp`, JSON.stringify(data()));
  fs.renameSync(`${filePath}.tmp`, filePath);
}

export const xpOf = (userId) => data().users[userId]?.xp ?? 0;
export const ranking = () =>
  Object.entries(data().users)
    .map(([userId, { xp }]) => ({ userId, xp, level: levelOf(xp) }))
    .filter((r) => r.level > 0)
    .sort((a, b) => b.xp - a.xp);

export const bunnyFile = (rank) => {
  const name = `${rank.name.toLowerCase().replaceAll(" ", "-")}.png`;
  return { attachment: path.join(root, "assets", "rank-bunnies", name), name };
};

// newRank: the member has just reached a new rank, otherwise only a new level.
export function levelCard(userId, level, newRank) {
  const rank = rankOf(level);
  const next = nextRank(level);
  const embed = new EmbedBuilder()
    .setColor(PANEL_COLOR)
    .setTitle(newRank ? `${rank.emoji} Fresh out of the oven!` : `${rank?.emoji ?? "🐇"} Level ${level}!`)
    .setDescription(
      [
        newRank ? `<@${userId}> just hopped to **level ${level}** and is now a **${rank.name}**!` : `<@${userId}> just hopped to **level ${level}**!`,
        next ? `Next treat: **${next.name}** at level ${next.level}` : "That's the highest rank in the bakery!",
      ].join("\n")
    );
  const file = rank && bunnyFile(rank);
  if (file) embed.setThumbnail(`attachment://${file.name}`);
  return { embeds: [embed], files: file ? [file] : [] };
}

export function progressBar(xp) {
  const level = levelOf(xp);
  const done = xp - xpAt(level);
  const need = xpForNext(level);
  const filled = Math.min(10, Math.floor((done / need) * 10));
  return `${"🟪".repeat(filled)}${"⬜".repeat(10 - filled)} ${done} / ${need} points`;
}

// --- roles ---
// "Cookie · Level 3-4", the last one "Master Baker · Level 50+".
export function roleName(rank) {
  const next = nextRank(rank.level);
  const range = !next ? `${rank.level}+` : next.level - 1 > rank.level ? `${rank.level}-${next.level - 1}` : rank.level;
  return `${rank.name} · Level ${range}`;
}

// The roles are remembered by level, so a rank can get a new name in config/ranks.js and keeps its role and members.
async function ensureRoles(guild) {
  const roles = await guild.roles.fetch();
  const saved = (data().roles ??= {});
  for (const rank of RANKS) {
    if (saved[rank.name]) {
      saved[rank.level] = saved[rank.name]; // older files used the name
      delete saved[rank.name];
    }
    const name = roleName(rank);
    const role = roles.get(saved[rank.level]);
    if (!role) saved[rank.level] = (await guild.roles.create({ name, color: WHITE, permissions: [], reason: "Chat rank" })).id;
    else if (role.name !== name || role.color !== WHITE) await role.edit({ name, color: WHITE, reason: "Chat rank" });
    save();
  }
}

export async function syncRole(member) {
  const roles = data().roles ?? {};
  const wanted = roles[rankOf(levelOf(xpOf(member.id)))?.level];
  const surplus = Object.values(roles).filter((id) => id !== wanted && member.roles.cache.has(id));
  if (wanted && !member.roles.cache.has(wanted)) await member.roles.add(wanted, "Chat rank");
  if (surplus.length) await member.roles.remove(surplus, "Chat rank");
}

// --- counting ---
export async function handleLevelMessage(message) {
  if (!message.guild || message.author.bot || message.webhookId || message.system || !LEVELS_ON || !data().importedAt) return;
  if (getTicket(message.channelId)) return; // tickets are private, they don't count
  const now = Date.now();
  const user = (data().users[message.author.id] ??= { xp: 0, last: 0 });
  if (now - (user.last ?? 0) < COOLDOWN_MS) return;
  const before = levelOf(user.xp);
  user.xp += 15 + Math.floor(Math.random() * 11);
  user.last = now;
  save();
  const level = levelOf(user.xp);
  if (level === before) return;
  try {
    const member = message.member ?? (await message.guild.members.fetch(message.author.id));
    await syncRole(member);
    if (!data().announce) return;
    const channel = await message.client.channels.fetch(CHANNEL_ID);
    await channel.send({ content: `<@${member.id}>`, ...levelCard(member.id, level, rankOf(level) !== rankOf(before)), allowedMentions: { parse: [], users: [member.id] } });
  } catch (error) {
    console.error("Level up failed:", error.message);
  }
}

// Members who come back get their rank again.
export const handleLevelJoin = (member) => (member.user.bot || !LEVELS_ON ? null : syncRole(member).catch((error) => console.error("Chat rank failed:", error.message)));

// --- setup ---
// Once: takes over the levels that the old bot announced in the level channel.
async function importLevels(guild) {
  const channel = await guild.channels.fetch(CHANNEL_ID).catch(() => null);
  if (!channel) return;
  const contents = [];
  let before;
  for (;;) {
    const batch = await channel.messages.fetch({ limit: 100, cache: false, ...(before ? { before } : {}) });
    contents.push(...[...batch.values()].filter((m) => m.author.bot && m.author.id !== guild.client.user.id).map((m) => m.content));
    if (batch.size < 100) break;
    before = batch.last().id;
  }
  const levels = highestLevels(contents);
  for (const [id, level] of Object.entries(levels)) data().users[id] = { xp: Math.max(xpOf(id), xpAt(level)), last: 0 };
  data().importedAt = Date.now();
  save();
  console.log(`Took over ${Object.keys(levels).length} chat levels.`);
}

// While paused: the rank roles are deleted (only those the bot made) and the old counts dropped, so nothing outdated is left.
async function removeRanks(guild) {
  if (!fs.existsSync(filePath)) return;
  const roles = await guild.roles.fetch();
  for (const id of Object.values(data().roles ?? {})) await roles.get(id)?.delete("Chat ranks are paused");
  store = { users: {}, roles: {}, announce: false };
  fs.renameSync(filePath, `${filePath}.paused`);
  console.log("Chat ranks are paused, their roles are removed.");
}

export async function setupLevels(guild) {
  if (!LEVELS_ON) return removeRanks(guild);
  await ensureRoles(guild);
  if (!data().importedAt) await importLevels(guild);
  if (data().rolesGivenAt) return;
  for (const { userId } of ranking()) {
    const member = await guild.members.fetch(userId).catch(() => null);
    if (member && !member.user.bot) await syncRole(member).catch((error) => console.error("Chat rank failed:", error.message));
  }
  data().rolesGivenAt = Date.now();
  save();
}
