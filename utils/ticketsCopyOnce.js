// One-off: a copy of the tickets channel (same name, same permissions, same working panel) right below the original,
// so it can be used as a Server Guide resource page while the original stays in its category.
// data/tickets-copy.json: { "id", "channelId": "the tickets channel" }.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ChannelType } from "discord.js";
import { buildPanelMessages } from "../commands/ticket.js";

const dataDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data");
const specPath = path.join(dataDir, "tickets-copy.json");
const donePath = path.join(dataDir, "tickets-copy.done.json");

export async function copyTicketsChannelOnce(client) {
  if (!fs.existsSync(specPath)) return;
  const spec = JSON.parse(fs.readFileSync(specPath, "utf8"));
  const done = fs.existsSync(donePath) ? JSON.parse(fs.readFileSync(donePath, "utf8")) : [];
  if (done.includes(spec.id)) return;
  const source = await client.channels.fetch(spec.channelId);
  // Marked first: a crash must never create a second copy.
  fs.writeFileSync(donePath, JSON.stringify([...done, spec.id]));
  const copy = await source.guild.channels.create({
    name: source.name,
    type: ChannelType.GuildText,
    parent: source.parentId,
    topic: source.topic ?? undefined,
    permissionOverwrites: source.permissionOverwrites.cache.map((o) => ({ id: o.id, type: o.type, allow: o.allow, deny: o.deny })),
  });
  await copy.setPosition(source.position + 1).catch(() => null);
  for (const message of buildPanelMessages(client.user.displayAvatarURL({ size: 256 }))) await copy.send(message);
  console.log(`Tickets copy ${spec.id}: ${copy.name} (${copy.id}) with the panel.`);
}
