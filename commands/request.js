// Item requests (/request) in #request-help: a button opens category/item pickers, neighbours offer help, the card gets marked done.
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
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
  UserSelectMenuBuilder,
} from "discord.js";
import { PANEL_COLOR } from "../config/theme.js";
import { renderStrip } from "../utils/itemCatalog.js";
import { CATEGORIES, MAX_OPTIONS } from "../utils/requestCategories.js";
import { creditRequest, getRequest, leaderboard, recordRequest, weekKey } from "../utils/supplyDonations.js";
import { deleteAny, editAny, sendAsTom } from "../utils/tomWebhook.js";
import { leaderboardLines } from "../utils/supplyScheduler.js";

const CHANNEL_ID = "1544577571511996416"; // request-help
const filePath = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data", "supplies.json");
const DONE_COLOR = 0x57f287;

const NO_PINGS = { parse: [] };

export const data = new SlashCommandBuilder().setName("request").setDescription("Ask your neighbours for items");
data.addSubcommand((sub) => sub.setName("new").setDescription("Pick the items you need and post a request"));
data.addSubcommand((sub) => sub.setName("panel").setDescription("Staff: post the request panel as Tom here and remove the old one"));
data.addSubcommand((sub) => sub.setName("leaderboard").setDescription("Top helpers of this week"));

const button = (customId, label, emoji, style = ButtonStyle.Secondary) =>
  new ButtonBuilder().setCustomId(customId).setLabel(label).setEmoji(emoji).setStyle(style);

export function buildPanel() {
  const embed = new EmbedBuilder()
    .setTitle("Need A Helping Paw? 🧺")
    .setDescription("Tap below, pick the items and amounts you need, and your neighbours will hop in to help 🩷")
    .setColor(PANEL_COLOR);
  return { embeds: [embed], components: [new ActionRowBuilder().addComponents(button("request:ask", "Request items", "🧺"))] };
}

// --- Picker: one ephemeral message per user, basket kept in memory for a while ---------------------------
export const MAX_ITEMS = 5;
export const MAX_AMOUNT = 999;
const TTL_MS = 30 * 60 * 1000;
const baskets = new Map(); // userId -> { items: Map(name -> amount), note, catId, mode, expires }

export function getBasket(userId, create = false) {
  const now = Date.now();
  for (const [id, b] of baskets) if (b.expires < now) baskets.delete(id);
  let basket = baskets.get(userId);
  if (!basket && create) {
    basket = { items: new Map(), note: "", catId: null, mode: "cat", expires: 0 };
    baskets.set(userId, basket);
  }
  if (basket) basket.expires = now + TTL_MS;
  return basket ?? null;
}

// Replaces the picks made from one category; returns false if the basket would exceed MAX_ITEMS.
export function setCategoryPicks(basket, categoryItems, picked) {
  const others = [...basket.items.keys()].filter((n) => !categoryItems.includes(n));
  const names = picked.filter((n) => categoryItems.includes(n));
  if (others.length + names.length > MAX_ITEMS) return false;
  for (const n of categoryItems) if (!names.includes(n)) basket.items.delete(n);
  for (const n of names) if (!basket.items.has(n)) basket.items.set(n, 1);
  return true;
}

export function parseAmount(text) {
  const t = String(text ?? "").trim();
  if (!/^\d{1,4}$/.test(t)) return null;
  const n = Number(t);
  return n >= 1 && n <= MAX_AMOUNT ? n : null;
}

export const basketItems = (basket) => [...basket.items].map(([name, amount]) => ({ name, amount }));

