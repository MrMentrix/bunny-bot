// Supply requests in #request-help: a button opens a form, neighbours offer help, the card gets marked done.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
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

const CHANNEL_ID = "1544577571511996416"; // request-help
const filePath = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data", "supplies.json");
const DONE_COLOR = 0x57f287;

export const data = new SlashCommandBuilder().setName("supplies").setDescription("Ask your neighbours for supplies");

const button = (customId, label, emoji) =>
  new ButtonBuilder().setCustomId(customId).setLabel(label).setEmoji(emoji).setStyle(ButtonStyle.Secondary);

export function buildPanel() {
  const embed = new EmbedBuilder()
    .setTitle("Need A Helping Paw? 🧺")
    .setDescription("Tap below to ask your neighbours for supplies. Someone will hop in to help 🩷")
    .setColor(PANEL_COLOR);
  return { embeds: [embed], components: [new ActionRowBuilder().addComponents(button("supplies:ask", "Ask for supplies", "🧺"))] };
}

export function buildForm() {
  const row = (input) => new ActionRowBuilder().addComponents(input);
  return new ModalBuilder()
    .setCustomId("supplies:form")
    .setTitle("🧺 Ask for supplies")
    .addComponents(
      row(new TextInputBuilder().setCustomId("need").setLabel("What do you need?").setPlaceholder("e.g. 20 bolts, 15 planks").setStyle(TextInputStyle.Paragraph).setMaxLength(500).setRequired(true)),
      row(new TextInputBuilder().setCustomId("note").setLabel("Note (optional)").setPlaceholder("e.g. for derby stacking, farm tag #ABC").setStyle(TextInputStyle.Short).setMaxLength(100).setRequired(false))
    );
}

export function buildCard(userId, need, note) {
  const embed = new EmbedBuilder()
    .setTitle("🧺 Supplies wanted")
    .setDescription([`**From:** <@${userId}>`, `**Needs:** ${need}`, note && `**Note:** ${note}`].filter(Boolean).join("\n"))
    .setColor(PANEL_COLOR);
  const row = new ActionRowBuilder().addComponents(
    button(`supplies:help:${userId}`, "I can help", "🙋"),
    button(`supplies:done:${userId}`, "Mark done", "✅")
  );
  return { embeds: [embed], components: [row], allowedMentions: { parse: [] } };
}

const savedPanel = () => (fs.existsSync(filePath) ? JSON.parse(fs.readFileSync(filePath, "utf8")).panelId : null);

// Keeps the button at the bottom of the channel: post a new panel, then remove the old one.
let queue = Promise.resolve();
export function movePanel(client, onlyIfMissing = false) {
  queue = queue.catch(() => {}).then(async () => {
    const channel = await client.channels.fetch(CHANNEL_ID);
    const oldId = savedPanel();
    const old = oldId ? await channel.messages.fetch(oldId).catch(() => null) : null;
    if (onlyIfMissing && old) return;
    const panel = await channel.send(buildPanel());
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify({ panelId: panel.id }));
    await old?.delete().catch(() => null);
  });
  return queue;
}

export async function execute(interaction) {
  await interaction.showModal(buildForm());
}

export async function handleModalSubmit(interaction) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const need = interaction.fields.getTextInputValue("need").trim();
  const note = interaction.fields.getTextInputValue("note").trim();
  const channel = await interaction.client.channels.fetch(CHANNEL_ID);
  await channel.send(buildCard(interaction.user.id, need, note));
  await interaction.editReply(`Posted in <#${CHANNEL_ID}> 🧺`);
  await movePanel(interaction.client).catch((error) => console.error("Failed to move the supplies panel:", error.message));
}

export async function handleButton(interaction) {
  const [, action, requesterId] = interaction.customId.split(":");
  if (action === "ask") return interaction.showModal(buildForm());
  const flags = MessageFlags.Ephemeral;
  const embed = EmbedBuilder.from(interaction.message.embeds[0]);
  const lines = embed.data.description.split("\n");
  const helperLine = lines.findIndex((line) => line.startsWith("**Helping:**"));

  if (action === "help") {
    if (interaction.user.id === requesterId) return interaction.reply({ content: "That's your own request 😄", flags });
    const mention = `<@${interaction.user.id}>`;
    if (helperLine >= 0 && lines[helperLine].includes(mention)) return interaction.reply({ content: "You're already on it.", flags });
    if (helperLine >= 0) lines[helperLine] += `, ${mention}`;
    else lines.push(`**Helping:** ${mention}`);
    await interaction.update({ embeds: [embed.setDescription(lines.join("\n").slice(0, 4096))], allowedMentions: { parse: [] } });
    await interaction.message.reply({
      content: `<@${requesterId}> ${mention} can help you out 🙋`,
      allowedMentions: { parse: [], users: [requesterId] },
    });
    return;
  }

  const helping = helperLine >= 0 && lines[helperLine].includes(`<@${interaction.user.id}>`);
  const staff = interaction.memberPermissions?.has(PermissionFlagsBits.ManageMessages);
  if (interaction.user.id !== requesterId && !helping && !staff) {
    return interaction.reply({ content: "Only the person asking, a helper or staff can mark this done.", flags });
  }
  await interaction.update({
    embeds: [embed.setTitle("✅ Sorted").setColor(DONE_COLOR)],
    components: [],
    allowedMentions: { parse: [] },
  });
}
