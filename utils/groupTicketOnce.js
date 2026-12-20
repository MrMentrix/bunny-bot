// One-off: a private ticket channel for several members (staff see it too), with the usual Close button.
// data/group-ticket.json: { "id", "name", "categoryId", "creatorId", "members": [user ids], "text" }. Runs once per id (data/group-ticket.done.json).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ActionRowBuilder, ChannelType, PermissionsBitField } from "discord.js";
import { closeTicketButton } from "../commands/ticket.js";
import { getGuildConfig } from "./configStore.js";
import { createTicket } from "./ticketStore.js";

const dataDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data");
const specPath = path.join(dataDir, "group-ticket.json");
const donePath = path.join(dataDir, "group-ticket.done.json");

export async function openGroupTicketOnce(guild) {
  if (!fs.existsSync(specPath)) return;
  const spec = JSON.parse(fs.readFileSync(specPath, "utf8"));
  const done = fs.existsSync(donePath) ? JSON.parse(fs.readFileSync(donePath, "utf8")) : [];
  if (done.includes(spec.id)) return;
  fs.writeFileSync(donePath, JSON.stringify([...done, spec.id])); // first: never two channels
  const access = [PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.SendMessages, PermissionsBitField.Flags.ReadMessageHistory];
  const config = getGuildConfig(guild.id);
  const staffRoles = ["supporter-role", "moderator-role"].map((key) => config[key]).filter(Boolean);
  const channel = await guild.channels.create({
    name: spec.name,
    type: ChannelType.GuildText,
    parent: spec.categoryId,
    permissionOverwrites: [
      { id: guild.roles.everyone.id, type: 0, deny: [PermissionsBitField.Flags.ViewChannel] },
      { id: guild.client.user.id, type: 1, allow: [...access, PermissionsBitField.Flags.ManageChannels] },
      ...spec.members.map((id) => ({ id, type: 1, allow: access })),
      ...staffRoles.map((id) => ({ id, type: 0, allow: access })),
    ],
  });
  createTicket(channel.id, { guildId: guild.id, type: "support-services", creatorId: spec.creatorId, createdAt: Date.now() });
  await channel.send({
    content: spec.text,
    allowedMentions: { parse: [], users: spec.members },
    components: [new ActionRowBuilder().addComponents(closeTicketButton())],
  });
  console.log(`Group ticket ${spec.id}: opened ${channel.name} (${channel.id}).`);
}