export function buildPicker(basket) {
  const items = basketItems(basket);
  const embed = new EmbedBuilder()
    .setTitle("🧺 Your request")
    .setDescription(
      (items.length
        ? items.map((i) => `**${i.amount}x** ${i.name}`).join("\n")
        : "Nothing picked yet. Choose a category below, then the items you need.") +
        (basket.note ? `\n\n**Note:** ${basket.note}` : "")
    )
    .setFooter({ text: `Up to ${MAX_ITEMS} different items per request. Use Set amounts to change how many (default 1).` })
    .setColor(PANEL_COLOR);
  const rows = [];
  const category = CATEGORIES.find((c) => c.id === basket.catId);
  const others = items.filter((i) => !category?.items.includes(i.name)).length;
  if (basket.mode === "items" && category) {
    const room = Math.min(MAX_ITEMS - others, category.items.length);
    if (room > 0) {
      rows.push(
        new ActionRowBuilder().addComponents(
          new StringSelectMenuBuilder()
            .setCustomId("request:items")
            .setPlaceholder(`${category.label}: choose items`)
            .setMinValues(0)
            .setMaxValues(room)
            .addOptions(category.items.map((name) => ({ label: name.slice(0, 100), value: name, default: basket.items.has(name) })))
        )
      );
    } else {
      embed.setFooter({ text: `Your basket is full (${MAX_ITEMS} items). Remove some or post the request.` });
    }
  } else {
    // Discord allows 25 options per menu, so the categories are spread over several menus.
    const strip = (label) => label.replace(/ \(\d+\/\d+\)$/, "");
    for (let m = 0; m * MAX_OPTIONS < CATEGORIES.length; m++) {
      const part = CATEGORIES.slice(m * MAX_OPTIONS, (m + 1) * MAX_OPTIONS);
      rows.push(
        new ActionRowBuilder().addComponents(
          new StringSelectMenuBuilder()
            .setCustomId(`request:cat:${m}`)
            .setPlaceholder(`Choose a category (${strip(part[0].label)} to ${strip(part.at(-1).label)})`.slice(0, 150))
            .addOptions(part.map((c) => ({ label: c.label.slice(0, 100), value: String(c.id), description: `${c.items.length} items` })))
        )
      );
    }
  }
  const empty = !items.length;
  rows.push(
    new ActionRowBuilder().addComponents(
      button("request:more", "Add more items", "➕").setDisabled(basket.mode === "cat"),
      button("request:amounts", "Set amounts", "🔢").setDisabled(empty),
      button("request:note", "Note", "📝"),
      button("request:clear", "Clear", "🗑️").setDisabled(empty && !basket.note),
      button("request:post", "Post request", "✅", ButtonStyle.Success).setDisabled(empty)
    )
  );
  return { embeds: [embed], components: rows, allowedMentions: NO_PINGS };
}

async function pickerView(basket) {
  const view = buildPicker(basket);
  const strip = basket.items.size ? await renderStrip(basketItems(basket)) : null;
  if (strip) {
    view.files = [new AttachmentBuilder(strip, { name: "basket.png" })];
    view.embeds[0].setImage("attachment://basket.png");
  } else {
    view.files = [];
  }
  view.attachments = [];
  return view;
}

export async function openPicker(interaction) {
  const basket = getBasket(interaction.user.id, true);
  basket.mode = "cat";
  const view = await pickerView(basket);
  delete view.attachments;
  return interaction.reply({ ...view, flags: MessageFlags.Ephemeral });
}

const expired = (interaction) =>
  interaction.reply({ content: "That request expired. Press the Request items button or use /request new to start again.", flags: MessageFlags.Ephemeral });

export function buildAmountsModal(basket) {
  return new ModalBuilder()
    .setCustomId("request:amountsform")
    .setTitle("Set amounts")
    .addComponents(
      ...basketItems(basket).slice(0, MAX_ITEMS).map((item, i) =>
        new ActionRowBuilder().addComponents(
          new TextInputBuilder()
            .setCustomId(`a${i}`)
            .setLabel(`${item.name}`.slice(0, 45))
            .setStyle(TextInputStyle.Short)
            .setValue(String(item.amount))
            .setMinLength(1)
            .setMaxLength(3)
            .setRequired(true)
        )
      )
    );
}

export function buildNoteModal(basket) {
  const input = new TextInputBuilder().setCustomId("note").setLabel("Note (optional)").setPlaceholder("e.g. for derby stacking, farm tag #ABC").setStyle(TextInputStyle.Short).setMaxLength(100).setRequired(false);
  if (basket.note) input.setValue(basket.note);
  return new ModalBuilder().setCustomId("request:noteform").setTitle("Add a note").addComponents(new ActionRowBuilder().addComponents(input));
}

const sumAmounts = (text) => Math.max(1, Math.min(99999, (String(text).match(/\d+/g) ?? []).reduce((a, n) => a + Number(n), 0)));

// items: [{ name, amount }]
export function buildCard(userId, note, items) {
  const needs = items.map((i) => `• ${i.name} x${i.amount}`).join("\n");
  const embed = new EmbedBuilder()
    .setTitle("🧺 Supplies wanted")
    .setDescription([`**From:** <@${userId}>`, `**Needs:**\n${needs}`, note && `**Note:** ${note}`].filter(Boolean).join("\n"))
    .setColor(PANEL_COLOR);
  const row = new ActionRowBuilder().addComponents(
    button(`request:help:${userId}`, "I can help", "🙋"),
    button(`request:done:${userId}`, "Mark done", "✅")
  );
  return { embeds: [embed], components: [row], allowedMentions: NO_PINGS, total: items.reduce((a, i) => a + i.amount, 0) };
}

