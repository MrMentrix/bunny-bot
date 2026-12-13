// One-off channel changes. data/channel-once.json: [{ "id", "channel": "channel id", "parent": "category id (optional)", "name": "new name (optional)" }].
// Each id runs once (data/channel-once.done.json). Permissions of the channel are kept (no sync with the category).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dataDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data");
const specPath = path.join(dataDir, "channel-once.json");
const donePath = path.join(dataDir, "channel-once.done.json");

export async function changeChannelsOnce(guild) {
  if (!fs.existsSync(specPath)) return;
  const specs = JSON.parse(fs.readFileSync(specPath, "utf8"));
  const done = fs.existsSync(donePath) ? JSON.parse(fs.readFileSync(donePath, "utf8")) : [];
  for (const spec of specs.filter((s) => !done.includes(s.id))) {
    const channel = await guild.channels.fetch(spec.channel).catch(() => null);
    if (!channel) {
      console.error(`Channel change ${spec.id} skipped: channel ${spec.channel} not found.`);
      continue;
    }
    if (spec.parent) await channel.setParent(spec.parent, { lockPermissions: false });
    if (spec.name) await channel.setName(spec.name);
    done.push(spec.id);
    fs.writeFileSync(donePath, JSON.stringify(done));
    console.log(`Channel change ${spec.id} done: ${channel.name} (parent ${channel.parentId}).`);
  }
}
