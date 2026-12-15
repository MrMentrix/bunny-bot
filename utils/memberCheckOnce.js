// One-off check why someone shows up: for each name in data/member-check.json ({ "id", "queries": ["start of a name", ...] })
// the log says which members match (name, username, id, hood roles) and whether the server has banned that account. Nothing is changed.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dataDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data");
const specPath = path.join(dataDir, "member-check.json");
const donePath = path.join(dataDir, "member-check.done.json");

export async function checkMembersOnce(guild) {
  if (!fs.existsSync(specPath)) return;
  const spec = JSON.parse(fs.readFileSync(specPath, "utf8"));
  const done = fs.existsSync(donePath) ? JSON.parse(fs.readFileSync(donePath, "utf8")) : [];
  if (done.includes(spec.id)) return;
  fs.writeFileSync(donePath, JSON.stringify([...done, spec.id]));
  for (const query of spec.queries) {
    const found = await guild.members.search({ query, limit: 10 });
    console.log(`Member check "${query}": ${found.size} member(s).`);
    for (const m of found.values()) {
      const banned = await guild.bans.fetch({ user: m.id, force: true }).then(() => true).catch(() => false);
      console.log(`  - ${m.displayName} (@${m.user.username}, ${m.id}) roles: ${m.roles.cache.filter((r) => r.name !== "@everyone").map((r) => r.name).join(", ")} banned: ${banned}`);
    }
    const bans = await guild.bans.fetch({ limit: 1000, force: true });
    const hits = bans.filter((b) => `${b.user.username} ${b.user.globalName ?? ""}`.toLowerCase().includes(query.toLowerCase()));
    console.log(`  bans matching "${query}": ${hits.map((b) => `${b.user.username} (${b.user.id})`).join(", ") || "none"}`);
  }
}
