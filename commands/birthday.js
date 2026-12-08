// Members set or remove their own birthday (day and month only).
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  PermissionFlagsBits,
  LabelBuilder,
  MessageFlags,
  ModalBuilder,
  SlashCommandBuilder,
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
} from "discord.js";
import { PANEL_COLOR } from "../config/theme.js";
import { MONTHS, isValidDate, refreshList, removeBirthday, sendWishes, setBirthday } from "../utils/birthdays.js";

export const data = new SlashCommandBuilder()
  .setName("birthday")
  .setDescription("Your birthday")
  .addSubcommand((sub) => sub.setName("set").setDescription("Add or change your birthday"))
  .addSubcommand((sub) => sub.setName("remove").setDescription("Remove your birthday"))
  .addSubcommand((sub) => sub.setName("panel").setDescription("Admins: post the birthday card in this channel"));

export function buildPanel() {
  const embed = new EmbedBuilder()
    .setTitle("Some Bunny's Birthday 🎂")
    .setDescription("Add your birthday and we'll celebrate you on the day 🩷\n\n-# Day and month only. Pick your time zone too, so the wish arrives on time.")
    .setColor(PANEL_COLOR);
  const button = new ButtonBuilder().setCustomId("birthday:set").setLabel("Set Birthday").setEmoji("🎂").setStyle(ButtonStyle.Secondary);
  return { embeds: [embed], components: [new ActionRowBuilder().addComponents(button)] };
}

// The command is open to everyone, so the admin check for the panel happens here.
async function postPanel(interaction) {
  const flags = MessageFlags.Ephemeral;
  if (!interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
    return interaction.reply({ content: "Only admins can post the birthday card.", flags });
  }
  await interaction.deferReply({ flags });
  try {
    await interaction.channel.send(buildPanel());
    await interaction.editReply("Posted.");
  } catch (error) {
    console.error("Failed to post the birthday card:", error.message);
    await interaction.editReply("I couldn't post here. Please check my permissions.");
  }
}

export function buildForm() {
  const day = new TextInputBuilder().setCustomId("day").setStyle(TextInputStyle.Short).setPlaceholder("e.g. 14").setMaxLength(2).setRequired(true);
  const month = new StringSelectMenuBuilder()
    .setCustomId("month")
    .addOptions(MONTHS.map((label, index) => ({ label, value: String(index + 1) })));
  return new ModalBuilder()
    .setCustomId("birthday:form")
    .setTitle("🎂 Your birthday")
    .addLabelComponents(
      new LabelBuilder().setLabel("Day").setTextInputComponent(day),
      new LabelBuilder().setLabel("Month").setStringSelectMenuComponent(month)
    );
}

const update = (guild) => refreshList(guild).catch((error) => console.error("Failed to update the birthday list:", error.message));

async function remove(interaction) {
  const removed = removeBirthday(interaction.user.id);
  await interaction.reply({ content: removed ? "Your birthday has been removed." : "You haven't set a birthday.", flags: MessageFlags.Ephemeral });
  if (removed) await update(interaction.guild);
}

export async function execute(interaction) {
  if (interaction.options.getSubcommand() === "remove") return remove(interaction);
  if (interaction.options.getSubcommand() === "panel") return postPanel(interaction);
  await interaction.showModal(buildForm());
}

export async function handleButton(interaction) {
  if (interaction.customId === "birthday:remove") return remove(interaction);
  await interaction.showModal(buildForm());
}

export async function handleModalSubmit(interaction) {
  const text = interaction.fields.getTextInputValue("day").trim();
  const day = /^\d{1,2}$/.test(text) ? Number(text) : NaN;
  const month = Number(interaction.fields.getStringSelectValues("month")[0]);
  if (!isValidDate(day, month)) {
    await interaction.reply({ content: "That date doesn't exist. Please try again with a day number.", flags: MessageFlags.Ephemeral });
    return;
  }
  setBirthday(interaction.user.id, { day, month, name: interaction.member.displayName });
  await interaction.reply({ content: `Saved: **${day} ${MONTHS[month - 1]}** 🎂`, flags: MessageFlags.Ephemeral });
  await update(interaction.guild);
  await sendWishes(interaction.guild);
}
