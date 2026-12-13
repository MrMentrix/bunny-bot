// One "Elder" role for all hoods (a tag only reaches elders who can see that hood's channels).
// If there are several elder roles they are merged into one; if there are none, one is created. Runs once.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { allMembers } from "./derbyRegistration.js";

const markerPath = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data", "elderMerge.done.json");

export async function mergeElderRolesOnce(guild) {
  if (fs.existsSync(markerPath)) return;
  await guild.roles.fetch();
  const elders = guild.roles.cache.filter((r) => /elder/i.test(r.name.normalize("NFKD")) && !r.managed);
  console.log(`Elder roles: found [${elders.map((r) => `${r.name} (${r.members.size})`).join(", ")}].`);
  if (elders.size > 8) {
    console.error(`Elder roles: ${elders.size} found, expected at most 8. Nothing changed.`);
    return;
  }
  if (elders.size === 0) {
    const role = await guild.roles.create({ name: "Elder", mentionable: true, reason: "One Elder role for all hoods" });
    fs.writeFileSync(markerPath, JSON.stringify({ created: role.id }));
    console.log(`Elder role created (${role.id}).`);
    return;
  }
  const members = elders.size > 1 ? await allMembers(guild, true) : null;
  if (elders.size > 1 && !members) throw new Error("could not load all members, will try again at the next start");

  const [target, ...rest] = [...elders.values()].sort((a, b) => b.position - a.position);
  if (target.name !== "Elder") await target.edit({ name: "Elder", reason: "One Elder role for all hoods" });
  let given = 0;
  for (const member of members?.values() ?? []) {
    if (rest.some((r) => member.roles.cache.has(r.id)) && !member.roles.cache.has(target.id)) {
      await member.roles.add(target, "Elder roles merged");
      given++;
    }
  }
  for (const role of rest) await role.delete("Elder roles merged into one");
  fs.writeFileSync(markerPath, JSON.stringify({ kept: target.id, deleted: rest.map((r) => r.name), given }));
  console.log(`Elder merge done: kept "${target.name}", gave it to ${given} member(s), deleted [${rest.map((r) => r.name).join(", ")}].`);
}
