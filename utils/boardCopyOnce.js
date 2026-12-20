// One-off copy of a reservation board into a new channel with its own state, to play around with.
// Spec in data/board-copy.json: { "id", "source": "channel id of the existing board", "name": "new channel name part", "label": "name shown in /reservation" }.
// Optional "mode": "power" | "mystery" (the item list of the new board). The new channel sits next to the source (same category, same permissions). Each id runs once (data/board-copy.done.json).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ChannelType } from "discord.js";
import { postDerbyBoard } from "./derbyBoard.js";
import { createNeighborhood, getNeighborhood, updateNeighborhood } from "./neighborhoodStore.js";

const dataDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data");
const specPath = path.join(dataDir, "board-copy.json");
const donePath = path.join(dataDir, "board-copy.done.json");

export async function copyBoardOnce(guild) {
  if (!fs.existsSync(specPath)) return;
  const spec = JSON.parse(fs.readFileSync(specPath, "utf8"));
  const done = fs.existsSync(donePath) ? JSON.parse(fs.readFileSync(donePath, "utf8")) : [];
  if (done.includes(spec.id)) return;
  const source = await guild.channels.fetch(spec.source).catch(() => null);
  if (!source) return console.error(`Board copy ${spec.id} skipped: source channel not found.`);
  // Marked first: a crash must never create a second channel.
  fs.writeFileSync(donePath, JSON.stringify([...done, spec.id]));
  // Same decoration as the source name, only the words change.
  const name = source.name.replace(/[a-z0-9-]+$/i, spec.name);
  const channel = await guild.channels.create({
    name,
    type: ChannelType.GuildText,
    parent: source.parentId,
    permissionOverwrites: source.permissionOverwrites.cache.map((o) => ({ id: o.id, type: o.type, allow: o.allow, deny: o.deny })),
  });
  const record = createNeighborhood(guild.id, { name: spec.label, categoryId: source.parentId, derbyChannelId: channel.id });
  if (spec.mode) updateNeighborhood(guild.id, record.id, { mode: spec.mode });
  const images = await postDerbyBoard(channel, guild.id, record.id);
  console.log(`Board copy ${spec.id}: ${channel.name} with ${images.length} pictures.`);
}

// One-off: switches a board to another item list and posts it again. data/board-mode.json: { "id", "neighborhood": "id of the neighborhood", "mode": "power" | "normal" }.
export async function switchBoardModeOnce(guild) {
  const specPath = path.join(dataDir, "board-mode.json");
  const donePath = path.join(dataDir, "board-mode.done.json");
  if (!fs.existsSync(specPath)) return;
  const spec = JSON.parse(fs.readFileSync(specPath, "utf8"));
  const done = fs.existsSync(donePath) ? JSON.parse(fs.readFileSync(donePath, "utf8")) : [];
  if (done.includes(spec.id)) return;
  const neighborhood = getNeighborhood(guild.id, spec.neighborhood);
  const channel = neighborhood && (await guild.channels.fetch(neighborhood.derbyChannelId).catch(() => null));
  if (!channel) return console.error(`Board mode ${spec.id} skipped: board channel not found.`);
  fs.writeFileSync(donePath, JSON.stringify([...done, spec.id]));
  updateNeighborhood(guild.id, spec.neighborhood, { mode: spec.mode });
  const images = await postDerbyBoard(channel, guild.id, spec.neighborhood);
  console.log(`Board mode ${spec.id}: ${neighborhood.name} is now "${spec.mode}" (${images.length} pictures).`);
}
