// One-off: brings the buttons of the ticket panel messages already in the panel channel up to date (new button names), without posting anything new.
// data/panel-refresh.json: { "id", "channelId" }.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildPanelMessages } from "../commands/ticket.js";

const dataDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data");
const specPath = path.join(dataDir, "panel-refresh.json");
const donePath = path.join(dataDir, "panel-refresh.done.json");

export async function refreshPanelOnce(client) {
  if (!fs.existsSync(specPath)) return;
  const spec = JSON.parse(fs.readFileSync(specPath, "utf8"));
  const done = fs.existsSync(donePath) ? JSON.parse(fs.readFileSync(donePath, "utf8")) : [];
  if (done.includes(spec.id)) return;
  fs.writeFileSync(donePath, JSON.stringify([...done, spec.id]));
  const channel = await client.channels.fetch(spec.channelId);
  const fresh = new Map(buildPanelMessages(client.user.displayAvatarURL({ size: 256 })).map((m) => [m.components[0].components[0].data.custom_id, m.components]));
  const messages = await channel.messages.fetch({ limit: 50 });
  let edited = 0;
  for (const message of messages.values()) {
    if (message.author.id !== client.user.id) continue;
    const id = message.components?.[0]?.components?.[0]?.customId;
    const components = id && fresh.get(id);
    if (!components) continue;
    await message.edit({ components });
    edited++;
  }
  console.log(`Panel refresh ${spec.id}: ${edited} message(s) edited.`);
}
