// One-time: gives the unverified role to existing members without a guest or neighbourhood role.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { addUnverified } from "./unverified.js";
import { ELIGIBLE_ROLE_IDS, isEligible } from "./giveawayScheduler.js";

const marker = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data", "unverified-backfill.done");
const STAFF = ["Administrator", "ManageGuild", "ManageRoles", "ManageChannels", "ManageMessages", "KickMembers", "BanMembers", "ModerateMembers"];
const LIMIT = 60; // about 20 expected; far more would mean something is wrong

export async function backfillUnverified(guild) {
  if (fs.existsSync(marker)) return;
  const members = [...guild.members.cache.values()]; // just loaded by checkUnverified
  const missing = members.filter((m) => !m.user.bot && !isEligible(m, ELIGIBLE_ROLE_IDS));
  const isStaff = (m) => m.id === guild.ownerId || m.permissions.any(STAFF);
  const targets = missing.filter((m) => !isStaff(m));
  const staff = missing.filter(isStaff).map((m) => m.user.username);
  console.log(`Unverified backfill: ${targets.length} of ${members.length} members; staff skipped: ${staff.join(", ") || "none"}`);
  if (targets.length > LIMIT) return console.error("Unverified backfill not applied: more members than expected.");
  for (const member of targets) await addUnverified(member);
  const added = targets.filter((m) => guild.members.cache.get(m.id)?.roles.cache.some((r) => /unverified/i.test(r.name)));
  console.log(`Unverified backfill finished: ${added.length}/${targets.length} have the role.`);
  fs.writeFileSync(marker, new Date().toISOString());
}
