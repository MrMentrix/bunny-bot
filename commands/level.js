// Members update just the level in their server name ("Wood | 77" -> "Wood | 78"); the farm name stays as it is.
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  MessageFlags,
  ModalBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder,
  TextInputBuilder,
  TextInputStyle,
} from "discord.js";
import { PANEL_COLOR } from "../config/theme.js";
import { setFarmNickname, splitNickname } from "../utils/farmName.js";

export const data = new SlashCommandBuilder()
  .setName("level")
  .setDescription("Update the farm level in your server name")
  .addBooleanOption((o) => o.setName("post_card").setDescription("Admins only: post the level card in this channel"));

export function buildPanel() {
  const embed = new EmbedBuilder()
    .setTitle("Levelled Up? 🎉")
    .setDescription("Tap the button, type your new level, done! I'll update your name for you 🩷")
    .setColor(PANEL_COLOR);
  const button = new ButtonBuilder().setCustomId("level:open").setLabel("Update my level").setEmoji("⭐").setStyle(ButtonStyle.Secondary);
  return { embeds: [embed], components: [new ActionRowBuilder().addComponents(button)] };
}

// One box, already filled with the current level(s).
export function buildForm(displayName) {
  const { levels } = splitNickname(displayName);
  const input = new TextInputBuilder()
    .setCustomId("level")
    .setLabel("Your level (more farms: 67, 75)")
    .setPlaceholder("e.g. 74")
    .setStyle(TextInputStyle.Short)
    .setMaxLength(40)
    .setRequired(true);
  if (levels.length) input.setValue(levels.join(", ").slice(0, 40));
  return new ModalBuilder().setCustomId("level:form").setTitle("⭐ Update my level").addComponents(new ActionRowBuilder().addComponents(input));
}

export async function execute(interaction) {
  if (interaction.options.getBoolean("post_card")) {
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
      return interaction.reply({ content: "Only admins can post the card.", flags: MessageFlags.Ephemeral });
    }
    await interaction.channel.send(buildPanel());
    return interaction.reply({ content: "Posted.", flags: MessageFlags.Ephemeral });
  }
  await interaction.showModal(buildForm(interaction.member.displayName));
}

export async function handleButton(interaction) {
  await interaction.showModal(buildForm(interaction.member.displayName));
}

export async function handleModalSubmit(interaction) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const { name } = splitNickname(interaction.member.displayName);
  const result = await setFarmNickname(interaction.member, name, interaction.fields.getTextInputValue("level"));
  await interaction.editReply({ content: result.ok ? `You're now **${result.nickname}** 🎉` : result.reason, allowedMentions: { parse: [] } });
}
