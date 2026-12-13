// Every neighborhood category (and the channels in it) is visible only to its hood role, staff and Bunny.
// Runs once at startup (marker data/hoodAccess.done.json); the log says what was found.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PermissionFlagsBits as P } from "discord.js";

const markerPath = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data", "hoodAccess.done.json");
const HOODS = ["sugar", "honey", "fudge", "butter", "cream"];

export async function lockHoodsOnce(guild) {
  const done = fs.existsSync(markerPath) ? JSON.parse(fs.readFileSync(markerPath, "utf8")) : [];
  await guild.roles.fetch();
  const channels = await guild.channels.fetch();
  const staff = guild.roles.cache.filter((r) => r.id !== guild.roles.everyone.id && !r.managed && r.permissions.has(P.ManageMessages));

  for (const hood of HOODS.filter((h) => !done.includes(h))) {
    // The category names may use fancy letters, so find the category through its channels instead.
    const member = channels.find((c) => c?.parentId && c.name.toLowerCase().includes(`${hood}bunnies-`));
    const category = member && channels.get(member.parentId);
    const roles = guild.roles.cache.filter((r) => new RegExp(`${hood}\\s*bunnies`, "i").test(r.name) && !/time/i.test(r.name));
    if (!category || roles.size !== 1) {
      console.error(`Hood access ${hood}: category ${category?.name ?? "not found"}, roles [${roles.map((r) => r.name).join(", ")}], skipped.`);
      continue;
    }
    const role = roles.first();
    const targets = [category, ...channels.filter((c) => c?.parentId === category.id).values()];
    for (const target of targets) {
      await target.permissionOverwrites.edit(guild.roles.everyone, { ViewChannel: false });
      await target.permissionOverwrites.edit(role, { ViewChannel: true });
      await target.permissionOverwrites.edit(guild.members.me, { ViewChannel: true });
      for (const staffRole of staff.values()) await target.permissionOverwrites.edit(staffRole, { ViewChannel: true });
      // Anyone else who was explicitly allowed to see it loses that.
      const keep = new Set([guild.roles.everyone.id, role.id, guild.members.me.id, ...staff.keys()]);
      for (const overwrite of target.permissionOverwrites.cache.values()) {
        if (!keep.has(overwrite.id) && overwrite.allow.has(P.ViewChannel)) {
          await overwrite.edit({ ViewChannel: null });
          console.log(`Hood access ${hood}: ${target.name} no longer grants viewing to ${overwrite.id}.`);
        }
      }
    }
    done.push(hood);
    fs.writeFileSync(markerPath, JSON.stringify(done));
    console.log(`Hood access ${hood}: ${targets.length} channel(s) now visible only to "${role.name}" and staff (${staff.map((r) => r.name).join(", ")}).`);
  }
}
