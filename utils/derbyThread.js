// The thread next to a tracked reservation board: item alerts ("it's on the derby board in-game") and one tidy progress message.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ChannelType, EmbedBuilder } from "discord.js";
import { PANEL_COLOR } from "../config/theme.js";
import { getBoard } from "./derbyBoardStore.js";
import { loadDerbyChunks, loadDerbyItems } from "./derbyItems.js";
import { getEmojiForItem } from "./derbyEmojis.js";
import { itemKey } from "./derbyNames.js";
import { readProgress } from "./stackProgress.js";

const filePath = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data", "boardThreads.json");
const NO_PINGS = { parse: [] };

const load = () => (fs.existsSync(filePath) ? JSON.parse(fs.readFileSync(filePath, "utf8")) : {});
const save = (data) => fs.writeFileSync(filePath, JSON.stringify(data, null, 2));
const slot = (guildId, neighborhoodId) => `${guildId}|${neighborhoodId}`;

// The thread of a board (created the first time it's needed).
export async function ensureThread(guild, neighborhood) {
  const all = load();
  const entry = (all[slot(guild.id, neighborhood.id)] ??= {});
  const channel = await guild.channels.fetch(neighborhood.derbyChannelId);
  let thread = entry.threadId ? await guild.channels.fetch(entry.threadId).catch(() => null) : null;
  if (!thread) {
    thread = await channel.threads.create({ name: "Derby alerts and progress", type: ChannelType.PublicThread, autoArchiveDuration: 10080 });
    entry.threadId = thread.id;
    delete entry.progressMessageId;
    save(all);
  }
  if (thread.archived) await thread.setArchived(false).catch(() => null);
  return thread;
}

// Everyone who reacted for this item on the board (not the bot).
export async function reserversOf(guild, neighborhood, item) {
  const emoji = getEmojiForItem(item.item);
  const items = loadDerbyItems(neighborhood.mode);
  const chunkIndex = loadDerbyChunks(neighborhood.mode).findIndex((chunk) => chunk.includes(item));
  const image = getBoard(guild.id, neighborhood.id)?.find((i) => i.chunkIndex === chunkIndex);
  const channel = await guild.channels.fetch(neighborhood.derbyChannelId);
  const message = image && emoji && (await channel.messages.fetch({ message: image.messageId, force: true }).catch(() => null));
  const reaction = message?.reactions.cache.get(emoji.emojiId);
  if (!reaction || items.indexOf(item) < 0) return [];
  return [...(await reaction.users.fetch()).values()].filter((u) => !u.bot).map((u) => u.id);
}

// The progress message: every item somebody has started, with who is how far.
export async function updateProgressMessage(guild, neighborhood) {
  const stored = readProgress(guild.id, neighborhood.id);
  const lines = loadDerbyItems(neighborhood.mode)
    .map((item) => {
      const users = Object.entries(stored[itemKey(item.item)] ?? {});
      if (!users.length) return null;
      const parts = users.map(([id, n]) => `<@${id}> ${n}/${item.maxQuantity}${n >= item.maxQuantity ? " ✅" : ""}`);
      return `**${item.item}**: ${parts.join(", ")}`;
    })
    .filter(Boolean);
  let text = lines.join("\n") || "Nobody has started stacking yet. Reserve an item on the board, then use /reserve.";
  if (text.length > 4000) text = `${text.slice(0, 3990)}\n…`;
  const embed = new EmbedBuilder().setColor(PANEL_COLOR).setTitle("Stacking progress").setDescription(text).setTimestamp();

  const thread = await ensureThread(guild, neighborhood);
  const all = load();
  const entry = all[slot(guild.id, neighborhood.id)];
  const old = entry.progressMessageId ? await thread.messages.fetch(entry.progressMessageId).catch(() => null) : null;
  if (old) return old.edit({ embeds: [embed], allowedMentions: NO_PINGS });
  const sent = await thread.send({ embeds: [embed], allowedMentions: NO_PINGS });
  entry.progressMessageId = sent.id;
  save(all);
}
