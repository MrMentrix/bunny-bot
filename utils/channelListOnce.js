// One-off log of the server's categories and channels (name, id, position, who sees it). data/channel-list.json: { "id" }. Nothing is changed.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dataDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data");
const specPath = path.join(dataDir, "channel-list.json");
const donePath = path.join(dataDir, "channel-list.done.json");

export async function listChannelsOnce(guild) {
  if (!fs.existsSync(specPath)) return;
  const spec = JSON.parse(fs.readFileSync(specPath, "utf8"));
  const done = fs.existsSync(donePath) ? JSON.parse(fs.readFileSync(donePath, "utf8")) : [];
  if (done.includes(spec.id)) return;
  fs.writeFileSync(donePath, JSON.stringify([...done, spec.id]));
  const all = [...(await guild.channels.fetch()).values()].filter(Boolean);
  const categories = all.filter((c) => c.type === 4).sort((a, b) => a.position - b.position);
  for (const category of categories) {
    console.log(`CATEGORY ${category.name} (${category.id})`);
    for (const c of all.filter((x) => x.parentId === category.id).sort((a, b) => a.position - b.position)) console.log(`  ${c.name} (${c.id}) type ${c.type}`);
  }
}
