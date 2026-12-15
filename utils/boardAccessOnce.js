// One-off: lets a member into a board channel and lists what they reserved on another board (log only; reactions can't be added for someone else).
// data/board-access.json: { "id", "member": "start of the name", "channelId": "channel to open", "fromNeighborhood": "neighborhood id whose board is read" }.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PermissionFlagsBits } from "discord.js";
import { getBoard } from "./derbyBoardStore.js";
import { getItemForEmojiId } from "./derbyEmojis.js";

const dataDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data");
const specPath = path.join(dataDir, "board-access.json");
const donePath = path.join(dataDir, "board-access.done.json");

export async function openBoardChannelOnce(guild) {
  if (!fs.existsSync(specPath)) return;
  const spec = JSON.parse(fs.readFileSync(specPath, "utf8"));
  const done = fs.existsSync(donePath) ? JSON.parse(fs.readFileSync(donePath, "utf8")) : [];
  if (done.includes(spec.id)) return;
  const found = await guild.members.search({ query: spec.member, limit: 5 });
  if (found.size !== 1) return console.error(`Board access ${spec.id} skipped: ${found.size} members match "${spec.member}": ${found.map((m) => m.displayName).join(", ")}.`);
  const member = found.first();
  const channel = await guild.channels.fetch(spec.channelId);
  fs.writeFileSync(donePath, JSON.stringify([...done, spec.id]));
  await channel.permissionOverwrites.edit(member.id, { ViewChannel: true, ReadMessageHistory: true, AddReactions: true, UseExternalEmojis: true });
  console.log(`Board access ${spec.id}: ${member.displayName} can now see ${channel.name}.`);

  const source = getBoard(guild.id, spec.fromNeighborhood) ?? [];
  const sourceChannel = await guild.channels.fetch((await import("./neighborhoodStore.js")).getNeighborhood(guild.id, spec.fromNeighborhood).derbyChannelId);
  const items = [];
  for (const image of source) {
    const message = await sourceChannel.messages.fetch({ message: image.messageId, force: true }).catch(() => null);
    if (!message) continue;
    for (const reaction of message.reactions.cache.values()) {
      const users = await reaction.users.fetch();
      if (users.has(member.id)) items.push(getItemForEmojiId(reaction.emoji.id) ?? reaction.emoji.name);
    }
  }
  console.log(`Board access ${spec.id}: ${member.displayName} reserved ${items.length} item(s) on the main board: ${items.join(", ")}.`);
}
