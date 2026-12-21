// Supply requests in #request-help: a button opens a form, neighbours offer help, the card gets marked done.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  MessageFlags,
  ModalBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder,
  TextInputBuilder,
  TextInputStyle,
  UserSelectMenuBuilder,
} from "discord.js";
import { PANEL_COLOR } from "../config/theme.js";
import { findItem, renderStrip, searchItems } from "../utils/itemCatalog.js";
import { creditRequest, getRequest, leaderboard, recordRequest, weekKey } from "../utils/supplyDonations.js";
import { leaderboardLines } from "../utils/supplyScheduler.js";

const CHANNEL_ID = "1544577571511996416"; // request-help
const filePath = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data", "supplies.json");
const DONE_COLOR = 0x57f287;

const SLOTS = 4;
const NO_PINGS = { parse: [] };

export const data = new SlashCommandBuilder().setName("supplies").setDescription("Ask your neighbours for supplies");
data.addSubcommand((sub) => sub.setName("ask").setDescription("Ask for supplies with a free-text form"));
data.addSubcommand((sub) => {
  sub.setName("request").setDescription("Ask for specific items (pick them from the list)");
  for (let i = 1; i <= SLOTS; i++) {
    sub.addStringOption((o) => o.setName(`item${i}`).setDescription(`Item ${i}`).setAutocomplete(true).setRequired(i === 1));
    sub.addIntegerOption((o) => o.setName(`amount${i}`).setDescription(`Amount of item ${i}`).setMinValue(1).setMaxValue(9999).setRequired(i === 1));
  }
  return sub.addStringOption((o) => o.setName("note").setDescription("Note (optional)").setMaxLength(100));
});
data.addSubcommand((sub) => sub.setName("leaderboard").setDescription("Top helpers of this week"));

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

const sumAmounts = (text) => Math.max(1, Math.min(99999, (String(text).match(/\d+/g) ?? []).reduce((a, n) => a + Number(n), 0)));

// items: [{ name, amount }] for picked items; need: free text for the form fallback.
export function buildCard(userId, need, note, items = null) {
  const needs = items ? items.map((i) => `• ${i.name} x${i.amount}`).join("\n") : need;
  const embed = new EmbedBuilder()
    .setTitle("🧺 Supplies wanted")
    .setDescription([`**From:** <@${userId}>`, `**Needs:**${items ? "\n" : " "}${needs}`, note && `**Note:** ${note}`].filter(Boolean).join("\n"))
    .setColor(PANEL_COLOR);
  const row = new ActionRowBuilder().addComponents(
    button(`supplies:help:${userId}`, "I can help", "🙋"),
    button(`supplies:done:${userId}`, "Mark done", "✅")
  );
  return { embeds: [embed], components: [row], allowedMentions: NO_PINGS, total: items ? items.reduce((a, i) => a + i.amount, 0) : sumAmounts(need) };
}

async function postCard(client, userId, need, note, items) {
  const { total, ...card } = buildCard(userId, need, note, items);
  const strip = items ? await renderStrip(items) : null;
  if (strip) {
    card.files = [new AttachmentBuilder(strip, { name: "items.png" })];
    card.embeds[0].setImage("attachment://items.png");
  }
  const channel = await client.channels.fetch(CHANNEL_ID);
  const message = await channel.send(card);
  recordRequest(message.id, userId, total);
  await movePanel(client).catch((error) => console.error("Failed to move the supplies panel:", error.message));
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

export async function autocomplete(interaction) {
  const focused = interaction.options.getFocused(true);
  if (!focused.name.startsWith("item")) return interaction.respond([]);
  await interaction.respond(searchItems(focused.value).map((item) => ({ name: item.name, value: item.name })));
}

export async function execute(interaction) {
  const sub = interaction.options.getSubcommand();
  if (sub === "ask") return interaction.showModal(buildForm());
  if (sub === "leaderboard") {
    const rows = leaderboard(weekKey());
    const embed = new EmbedBuilder()
      .setTitle("Top helpers this week")
      .setDescription(rows.length ? leaderboardLines(rows).join("\n") : "No helpers yet this week. Be the first!")
      .setFooter({ text: "Weeks run Monday to Sunday, Sydney time. The top helper wins a BEM set (89 barn expansion materials)." })
      .setColor(PANEL_COLOR);
    return interaction.reply({ embeds: [embed], allowedMentions: NO_PINGS });
  }
  const items = [];
  for (let i = 1; i <= SLOTS; i++) {
    const name = interaction.options.getString(`item${i}`);
    const amount = interaction.options.getInteger(`amount${i}`);
    if (!name && !amount) continue;
    const item = name && findItem(name);
    if (!item || !amount) {
      return interaction.reply({ content: `Item ${i}: pick an item from the list and give an amount.`, flags: MessageFlags.Ephemeral });
    }
    const existing = items.find((x) => x.name === item.name);
    if (existing) existing.amount += amount;
    else items.push({ name: item.name, amount });
  }
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  await postCard(interaction.client, interaction.user.id, null, interaction.options.getString("note")?.trim(), items);
  await interaction.editReply(`Posted in <#${CHANNEL_ID}> 🧺`);
}

export async function handleModalSubmit(interaction) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const need = interaction.fields.getTextInputValue("need").trim();
  const note = interaction.fields.getTextInputValue("note").trim();
  await postCard(interaction.client, interaction.user.id, need, note, null);
  await interaction.editReply(`Posted in <#${CHANNEL_ID}> 🧺`);
}

