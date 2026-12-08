// New members get the unverified role until they have the guest role or a neighbourhood role.
import { ELIGIBLE_ROLE_IDS, isEligible } from "./giveawayScheduler.js"; // guest + the five neighbourhoods

const findUnverified = (guild) => guild.roles.cache.find((role) => /^\W*unverified\W*$/iu.test(role.name));

export async function addUnverified(member) {
  if (member.user.bot || isEligible(member, ELIGIBLE_ROLE_IDS)) return;
  const role = findUnverified(member.guild);
  if (!role) return console.error("No unverified role found.");
  await member.roles.add(role, "New member").catch((error) => console.error("Failed to add the unverified role:", error.message));
}

export async function removeUnverified(member) {
  const role = findUnverified(member.guild);
  if (!role || !member.roles.cache.has(role.id) || !isEligible(member, ELIGIBLE_ROLE_IDS)) return;
  await member.roles.remove(role, "Verified").catch((error) => console.error("Failed to remove the unverified role:", error.message));
}

// Catches up on roles given while the bot was offline, and reports a setup problem early.
export async function checkUnverified(guild) {
  const role = findUnverified(guild);
  if (!role) return console.error(`No unverified role found in ${guild.name}.`);
  if (!role.editable) console.error(`${role.name} is above the Bunny role and can't be assigned.`);
  const members = await guild.members.fetch();
  for (const member of members.values()) await removeUnverified(member);
  console.log("Unverified check done.");
}
