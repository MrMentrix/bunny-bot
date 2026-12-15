// /openticket (staff): opens a ticket for a member, e.g. to check in or to talk about a derby violation. The channel is named after their username.
import { ActionRowBuilder, MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import { closeTicketButton, openTicketChannel } from "./ticket.js";
import { TICKET_TYPES } from "../config/ticketTypes.js";

const TYPES = { checkin: "support-services", violation: "violation" };

export const data = new SlashCommandBuilder()
  .setName("openticket")
  .setDescription("Open a ticket for a member, for example to check in or discuss a violation (staff)")
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
  .setDMPermission(false)
  .addUserOption((o) => o.setName("member").setDescription("Who the ticket is for").setRequired(true))
  .addStringOption((o) =>
    o
      .setName("type")
      .setDescription("What the ticket is for")
      .setRequired(true)
      .addChoices({ name: "Check-in", value: "checkin" }, { name: "Derby violation", value: "violation" })
  )
  .addStringOption((o) => o.setName("note").setDescription("A first message for the member (optional)").setMaxLength(1000));

export async function execute(interaction) {
  const user = interaction.options.getUser("member", true);
  if (user.bot) return interaction.reply({ content: "That's a bot, pick a member.", flags: MessageFlags.Ephemeral });
  const member = await interaction.guild.members.fetch(user.id).catch(() => null);
  if (!member) return interaction.reply({ content: "That person isn't in the server.", flags: MessageFlags.Ephemeral });

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const typeKey = TYPES[interaction.options.getString("type", true)];
  const note = interaction.options.getString("note")?.trim();
  const channel = await openTicketChannel(interaction.guild, typeKey, user, null);
  const label = TICKET_TYPES[typeKey].label;
  await channel.send({
    content: `<@${user.id}> a staff member opened a **${label}** ticket for you.${note ? `\n\n${note}` : ""}\n\n— opened by <@${interaction.user.id}>`,
    allowedMentions: { parse: [], users: [user.id] },
    components: [new ActionRowBuilder().addComponents(closeTicketButton())],
  });
  await interaction.editReply(`Ticket opened for ${user}: ${channel}`);
}
