// Self-service "bunny time" ping roles: one button per neighbourhood toggles its role.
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

const NEIGHBOURHOODS = [
  { key: "sugar", name: "SugarBunnies", emoji: "🍭" },
  { key: "honey", name: "HoneyBunnies", emoji: "🍯" },
  { key: "fudge", name: "FudgeBunnies", emoji: "🍫" },
  { key: "butter", name: "ButterBunnies", emoji: "🧈" },
  { key: "cream", name: "CreamBunnies", emoji: "🥛" },
];
const PICTURE = "https://cdn.discordapp.com/emojis/1396492729462030358.png?size=160";
const APPLY_ROLES_ID = "1544526093074038877";
const roleName = (neighbourhood) => `${neighbourhood.name} Bunny Time`;

export const data = new SlashCommandBuilder()
  .setName("bunnytime")
  .setDescription("Bunny time notifications")
  .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
  .addSubcommand((sub) => sub.setName("panel").setDescription("Post the bunny time notification message in this channel"));

async function findOrCreateRole(guild, neighbourhood) {
  const roles = await guild.roles.fetch();
  return (
    roles.find((role) => role.name === roleName(neighbourhood)) ??
    guild.roles.create({ name: roleName(neighbourhood), permissions: [], mentionable: true, reason: "Bunny time notifications" })
  );
}

export function buildPanel() {
  const embed = new EmbedBuilder()
    .setTitle("Hop To It! 🐇")
    .setDescription(
      [
        "Ears up, bakers! Choose your neighbourhood below and we'll give you a shout when bunny time rolls around 🧁",
        "",
        ...NEIGHBOURHOODS.map((n) => `${n.emoji} ${n.name}`),
        "",
        "-# Press a button again to switch the notification off.",
      ].join("\n")
    )
    .setThumbnail(PICTURE)
    .setColor(PANEL_COLOR);
  const row = new ActionRowBuilder().addComponents(
    NEIGHBOURHOODS.map((n) =>
      new ButtonBuilder().setCustomId(`bunnytime:${n.key}`).setEmoji(n.emoji).setStyle(ButtonStyle.Secondary)
    )
  );
  return { embeds: [embed], components: [row] };
}

// Brings an already posted panel up to date.
export async function refreshPanel(client) {
  // Members must be able to tag these roles, so make sure every one is mentionable.
  for (const guild of client.guilds.cache.values()) {
    const roles = await guild.roles.fetch();
    for (const neighbourhood of NEIGHBOURHOODS) {
      const role = roles.find((r) => r.name === roleName(neighbourhood));
      if (role && !role.mentionable) {
        await role.setMentionable(true, "Members can tag bunny time roles");
        console.log(`Made ${role.name} mentionable.`);
      }
    }
  }
  const channel = await client.channels.fetch(APPLY_ROLES_ID);
  const messages = await channel.messages.fetch({ limit: 50 });
  for (const message of messages.values()) {
    const isPanel = message.author.id === client.user.id && message.components[0]?.components[0]?.customId?.startsWith("bunnytime:");
    if (!isPanel || message.embeds[0]?.thumbnail) continue;
    await message.edit(buildPanel());
    console.log("Updated the bunny time panel.");
  }
}

export async function execute(interaction) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  try {
    for (const neighbourhood of NEIGHBOURHOODS) await findOrCreateRole(interaction.guild, neighbourhood);
    await interaction.channel.send(buildPanel());
  } catch (error) {
    console.error("Failed to post the bunny time panel:", error.message);
    await interaction.editReply("I couldn't do that. I need the Manage Roles permission and permission to post here.");
    return;
  }
  await interaction.editReply("Posted. The bunny time roles are ready.");
}

export async function handleButton(interaction) {
  const neighbourhood = NEIGHBOURHOODS.find((n) => n.key === interaction.customId.split(":")[1]);
  if (!neighbourhood) return;
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  try {
    const role = await findOrCreateRole(interaction.guild, neighbourhood);
    const has = interaction.member.roles.cache.has(role.id);
    await interaction.member.roles[has ? "remove" : "add"](role);
    await interaction.editReply(
      `${neighbourhood.emoji} Bunny time notifications for **${neighbourhood.name}** are now **${has ? "off" : "on"}**.`
    );
  } catch (error) {
    console.error("Failed to toggle a bunny time role:", error.message);
    await interaction.editReply("I couldn't change your role. Please open a support ticket.");
  }
}
