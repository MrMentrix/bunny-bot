// Self-service notification roles: one button per topic toggles its role.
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

const TOPICS = [
  { key: "events", name: "Upcoming Events", emoji: "🎉" },
  { key: "announcements", name: "Server Announcements", emoji: "📣" },
  { key: "news", name: "Hay Day News", emoji: "🗞️" },
  { key: "freebies", name: "Hay Day Freebies", emoji: "🎁" },
];

export const data = new SlashCommandBuilder()
  .setName("notifications")
  .setDescription("Notification roles")
  .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
  .addSubcommand((sub) => sub.setName("panel").setDescription("Post the notification message in this channel"));

const WHITE = 0xffffff;
const findRole = (guild, roles, topic) =>
  roles.find(
    (role) =>
      role.name.toLowerCase() === topic.name.toLowerCase() &&
      !role.managed &&
      (role.permissions.bitfield & ~guild.roles.everyone.permissions.bitfield) === 0n
  );

async function whiten(role) {
  if (role.colors.primaryColor === WHITE || !role.editable) return;
  await role.setColors({ primaryColor: WHITE }, "Notification roles are white");
  console.log(`Recoloured ${role.name} to white.`);
}

// Colours the notification roles that already exist.
export async function whitenTopicRoles(guild) {
  const roles = await guild.roles.fetch();
  for (const topic of TOPICS) {
    const role = findRole(guild, roles, topic);
    if (role) await whiten(role);
  }
}

// An existing role with the same name is reused, but only if it grants no permissions beyond @everyone's.
async function findOrCreateRole(guild, topic) {
  const existing = findRole(guild, await guild.roles.fetch(), topic);
  if (existing) {
    await whiten(existing);
    return existing;
  }
  return guild.roles.create({ name: topic.name, colors: { primaryColor: WHITE }, permissions: [], reason: "Notification roles" });
}

export function buildPanel() {
  const embed = new EmbedBuilder()
    .setTitle("The Bunny Bulletin 🗞️")
    .setDescription(
      [
        "Choose what you'd like a little tap on the shoulder for 🩷",
        "",
        ...TOPICS.map((topic) => `${topic.emoji} ${topic.name}`),
        "",
        "-# Press a button again to switch the notification off.",
      ].join("\n")
    )
    .setColor(PANEL_COLOR);
  const row = new ActionRowBuilder().addComponents(
    TOPICS.map((topic) =>
      new ButtonBuilder().setCustomId(`notifications:${topic.key}`).setEmoji(topic.emoji).setStyle(ButtonStyle.Secondary)
    )
  );
  return { embeds: [embed], components: [row] };
}

export async function execute(interaction) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  try {
    for (const topic of TOPICS) await findOrCreateRole(interaction.guild, topic);
    await interaction.channel.send(buildPanel());
  } catch (error) {
    console.error("Failed to post the notification panel:", error.message);
    await interaction.editReply("I couldn't do that. I need the Manage Roles permission and permission to post here.");
    return;
  }
  await interaction.editReply("Posted. The notification roles are ready.");
}

export async function handleButton(interaction) {
  const topic = TOPICS.find((t) => t.key === interaction.customId.split(":")[1]);
  if (!topic) return;
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  try {
    const role = await findOrCreateRole(interaction.guild, topic);
    const has = interaction.member.roles.cache.has(role.id);
    await interaction.member.roles[has ? "remove" : "add"](role);
    await interaction.editReply(`${topic.emoji} **${topic.name}** notifications are now **${has ? "off" : "on"}**.`);
  } catch (error) {
    console.error("Failed to toggle a notification role:", error.message);
    await interaction.editReply("I couldn't change your role. Please open a support ticket.");
  }
}
