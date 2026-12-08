// Suggestion box: a button opens a form, Bunny posts the idea with the author's name and 👍/👎.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  EmbedBuilder,
  MessageFlags,
  ModalBuilder,
  SlashCommandBuilder,
  TextInputBuilder,
  TextInputStyle,
} from "discord.js";
import { PANEL_COLOR } from "../config/theme.js";

const CATEGORY_ID = "1548676301844520990"; // Community
const CHANNEL_NAME = "🥕∣│suggestions";
const filePath = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data", "suggestions.json");
const read = () => (fs.existsSync(filePath) ? JSON.parse(fs.readFileSync(filePath, "utf8")) : {});
const write = (data) => {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(data));
};

export const data = new SlashCommandBuilder().setName("suggest").setDescription("Share an idea for the server");

export function buildPanel() {
  const embed = new EmbedBuilder()
    .setTitle("The Suggestion Burrow 💡")
    .setDescription("Got an idea for Bunny Bakers? Tap below to share it, then vote on the others with 👍 or 👎")
    .setColor(PANEL_COLOR);
  const button = new ButtonBuilder().setCustomId("suggest:open").setLabel("Share an idea").setEmoji("💡").setStyle(ButtonStyle.Secondary);
  return { embeds: [embed], components: [new ActionRowBuilder().addComponents(button)] };
}

export function buildForm() {
  const input = new TextInputBuilder()
    .setCustomId("idea")
    .setLabel("Your idea (your name will be shown)")
    .setStyle(TextInputStyle.Paragraph)
    .setMaxLength(1500)
    .setRequired(true);
  return new ModalBuilder().setCustomId("suggest:form").setTitle("💡 Share an idea").addComponents(new ActionRowBuilder().addComponents(input));
}

export function buildCard(name, avatarURL, idea) {
  return {
    embeds: [new EmbedBuilder().setAuthor({ name, iconURL: avatarURL }).setDescription(idea).setColor(PANEL_COLOR)],
    allowedMentions: { parse: [] },
  };
}

// Creates the channel (read-only, voting allowed) and keeps the button at the bottom.
let queue = Promise.resolve();
export function setupSuggestions(guild, { move = false } = {}) {
  const result = queue.catch(() => {}).then(async () => {
    const category = guild.channels.cache.get(CATEGORY_ID);
    if (!category) return null;
    const saved = read();
    let channel =
      guild.channels.cache.get(saved.channelId) ??
      guild.channels.cache.find((c) => c.parentId === category.id && c.name.endsWith("suggestions"));
    if (!channel) {
      channel = await guild.channels.create({ name: CHANNEL_NAME, type: ChannelType.GuildText, parent: category, reason: "Suggestion box" });
      await channel.permissionOverwrites.edit(guild.roles.everyone, { SendMessages: false });
      console.log(`Created the suggestions channel ${channel.id}.`);
    }
    const old = saved.panelId ? await channel.messages.fetch(saved.panelId).catch(() => null) : null;
    let panelId = old?.id;
    if (move || !old) {
      panelId = (await channel.send(buildPanel())).id;
      await old?.delete().catch(() => null);
    }
    write({ channelId: channel.id, panelId });
    return channel;
  });
  queue = result;
  return result;
}

export async function execute(interaction) {
  await interaction.showModal(buildForm());
}

export async function handleButton(interaction) {
  await interaction.showModal(buildForm());
}

export async function handleModalSubmit(interaction) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const channel = await setupSuggestions(interaction.guild);
  if (!channel) return interaction.editReply("The suggestion box isn't available right now.");
  const idea = interaction.fields.getTextInputValue("idea").trim();
  const card = await channel.send(buildCard(interaction.member.displayName, interaction.member.displayAvatarURL({ size: 128 }), idea));
  await interaction.editReply(`Thank you! Your idea is in <#${channel.id}> 💡`);
  try {
    await card.react("👍");
    await card.react("👎");
    await setupSuggestions(interaction.guild, { move: true });
  } catch (error) {
    console.error("Failed to finish a suggestion:", error.message);
  }
}