export async function postCard(client, userId, note, items) {
  const { total, ...card } = buildCard(userId, note, items);
  const strip = await renderStrip(items);
  if (strip) {
    card.files = [new AttachmentBuilder(strip, { name: "items.png" })];
    card.embeds[0].setImage("attachment://items.png");
  }
  const channel = await client.channels.fetch(CHANNEL_ID);
  const { message } = await sendAsTom(channel, card);
  recordRequest(message.id, userId, total);
  await movePanel(client).catch((error) => console.error("Failed to move the request panel:", error.message));
  return message;
}

const savedState = () => (fs.existsSync(filePath) ? JSON.parse(fs.readFileSync(filePath, "utf8")) : {});
const savedPanel = () => savedState().panelId ?? null;

// Keeps the button at the bottom of the channel: post a new panel, then remove the old one.
let queue = Promise.resolve();
export function movePanel(client, onlyIfMissing = false, target = null) {
  queue = queue.catch(() => {}).then(async () => {
    const channel = target ?? (await client.channels.fetch(CHANNEL_ID));
    const oldId = savedPanel();
    const oldChannel = await client.channels.fetch(savedState().channelId ?? CHANNEL_ID).catch(() => channel);
    const old = oldId ? await oldChannel.messages.fetch(oldId).catch(() => null) : null;
    if (onlyIfMissing && old) return;
    const { hook, message: panel } = await sendAsTom(channel, buildPanel());
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify({ panelId: panel.id, channelId: channel.id }));
    if (old) await deleteAny(oldChannel, old).catch(() => null);
  });
  return queue;
}

export async function execute(interaction) {
  const sub = interaction.options.getSubcommand();
  if (sub === "panel") {
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageMessages)) {
      return interaction.reply({ content: "Only staff can post the request panel.", flags: MessageFlags.Ephemeral });
    }
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    await movePanel(interaction.client, false, interaction.channel);
    return interaction.editReply({ content: "Posted the request panel as Tom and removed the old one." });
  }
  if (sub === "leaderboard") {
    const rows = leaderboard(weekKey());
    const embed = new EmbedBuilder()
      .setTitle("Top helpers this week")
      .setDescription(rows.length ? leaderboardLines(rows).join("\n") : "No helpers yet this week. Be the first!")
      .setFooter({ text: "Points = number of donations. Weeks run Monday to Sunday, Sydney time. The top helper wins a BEM set (89 barn expansion materials)." })
      .setColor(PANEL_COLOR);
    if (interaction.channelId === CHANNEL_ID) {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      await sendAsTom(interaction.channel, { embeds: [embed] });
      return interaction.editReply({ content: "Posted the leaderboard." });
    }
    return interaction.reply({ embeds: [embed], allowedMentions: NO_PINGS });
  }
  return openPicker(interaction);
}

export async function handleModalSubmit(interaction) {
  const [, kind] = interaction.customId.split(":");
  const basket = getBasket(interaction.user.id);
  if (kind === "amountsform" || kind === "noteform") {
    if (!basket) return expired(interaction);
    if (kind === "noteform") {
      basket.note = interaction.fields.getTextInputValue("note").trim();
    } else {
      const names = [...basket.items.keys()].slice(0, MAX_ITEMS);
      const parsed = names.map((_, i) => parseAmount(interaction.fields.getTextInputValue(`a${i}`)));
      if (parsed.includes(null)) {
        return interaction.reply({ content: `Amounts must be whole numbers from 1 to ${MAX_AMOUNT}. Press Set amounts to try again.`, flags: MessageFlags.Ephemeral });
      }
      names.forEach((name, i) => basket.items.set(name, parsed[i]));
    }
    return interaction.update(await pickerView(basket));
  }
  // Old free-text form that was still open: send them to the new picker.
  return openPicker(interaction);
}

// The helper line of a card: "**Offers:**" now, "**Helping:**" on older cards.
export const isHelperLine = (line) => line.startsWith("**Offers:**") || line.startsWith("**Helping:**");

// After an edit Discord would show the card's picture as a separate attachment unless the embed points at it again.
export function keepImage(embed, message) {
  const file = message?.attachments?.first?.();
  if (file) embed.setImage(`attachment://${file.name}`);
  return embed;
}

