// Birthday list in its own channel and a wish in general chat on each person's local day.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, EmbedBuilder, escapeMarkdown } from "discord.js";
import { PANEL_COLOR } from "../config/theme.js";
import { parseOffset } from "../commands/timezone.js";

const CATEGORY_ID = "1548676301844520990"; // Community
const GENERAL_CHAT_ID = "1544210674622930944";
const CHANNEL_NAME = "🥕∣│birthdays";
export const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const filePath = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data", "birthdays.json");

// Only a missing file counts as empty, so a broken file is never overwritten.
export function readBirthdays() {
  if (!fs.existsSync(filePath)) return { people: {} };
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function write(data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(`${filePath}.tmp`, JSON.stringify(data, null, 2));
  fs.renameSync(`${filePath}.tmp`, filePath);
}

// 29 February is allowed.
export const isValidDate = (day, month) =>
  Number.isInteger(day) && month >= 1 && month <= 12 && day >= 1 && day <= new Date(Date.UTC(2024, month, 0)).getUTCDate();

// Is it this birthday at the given offset? Returns the local year, or null.
export function birthdayYear({ day, month }, offsetHours, now = Date.now()) {
  const local = new Date(now + offsetHours * 3600 * 1000);
  const year = local.getUTCFullYear();
  const leap = new Date(Date.UTC(year, 2, 0)).getUTCDate() === 29;
  const wanted = day === 29 && month === 2 && !leap ? 28 : day;
  return local.getUTCMonth() + 1 === month && local.getUTCDate() === wanted ? year : null;
}

export function buildList(people, nameOf) {
  const sorted = Object.entries(people).sort(([, a], [, b]) => a.month - b.month || a.day - b.day);
  const lines = [];
  let month = 0;
  for (const [userId, entry] of sorted) {
    if (entry.month !== month) {
      month = entry.month;
      lines.push("", `**${MONTHS[month - 1]}**`);
    }
    lines.push(`${entry.day} · ${escapeMarkdown(nameOf(userId))}`);
  }
  const embed = new EmbedBuilder()
    .setTitle("Bunny Birthdays 🎂")
    .setDescription((lines.join("\n").trim() || "No birthdays yet. Be the first!").slice(0, 4096))
    .setColor(PANEL_COLOR);
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId("birthday:set").setLabel("Set Birthday").setEmoji("🎂").setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId("birthday:remove").setLabel("Remove mine").setStyle(ButtonStyle.Secondary)
  );
  return { embeds: [embed], components: [row], allowedMentions: { parse: [] } };
}

async function ensureChannel(guild, data) {
  const category = guild.channels.cache.get(CATEGORY_ID);
  if (!category) return null;
  let channel =
    guild.channels.cache.get(data.channelId) ??
    guild.channels.cache.find((c) => c.parentId === category.id && c.name.endsWith("birthdays"));
  if (!channel) {
    channel = await guild.channels.create({ name: CHANNEL_NAME, type: ChannelType.GuildText, parent: category, reason: "Birthdays" });
    await channel.permissionOverwrites.edit(guild.roles.everyone, { SendMessages: false });
    console.log(`Created the birthday channel ${channel.id}.`);
  }
  return channel;
}

// One refresh at a time, so the list is never posted twice.
let queue = Promise.resolve();
export function refreshList(guild) {
  queue = queue.catch(() => {}).then(async () => {
    const data = readBirthdays();
    const channel = await ensureChannel(guild, data);
    if (!channel) return;
    const payload = buildList(data.people, (id) => guild.members.cache.get(id)?.displayName ?? data.people[id].name);
    let message = data.messageId ? await channel.messages.fetch(data.messageId).catch((e) => (e.code === 10008 ? null : Promise.reject(e))) : null;
    if (message) await message.edit(payload);
    else message = await channel.send(payload);
    write({ ...readBirthdays(), channelId: channel.id, messageId: message.id });
  });
  return queue;
}

export function setBirthday(userId, entry) {
  const data = readBirthdays();
  data.people[userId] = { ...entry, lastWished: data.people[userId]?.lastWished };
  write(data);
}

export function removeBirthday(userId) {
  const data = readBirthdays();
  if (!data.people[userId]) return false;
  delete data.people[userId];
  write(data);
  return true;
}

export async function sendWishes(guild) {
  for (const [userId, entry] of Object.entries(readBirthdays().people)) {
    const member = guild.members.cache.get(userId);
    if (!member) continue;
    const zone = member.roles.cache.map((role) => parseOffset(role.name)).find((offset) => offset !== null) ?? 0;
    const year = birthdayYear(entry, zone);
    if (!year || entry.lastWished === year) continue;
    try {
      const channel = await guild.channels.fetch(GENERAL_CHAT_ID);
      await channel.send({
        content: `🎂 Happy birthday <@${userId}>! Wishing you a sweet day from all of us at Bunny Bakers 🐇🩷`,
        allowedMentions: { parse: [], users: [userId] },
        nonce: `${userId}${year}`.slice(-25),
        enforceNonce: true,
      });
      const data = readBirthdays();
      if (data.people[userId]) data.people[userId].lastWished = year;
      write(data);
    } catch (error) {
      console.error(`Failed to send a birthday wish for ${userId}:`, error.message);
    }
  }
}

export function startBirthdays(client) {
  const guild = client.channels.cache.get(GENERAL_CHAT_ID)?.guild;
  if (!guild) return;
  refreshList(guild).catch((error) => console.error("Failed to set up the birthday list:", error.message));
  const tick = () => sendWishes(guild).catch((error) => console.error("Birthday check failed:", error.message));
  setTimeout(tick, 90 * 1000); // after the member list has been loaded
  setInterval(tick, 5 * 60 * 1000);
}
