// Merges all roles with "elder" in the name into ONE role called "Elder": the members of every elder role get it,
// then the other elder roles are deleted. Runs once (marker data/elderMerge.done.json); stops if it finds something unexpected.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { allMembers } from "./derbyRegistration.js";

const markerPath = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data", "elderMerge.done.json");

export async function mergeElderRolesOnce(guild) {
  if (fs.existsSync(markerPath)) return;
  await guild.roles.fetch();
  const elders = guild.roles.cache.filter((r) => /elder/i.test(r.name.normalize("NFKD")) && !r.managed);
  console.log(`Elder merge: ${guild.roles.cache.size} roles; found [${elders.map((r) => `${r.name} (${r.members.size})`).join(", ")}].`);
  if (!elders.size) console.log(`Elder merge: role names are [${guild.roles.cache.map((r) => r.name).join(" | ")}].`);
  if (elders.size < 2 || elders.size > 8) {
    console.error(`Elder merge: ${elders.size} elder roles, expected 2 to 8. Nothing changed.`);
    return;
  }
  const members = await allMembers(guild, true);
  if (!members) throw new Error("could not load all members, will try again at the next start");

  const [target, ...rest] = [...elders.values()].sort((a, b) => b.position - a.position);
  await target.edit({ name: "Elder", reason: "One Elder role for all hoods" });
  let given = 0;
  for (const member of members.values()) {
    if (rest.some((r) => member.roles.cache.has(r.id)) && !member.roles.cache.has(target.id)) {
      await member.roles.add(target, "Elder roles merged");
      given++;
    }
  }
  for (const role of rest) await role.delete("Elder roles merged into one");
  fs.writeFileSync(markerPath, JSON.stringify({ kept: target.id, deleted: rest.map((r) => r.name), given }));
  console.log(`Elder merge done: kept "${target.name}", gave it to ${given} member(s), deleted [${rest.map((r) => r.name).join(", ")}].`);
}
