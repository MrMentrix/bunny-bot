// One-off: creates a staff role and a private staff channel for it. data/team-once.json:
// { "id", "role": {name, color, hoist, belowRole}, "channel": {name, parent}, "members": [user ids] }.
// The channel gets the overwrites of its category plus the new role. Runs once per id (data/team-once.done.json).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ChannelType, PermissionFlagsBits } from "discord.js";

const dataDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data");
const specPath = path.join(dataDir, "team-once.json");
const donePath = path.join(dataDir, "team-once.done.json");

export async function createTeamOnce(guild) {
  if (!fs.existsSync(specPath)) return;
  const spec = JSON.parse(fs.readFileSync(specPath, "utf8"));
  const done = fs.existsSync(donePath) ? JSON.parse(fs.readFileSync(donePath, "utf8")) : [];
  if (done.includes(spec.id)) return;
  fs.writeFileSync(donePath, JSON.stringify([...done, spec.id]));
  const roles = await guild.roles.fetch();
  let role = roles.find((r) => r.name === spec.role.name);
  if (!role) {
    role = await guild.roles.create({ name: spec.role.name, color: spec.role.color, hoist: spec.role.hoist, mentionable: false, permissions: [], reason: "Content team" });
    const below = roles.get(spec.role.belowRole);
    if (below) await role.setPosition(below.position).catch((error) => console.error("Role position failed:", error.message));
    console.log(`Created role ${role.name} (${role.id}).`);
  }
  const parent = await guild.channels.fetch(spec.channel.parent);
  const channel = await guild.channels.create({
    name: spec.channel.name,
    type: ChannelType.GuildText,
    parent: parent.id,
    permissionOverwrites: [
      ...parent.permissionOverwrites.cache.map((o) => ({ id: o.id, type: o.type, allow: o.allow, deny: o.deny })),
      { id: role.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.SendMessages, PermissionFlagsBits.AttachFiles, PermissionFlagsBits.EmbedLinks] },
    ],
    reason: "Content team channel",
  });
  console.log(`Created channel ${channel.name} (${channel.id}).`);
  for (const id of spec.members ?? []) {
    const member = await guild.members.fetch(id).catch(() => null);
    if (member) await member.roles.add(role, "Content team");
    console.log(`Role given to ${member?.displayName ?? id}.`);
  }
}
