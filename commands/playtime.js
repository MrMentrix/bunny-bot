// "How long have you played" self-roles: one per person, pressing your current one removes it.
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from "discord.js";
import { PANEL_COLOR } from "../config/theme.js";

const WHITE = 0xffffff;
const DURATIONS = [
  "1 month+", "3 months+", "6 months+", "1 year+",
  "3 years+", "5 years+", "8 years+", "10 years+",
];
const roleName = (duration) => `Playing ${duration}`;

export const data = new SlashCommandBuilder()
  .setName("playtime")
  .setDescription("Hay Day playing time roles")
  .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
  .addSubcommand((sub) => sub.setName("panel").setDescription("Post the playing time message in this channel"));

// An existing role with the same name is reused, but only if it grants no permissions beyond @everyone's.
const findRole = (guild, roles, duration) =>
  roles.find(
    (role) =>
      role.name === roleName(duration) &&
      !role.managed &&
      (role.permissions.bitfield & ~guild.roles.everyone.permissions.bitfield) === 0n
  );

async function findOrCreateRole(guild, roles, duration) {
  return (
    findRole(guild, roles, duration) ??
    guild.roles.create({ name: roleName(duration), colors: { primaryColor: WHITE }, permissions: [], reason: "Playing time roles" })
  );
}

export function buildPanel() {
  const embed = new EmbedBuilder()
    .setTitle("How Long Have You Been Hopping? 🐇")
    .setDescription("How long have you been playing Hay Day? Tap the one that fits 🩷\n\n-# Tap your choice again to remove it.")
    .setColor(PANEL_COLOR);
  const buttons = DURATIONS.map((duration, index) =>
    new ButtonBuilder().setCustomId(`playtime:${index}`).setLabel(duration).setStyle(ButtonStyle.Secondary)
  );
  const rows = [buttons.slice(0, 4), buttons.slice(4)].map((row) => new ActionRowBuilder().addComponents(row));
  return { embeds: [embed], components: rows };
}

export async function execute(interaction) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  try {
    const roles = await interaction.guild.roles.fetch();
    for (const duration of DURATIONS) await findOrCreateRole(interaction.guild, roles, duration);
    await interaction.channel.send(buildPanel());
  } catch (error) {
    console.error("Failed to post the playing time panel:", error.message);
    await interaction.editReply("I couldn't do that. I need the Manage Roles permission and permission to post here.");
    return;
  }
  await interaction.editReply("Posted. The playing time roles are ready.");
}

export async function handleButton(interaction) {
  const duration = DURATIONS[Number(interaction.customId.split(":")[1])];
  if (!duration) return;
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  try {
    const roles = await interaction.guild.roles.fetch();
    const role = await findOrCreateRole(interaction.guild, roles, duration);
    const mine = interaction.member.roles.cache;
    if (mine.has(role.id)) {
      await interaction.member.roles.remove(role);
      await interaction.editReply(`Removed **${duration}**.`);
      return;
    }
    await interaction.member.roles.add(role);
    for (const other of DURATIONS) {
      const old = other !== duration && findRole(interaction.guild, roles, other);
      if (old && mine.has(old.id)) await interaction.member.roles.remove(old);
    }
    await interaction.editReply(`You're set to **${duration}** 🐇`);
  } catch (error) {
    console.error("Failed to set a playing time role:", error.message);
    await interaction.editReply("I couldn't change your role. Please open a support ticket.");
  }
}
