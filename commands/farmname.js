// Members set their own server nickname from their farm name and level.
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
  ModalBuilder,
  SlashCommandBuilder,
  TextInputBuilder,
  TextInputStyle,
} from "discord.js";
import { setFarmNickname } from "../utils/farmName.js";

export const data = new SlashCommandBuilder().setName("farmname").setDescription("Set your server name to your farm name and level");

export const farmNameRow = () =>
  new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId("farmname:set").setLabel("Set my farm name").setEmoji("🚜").setStyle(ButtonStyle.Secondary)
  );

export function buildForm() {
  const input = (id, label, placeholder) =>
    new ActionRowBuilder().addComponents(
      new TextInputBuilder().setCustomId(id).setLabel(label).setPlaceholder(placeholder).setStyle(TextInputStyle.Short).setMaxLength(30).setRequired(true)
    );
  return new ModalBuilder()
    .setCustomId("farmname:form")
    .setTitle("🚜 Your farm")
    .addComponents(input("farm_name", "Farm name", "e.g. Wood"), input("farm_level", "Level (more farms: 67, 75)", "e.g. 74"));
}

export async function execute(interaction) {
  await interaction.showModal(buildForm());
}

export async function handleButton(interaction) {
  await interaction.showModal(buildForm());
}

export async function handleModalSubmit(interaction) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const result = await setFarmNickname(
    interaction.member,
    interaction.fields.getTextInputValue("farm_name"),
    interaction.fields.getTextInputValue("farm_level")
  );
  await interaction.editReply({ content: result.ok ? `You're now **${result.nickname}** 🚜` : result.reason, allowedMentions: { parse: [] } });
}
