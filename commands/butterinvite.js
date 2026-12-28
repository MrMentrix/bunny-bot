// /butterinvite (staff): opens a private ticket that invites a member to ButterBunnies. The answers are collected in one staff list.
import { MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import { ANSWERS, addInvite, buildInvite, getInvite, refreshList, setAnswer } from "../utils/hoodInvites.js";
import { ticketRow } from "../utils/ticketButtons.js";
import { buildTagMessage } from "./hoodtag.js";
import { openTicketChannel } from "./ticket.js";

const flags = MessageFlags.Ephemeral;

export const data = new SlashCommandBuilder()
  .setName("butterinvite")
  .setDescription("Invite a member to ButterBunnies in a private ticket (staff)")
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
  .setDMPermission(false)
  .addUserOption((o) => o.setName("member").setDescription("Who to invite").setRequired(true));

// Opens the ticket; returns { channel } or { error }.
export async function inviteMember(guild, member) {
  if (member.user.bot) return { error: "That's a bot, pick a member." };
  const before = getInvite(member.id);
  if (before && guild.channels.cache.has(before.channelId)) return { error: `${member.displayName} already has an invitation: <#${before.channelId}>` };
  const channel = await openTicketChannel(guild, "invite", member.user, null);
  addInvite(member.id, { name: member.displayName, channelId: channel.id });
  await channel.send(buildInvite(member.id, member.displayName, ticketRow()));
  await refreshList(guild.client);
  return { channel };
}

export async function execute(interaction) {
  const member = await interaction.guild.members.fetch(interaction.options.getUser("member", true).id).catch(() => null);
  if (!member) return interaction.reply({ content: "That person isn't in the server.", flags });
  await interaction.deferReply({ flags });
  const { channel, error } = await inviteMember(interaction.guild, member);
  await interaction.editReply({ content: error ?? `Invitation sent: ${channel}`, allowedMentions: { parse: [] } });
}

export async function handleButton(interaction) {
  const [, answer, userId] = interaction.customId.split(":");
  if (!ANSWERS[answer]) return;
  const reply = { content: ANSWERS[answer], embeds: answer === "yes" ? buildTagMessage("butter").embeds : [], allowedMentions: { parse: [] } };
  const invite = getInvite(userId);
  if (invite?.channelId !== interaction.channelId) return interaction.reply({ ...reply, content: `*Only a preview, this is what they would see:*\n\n${reply.content}`, flags });
  if (interaction.user.id !== userId) return interaction.reply({ content: "Only the invited member can answer.", flags });
  if (invite.answer === answer) return interaction.reply({ content: "Got it, that's already your answer! 🐰", flags });
  setAnswer(userId, answer);
  await interaction.reply(reply);
  await refreshList(interaction.client);
}