const helpersOf = (description) => {
  const line = description.split("\n").find((l) => l.startsWith("**Helping:**")) ?? "";
  return [...line.matchAll(/<@(\d+)>/g)].map((m) => m[1]);
};

// Total item count of a card: from the stored record, or worked out from the card text (older cards).
function totalOf(message, requesterId) {
  const stored = getRequest(message.id);
  if (stored) return stored.total;
  const description = message.embeds[0]?.description ?? "";
  const needs = description.match(/\*\*Needs:\*\*([\s\S]*?)(\n\*\*|$)/)?.[1] ?? "";
  return sumAmounts(needs.replace(/x(\d+)/g, "$1"));
}

const canClose = (interaction, requesterId) =>
  interaction.user.id === requesterId || interaction.memberPermissions?.has(PermissionFlagsBits.ManageMessages);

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
    await interaction.update({ embeds: [embed.setDescription(lines.join("\n").slice(0, 4096))], allowedMentions: NO_PINGS });
    await interaction.message.reply({
      content: `<@${requesterId}> ${mention} can help you out 🙋`,
      allowedMentions: { parse: [], users: [requesterId] },
    });
    return;
  }

  if (!canClose(interaction, requesterId)) {
    return interaction.reply({ content: "Only the person asking (or staff) can mark this done.", flags });
  }
  if (getRequest(interaction.message.id)?.creditedAt) return interaction.reply({ content: "This one is already done.", flags });

  if (action === "done") {
    const hint = helpersOf(embed.data.description).filter((id) => id !== requesterId).slice(0, 25);
    const select = new UserSelectMenuBuilder()
      .setCustomId(`supplies:pick:${requesterId}:${interaction.message.id}`)
      .setPlaceholder("Who helped?")
      .setMinValues(1)
      .setMaxValues(10);
    if (hint.length) select.setDefaultUsers(hint.slice(0, 10));
    const close = button(`supplies:close:${requesterId}:${interaction.message.id}`, "Nobody helped, just close", "✅");
    return interaction.reply({
      content: "Who helped you? Pick everyone who delivered. They will be credited for this week's leaderboard.",
      components: [new ActionRowBuilder().addComponents(select), new ActionRowBuilder().addComponents(close)],
      flags,
    });
  }

  if (action === "close") {
    const [, , , messageId] = interaction.customId.split(":");
    await finish(interaction, messageId, requesterId, []);
  }
}

export async function handleSelect(interaction) {
  const [, action, requesterId, messageId] = interaction.customId.split(":");
  if (action !== "pick") return;
  if (!canClose(interaction, requesterId)) {
    return interaction.reply({ content: "Only the person asking (or staff) can do this.", flags: MessageFlags.Ephemeral });
  }
  const helpers = [...interaction.users.values()].filter((u) => !u.bot && u.id !== requesterId).map((u) => u.id);
  if (!helpers.length) {
    return interaction.reply({ content: "Pick at least one helper (not yourself, no bots).", flags: MessageFlags.Ephemeral });
  }
  await finish(interaction, messageId, requesterId, helpers);
}

async function finish(interaction, messageId, requesterId, helpers) {
  const message = await interaction.channel.messages.fetch(messageId).catch(() => null);
  if (!message) return interaction.update({ content: "I can't find that request card any more.", components: [] });
  const credited = creditRequest(messageId, requesterId, totalOf(message, requesterId), helpers);
  if (!credited) return interaction.update({ content: "This one is already done.", components: [] });
  const embed = EmbedBuilder.from(message.embeds[0]).setTitle("✅ Sorted").setColor(DONE_COLOR);
  if (helpers.length) {
    embed.setDescription(`${embed.data.description}\n**Thanks to:** ${helpers.map((id) => `<@${id}>`).join(", ")}`.slice(0, 4096));
  }
  await message.edit({ embeds: [embed], components: [], allowedMentions: NO_PINGS });
  await interaction.update({ content: helpers.length ? "Done, thank you! Your helpers were credited." : "Closed.", components: [] });
}
