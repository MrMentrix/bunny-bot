import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { AttachmentBuilder } from "discord.js";
import { getNeighborhood } from "./neighborhoodStore.js";
import { loadDerbyChunks } from "./derbyItems.js";
import { renderDerbyChunk } from "./derbyRender.js";
import { getEmojiForItem, getItemForEmojiId } from "./derbyEmojis.js";
import { itemKey } from "./derbyNames.js";
import { updateProgressMessage } from "./derbyThread.js";
import { progressSummary, setProgress, TRACKED_MODES } from "./stackProgress.js";
import { getBoard, setBoard, addBoardImage, deleteBoard, findByMessageId, allBoards } from "./derbyBoardStore.js";

// The item list of a board: the neighborhood can use "power" mode (Power Derby tasks).
const SHOW_PROGRESS = false;
const modeOf = (guildId, neighborhoodId) => getNeighborhood(guildId, neighborhoodId)?.mode ?? "normal";

function countReservations(message, chunk) {
  const counts = new Array(chunk.length).fill(0);
  const indexByItem = new Map(chunk.map((item, i) => [itemKey(item.item), i]));

  for (const reaction of message.reactions.cache.values()) {
    if (!reaction.emoji.id) continue; // not one of our custom item emoji
    const itemName = getItemForEmojiId(reaction.emoji.id);
    if (itemName === null) continue;
    const idx = indexByItem.get(itemName);
    if (idx === undefined) continue;
    counts[idx] = Math.max(0, reaction.count - 1); // exclude the bot's own seed reaction
  }
  return counts;
}

export async function postDerbyBoard(channel, guildId, neighborhoodId) {
  const existing = getBoard(guildId, neighborhoodId);
  if (existing) {
    for (const img of existing) {
      try {
        const msg = await channel.messages.fetch(img.messageId);
        await msg.delete();
      } catch {
        // already gone, nothing to clean up
      }
    }
  }

  setBoard(guildId, neighborhoodId, []); // reset before reposting so partial progress starts clean

  const chunks = loadDerbyChunks(modeOf(guildId, neighborhoodId));
  const images = [];

  for (let chunkIndex = 0; chunkIndex < chunks.length; chunkIndex++) {
    const chunk = chunks[chunkIndex];
    const counts = new Array(chunk.length).fill(0);
    const buffer = await renderDerbyChunk(chunk, counts);
    const attachment = new AttachmentBuilder(buffer, { name: `derby-${chunkIndex}.png` });
    const message = await channel.send({ files: [attachment] });

    for (const item of chunk) {
      const emoji = getEmojiForItem(item.item);
      if (!emoji) continue;
      await message.react(`${emoji.emojiName}:${emoji.emojiId}`);
    }

    const image = { chunkIndex, messageId: message.id };
    images.push(image);
    addBoardImage(guildId, neighborhoodId, image); // persisted immediately — survives a mid-loop crash
  }

  return images;
}

export async function refreshDerbyImage(rawMessage) {
  const found = findByMessageId(rawMessage.id);
  if (!found) return;

  const chunks = loadDerbyChunks(modeOf(found.guildId, found.neighborhoodId));
  const chunk = chunks[found.chunkIndex];
  if (!chunk) return;

  const message = await rawMessage.fetch();
  const counts = countReservations(message, chunk);
  const mode = modeOf(found.guildId, found.neighborhoodId);
  // The "going / done" notes on the board were too messy; the numbers stay in /reserve (set SHOW_PROGRESS to bring them back).
  const progress = SHOW_PROGRESS && TRACKED_MODES.includes(mode) ? progressSummary(found.guildId, found.neighborhoodId, chunk, itemKey, counts) : [];
  const buffer = await renderDerbyChunk(chunk, counts, progress);
  const attachment = new AttachmentBuilder(buffer, { name: `derby-${found.chunkIndex}.png` });
  await message.edit({ files: [attachment] });
}

export { deleteBoard };

// A player took their reservation back: their stacking progress for that item goes too.
export function clearProgress(reaction, user) {
  try {
    const found = findByMessageId(reaction.message.id);
    const name = reaction.emoji.id && getItemForEmojiId(reaction.emoji.id);
    if (found && name) {
      setProgress(found.guildId, found.neighborhoodId, name, user.id, 0);
      const neighborhood = getNeighborhood(found.guildId, found.neighborhoodId);
      if (TRACKED_MODES.includes(neighborhood?.mode)) {
        updateProgressMessage(reaction.message.guild, neighborhood).catch((error) => console.error("Could not update the progress message:", error.message));
      }
    }
  } catch (error) {
    console.error("Could not clear the stacking progress:", error.message);
  }
}

// Puts back the bot's own item reactions that are missing on a board message (e.g. one was removed by hand).
// Reservations of members are kept; a missing emoji ends up at the end of the row.
export async function reseedReactions(channel, boardImages, mode = "normal") {
  const chunks = loadDerbyChunks(mode);
  const restored = [];
  for (const image of boardImages) {
    const message = await channel.messages.fetch(image.messageId).catch(() => null);
    const chunk = chunks[image.chunkIndex];
    if (!message || !chunk) continue;
    for (const item of chunk) {
      const emoji = getEmojiForItem(item.item);
      if (!emoji) continue;
      const reaction = message.reactions.cache.get(emoji.emojiId);
      if (reaction?.me) continue;
      await message.react(`${emoji.emojiName}:${emoji.emojiId}`);
      restored.push(item.item);
    }
  }
  return restored;
}

// Once at startup (marker data/reseed.done): puts the bot reactions back on every board.
export async function reseedOnce(client) {
  const marker = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data", "reseed.done");
  if (fs.existsSync(marker)) return;
  fs.writeFileSync(marker, "");
  for (const board of allBoards()) {
    const neighborhood = getNeighborhood(board.guildId, board.neighborhoodId);
    const channel = neighborhood && (await client.channels.fetch(neighborhood.derbyChannelId).catch(() => null));
    if (!channel) continue;
    const restored = await reseedReactions(channel, board.images, modeOf(board.guildId, board.neighborhoodId));
    console.log(`Reseeded the reservation board of ${neighborhood.name}: ${restored.length ? restored.join(", ") : "nothing missing"}.`);
  }
}

// Once at startup (marker data/board-layout2.done): posts the boards again with the new items and order.
export async function repostBoardsOnce(client) {
  const marker = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data", "board-layout2.done");
  if (fs.existsSync(marker)) return;
  fs.writeFileSync(marker, "");
  for (const board of allBoards()) {
    const neighborhood = getNeighborhood(board.guildId, board.neighborhoodId);
    const channel = neighborhood && (await client.channels.fetch(neighborhood.derbyChannelId).catch(() => null));
    if (!channel) continue;
    const images = await postDerbyBoard(channel, board.guildId, board.neighborhoodId);
    console.log(`Reposted the reservation board of ${neighborhood.name} with the new item list (${images.length} pictures).`);
  }
}
