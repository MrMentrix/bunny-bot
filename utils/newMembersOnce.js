// One-off log of the members with a role who joined the server in the last days (log only).
// data/new-members.json: { "id", "role": "regex on the role name", "days": 7 }.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dataDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data");
const specPath = path.join(dataDir, "new-members.json");
const donePath = path.join(dataDir, "new-members.done.json");

export async function listNewMembersOnce(guild) {
  if (!fs.existsSync(specPath)) return;
  const spec = JSON.parse(fs.readFileSync(specPath, "utf8"));
  const done = fs.existsSync(donePath) ? JSON.parse(fs.readFileSync(donePath, "utf8")) : [];
  if (done.includes(spec.id)) return;
  fs.writeFileSync(donePath, JSON.stringify([...done, spec.id]));
  const role = (await guild.roles.fetch()).find((r) => new RegExp(spec.role, "i").test(r.name));
  if (!role) return console.error(`New members ${spec.id}: role not found.`);
  const members = await guild.members.fetch({ time: 30_000 });
  const since = Date.now() - spec.days * 86_400_000;
  const list = [...members.values()].filter((m) => m.roles.cache.has(role.id) && m.joinedTimestamp >= since).sort((a, b) => a.joinedTimestamp - b.joinedTimestamp);
  console.log(`New members ${spec.id}: ${role.name} has ${role.members.size} members, ${list.length} joined the server in the last ${spec.days} days.`);
  for (const m of list) console.log(`  - ${m.displayName} (@${m.user.username}) joined ${new Date(m.joinedTimestamp).toISOString()}`);
}
