// A Leader and a Co-Leader role for every hood, so they can be told apart and tagged per hood.
// They can see all hood categories (and the channels in them). Runs once (marker data/leaderRoles.done.json).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PermissionFlagsBits as P } from "discord.js";

const markerPath = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data", "leaderRoles.done.json");
const HOODS = [
  { key: "sugar", name: "Sugar" },
  { key: "honey", name: "Honey" },
  { key: "fudge", name: "Fudge" },
  { key: "butter", name: "Butter" },
  { key: "cream", name: "Cream" },
];

export async function createLeaderRolesOnce(guild) {
  if (fs.existsSync(markerPath)) return;
  await guild.roles.fetch();
  const channels = await guild.channels.fetch();
  const created = [];
  const leaders = [];

  for (const hood of HOODS) {
    const hoodRole = guild.roles.cache.find((r) => new RegExp(`${hood.key}\\s*bunnies`, "i").test(r.name) && !/time/i.test(r.name));
    for (const title of ["Leader", "Co-Leader"]) {
      const name = `${hood.name} ${title}`;
      const role =
        guild.roles.cache.find((r) => r.name === name) ??
        (await guild.roles.create({ name, color: hoodRole?.color || undefined, mentionable: true, reason: "Hood leadership role" }));
      leaders.push(role);
      created.push(role.name);
    }
  }

  // Leaders see every hood.
  let touched = 0;
  for (const hood of HOODS) {
    const member = channels.find((c) => c?.parentId && c.name.toLowerCase().includes(`${hood.key}bunnies-`));
    const category = member && channels.get(member.parentId);
    if (!category) {
      console.error(`Leader roles: category of ${hood.key} not found.`);
      continue;
    }
    for (const target of [category, ...channels.filter((c) => c?.parentId === category.id).values()]) {
      for (const role of leaders) await target.permissionOverwrites.edit(role, { ViewChannel: true });
      touched++;
    }
  }
  fs.writeFileSync(markerPath, JSON.stringify(created));
  console.log(`Leader roles ready (${created.join(", ")}); they can see ${touched} hood channel(s).`);
}

// Leaders and co-leaders may manage messages in their own hood (categories and channels). Once (data/leaderPerms.done.json).
export async function grantLeaderPermissionsOnce(guild) {
  const marker = path.join(path.dirname(markerPath), "leaderPerms.done.json");
  if (fs.existsSync(marker)) return;
  await guild.roles.fetch();
  const channels = await guild.channels.fetch();
  let touched = 0;
  for (const hood of HOODS) {
    const roles = ["Leader", "Co-Leader"].map((title) => guild.roles.cache.find((r) => r.name === `${hood.name} ${title}`)).filter(Boolean);
    const member = channels.find((c) => c?.parentId && c.name.toLowerCase().includes(`${hood.key}bunnies-`));
    const category = member && channels.get(member.parentId);
    if (!category || roles.length !== 2) {
      console.error(`Leader permissions: ${hood.key} skipped (category ${category?.name ?? "not found"}, ${roles.length} roles).`);
      continue;
    }
    for (const target of [category, ...channels.filter((c) => c?.parentId === category.id).values()]) {
      for (const role of roles) await target.permissionOverwrites.edit(role, { ManageMessages: true });
      touched++;
    }
  }
  fs.writeFileSync(marker, JSON.stringify({ touched }));
  console.log(`Leader permissions: Manage Messages in their own hood on ${touched} channel(s).`);
}