export const helpersOf = (description) => {
  const line = description.split("\n").find(isHelperLine) ?? "";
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
  if (action === "ask") return openPicker(interaction);
  const flags = MessageFlags.Ephemeral;
  if (["more", "amounts", "note", "clear", "post"].includes(action)) return handlePickerButton(interaction, action);
  const embed = keepImage(EmbedBuilder.from(interaction.message.embeds[0]), interaction.message);
  const lines = embed.data.description.split("\n");
  const helperLine = lines.findIndex(isHelperLine);

  if (action === "help") {
    if (interaction.user.id === requesterId) return interaction.reply({ content: "That's your own request 😄", flags });
    const mention = `<@${interaction.user.id}>`;
    if (helperLine >= 0 && lines[helperLine].includes(mention)) return interaction.reply({ content: "You're already on it.", flags });
    if (helperLine >= 0) lines[helperLine] += `, ${mention}`;
    else lines.push(`**Offers:** ${mention}`);
    await interaction.update({ embeds: [embed.setDescription(lines.join("\n").slice(0, 4096))], allowedMentions: NO_PINGS });
    await sendAsTom(interaction.channel, {
      content: `<@${requesterId}> ${mention} can help you out 🙋 ${interaction.message.url}`,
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
      .setCustomId(`request:pick:${requesterId}:${interaction.message.id}`)
      .setPlaceholder("Who helped?")
      .setMinValues(1)
      .setMaxValues(10);
    if (hint.length) select.setDefaultUsers(hint.slice(0, 10));
    const close = button(`request:close:${requesterId}:${interaction.message.id}`, "Nobody helped, just close", "✅");
    return interaction.reply({
      content: "Who helped you? Pick everyone who delivered. Each of them gets one donation for this week's leaderboard.",
      components: [new ActionRowBuilder().addComponents(select), new ActionRowBuilder().addComponents(close)],
      flags,
    });
  }

  if (action === "close") {
    const [, , , messageId] = interaction.customId.split(":");
    await finish(interaction, messageId, requesterId, []);
  }
}

async function handlePickerButton(interaction, action) {
  const basket = getBasket(interaction.user.id);
  if (!basket) return expired(interaction);
  if (action === "amounts") return basket.items.size ? interaction.showModal(buildAmountsModal(basket)) : interaction.deferUpdate();
  if (action === "note") return interaction.showModal(buildNoteModal(basket));
  if (action === "more") basket.mode = "cat";
  if (action === "clear") {
    basket.items.clear();
    basket.note = "";
    basket.mode = "cat";
  }
  if (action === "post") {
    if (!basket.items.size) return interaction.deferUpdate();
    await interaction.deferUpdate();
    const message = await postCard(interaction.client, interaction.user.id, basket.note, basketItems(basket));
    baskets.delete(interaction.user.id);
    return interaction.editReply({
      content: `Posted in <#${CHANNEL_ID}> 🧺 ${message.url}`,
      embeds: [],
      components: [],
      files: [],
      attachments: [],
      allowedMentions: NO_PINGS,
    });
  }
  return interaction.update(await pickerView(basket));
}

export async function handleSelect(interaction) {
  const [, action, requesterId, messageId] = interaction.customId.split(":");
  if (action === "cat" || action === "items") {
    const basket = getBasket(interaction.user.id);
    if (!basket) return expired(interaction);
    if (action === "cat") {
      const category = CATEGORIES.find((c) => c.id === Number(interaction.values[0]));
      if (!category) return interaction.deferUpdate();
      basket.catId = category.id;
      basket.mode = "items";
    } else {
      const category = CATEGORIES.find((c) => c.id === basket.catId);
      if (!category || !setCategoryPicks(basket, category.items, interaction.values)) {
        return interaction.reply({ content: `You can ask for up to ${MAX_ITEMS} different items per request.`, flags: MessageFlags.Ephemeral });
      }
    }
    return interaction.update(await pickerView(basket));
  }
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
  const embed = keepImage(EmbedBuilder.from(message.embeds[0]), message).setTitle("✅ Completed").setColor(DONE_COLOR);
  if (helpers.length) {
    embed.setDescription(`${embed.data.description}\n**Thanks to:** ${helpers.map((id) => `<@${id}>`).join(", ")}`.slice(0, 4096));
  }
  await editAny(interaction.channel, message, { embeds: [embed], components: [], allowedMentions: NO_PINGS });
  await interaction.update({ content: helpers.length ? "Done, thank you! Your helpers were credited." : "Closed.", components: [] });
}
