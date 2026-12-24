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
  escapeMarkdown,
  ModalBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder,
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
  UserSelectMenuBuilder,
} from "discord.js";
import { TOM_BROWN } from "../config/requestText.js";
import { PANEL_COLOR } from "../config/theme.js";
import { getFarms, getTags, parseTags, saveFarm, saveTags } from "../utils/farmTags.js";
import { ITEMS, findAlias, findClosest, findItem, findMatches, renderStrip } from "../utils/itemCatalog.js";
import { clearItemEmojis, itemEmoji, loadItemEmojis } from "../utils/itemEmojis.js";
import { CATEGORIES, MENUS, categoryOfItem, machineKey } from "../utils/requestCategories.js";
import { parseList } from "../utils/requestList.js";
import { creditRequest, getRequest, leaderboard, recordRequest, weekKey } from "../utils/supplyDonations.js";
import { deleteAny, editAny, sendAsTom } from "../utils/tomWebhook.js";
import { leaderboardLines } from "../utils/supplyScheduler.js";
import { demoForumId, handleDemoButton, handleDemoSelect, postDemoRequest } from "../utils/requestDemo.js"; // private demo

const CHANNEL_ID = "1544577571511996416"; // request-help
const filePath = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data", "supplies.json");
const DONE_COLOR = 0x57f287;

const NO_PINGS = { parse: [] };

export const data = new SlashCommandBuilder().setName("request").setDescription("Ask your neighbours for items");
data.addSubcommand((sub) => sub.setName("new").setDescription("Pick the items you need and post a request"));
data.addSubcommand((sub) => sub.setName("panel").setDescription("Staff: post the request panel as Tom here and remove the old one"));
data.addSubcommand((sub) =>
  sub
    .setName("demo")
    .setDescription("Staff: private demo, requests as forum posts")
);
data.addSubcommand((sub) => sub.setName("leaderboard").setDescription("Top helpers of this week"));

const button = (customId, label, emoji, style = ButtonStyle.Secondary) =>
  new ButtonBuilder().setCustomId(customId).setLabel(label).setEmoji(emoji).setStyle(style);

export function buildPanel() {
  const embed = new EmbedBuilder()
    .setTitle("Need A Helping Paw? 🧺")
    .setDescription("Tap below, pick the items and amounts you need, and your neighbours will hop in to help 🤎")
    .setColor(TOM_BROWN);
  return { embeds: [embed], components: [new ActionRowBuilder().addComponents(button("request:ask", "Request items", "🧺"))] };
}

// --- Picker: one ephemeral message per user, basket kept in memory for a while ---------------------------
export const MAX_ITEMS = 5;
export const MAX_AMOUNT = 999;
const MAX_OPTIONS = 25;
const TTL_MS = 24 * 60 * 60 * 1000;
const baskets = new Map(); // userId -> { items: Map(name -> amount), history, note, catId, mode (cat|items|search|browse|remove|edit|qty|unclear), from, query, pending, letter, editing, list, notice, expires }

// Open requests are kept in data/requestBaskets.json, so a restart of the bot does not lose them.
// Only the bot itself switches this on (keepBaskets), so tests and scripts never touch the file.
const basketsPath = path.join(path.dirname(filePath), "requestBaskets.json");
let keeping = false;
let saveTimer = null;
export const packBaskets = (map) => [...map.values()].map((b) => ({ ...b, items: [...b.items], list: b.list && { ...b.list, names: [...b.list.names] } }));
export const unpackBaskets = (list, now = Date.now()) => list.filter((b) => b.expires > now).map((b) => ({ ...b, items: new Map(b.items), list: b.list && { ...b.list, names: new Set(b.list.names) } }));
function saveBaskets() {
  saveTimer = null;
  try {
    fs.mkdirSync(path.dirname(basketsPath), { recursive: true });
    fs.writeFileSync(`${basketsPath}.tmp`, JSON.stringify(packBaskets(baskets)));
    fs.renameSync(`${basketsPath}.tmp`, basketsPath);
  } catch (error) {
    console.error("Could not save the open requests:", error.message);
  }
}
// A moment later, when the click that asked for the basket has changed it.
const saveSoon = () => { if (keeping) saveTimer ??= setTimeout(saveBaskets, 1000); };
const dropBasket = (userId) => { baskets.delete(userId); saveSoon(); };
export function keepBaskets() {
  try {
    if (fs.existsSync(basketsPath)) for (const b of unpackBaskets(JSON.parse(fs.readFileSync(basketsPath, "utf8")))) baskets.set(b.userId, b);
  } catch (error) {
    console.error("Could not read the open requests:", error.message);
  }
  keeping = true;
}

export function getBasket(userId, create = false) {
  saveSoon();
  const now = Date.now();
  for (const [id, b] of baskets) if (b.expires < now) baskets.delete(id);
  let basket = baskets.get(userId);
  if (!basket && create) {
    basket = { userId, items: new Map(), history: [], note: "", farmTag: null, catId: null, mode: "cat", from: "items", query: "", pending: null, letter: null, editing: null, list: null, notice: null, expires: 0 };
    baskets.set(userId, basket);
  }
  if (basket) basket.expires = now + TTL_MS;
  return basket ?? null;
}

// Adds an amount of one item (merging with an existing line, capped at MAX_AMOUNT); false if it would be a 6th different item.
export function addToBasket(basket, name, amount) {
  const prev = basket.items.get(name);
  if (prev === undefined && basket.items.size >= MAX_ITEMS) return false;
  basket.items.set(name, Math.min(MAX_AMOUNT, (prev ?? 0) + amount));
  basket.history.push({ name, prev });
  return true;
}

// Sets the amount of a line that is already in the basket; false if the line does not exist.
export function setAmount(basket, name, amount) {
  if (!basket.items.has(name)) return false;
  basket.items.set(name, Math.min(MAX_AMOUNT, amount));
  return true;
}

// --- "Type my list" ---
// basket.list: { unclear: [{ text, amount, candidates, alias? }], total, names: Set }, while entries still have to be cleared up.
// basket.notice: { unknown, full, adjusted } (lists of names) for the main screen until the next action.
let listStep = 0; // part of the button ids, so a second click on an old screen changes nothing

// A typed item sets the amount; the same item twice in one list is added up.
function takeTyped(basket, name, amount) {
  if (!basket.items.has(name) && basket.items.size >= MAX_ITEMS) return basket.notice.full.push(name);
  basket.items.set(name, Math.min(MAX_AMOUNT, amount + (basket.list.names.has(name) ? basket.items.get(name) : 0)));
  basket.list.names.add(name);
}

// Shows the next unclear entry, or the main screen when there is none left.
function nextUnclear(basket) {
  basket.list.step = ++listStep;
  // A full basket has no room for anything new: only ask when an item that is already in it could be meant.
  while (basket.list.unclear.length && basket.items.size >= MAX_ITEMS && !basket.list.unclear[0].candidates.some((n) => basket.items.has(n))) {
    basket.notice.full.push(basket.list.unclear.shift().text);
  }
  basket.mode = basket.list.unclear.length ? "unclear" : "cat";
  if (basket.mode === "cat") basket.list = null;
}

export function applyList(basket, text) {
  const { items, unclear, unknown, adjusted } = parseList(text);
  basket.pending = null;
  basket.editing = null;
  basket.notice = { unknown, full: [], adjusted, empty: !items.length && !unclear.length && !unknown.length };
  basket.list = { unclear: [...unclear], total: unclear.length, names: new Set() };
  for (const { name, amount } of items) takeTyped(basket, name, amount);
  nextUnclear(basket);
}

// Answers the current "Did you mean" screen; name = null skips the entry.
export function answerUnclear(basket, step, name) {
  const entry = basket.list?.unclear[0];
  if (basket.mode !== "unclear" || !entry || basket.list.step !== Number(step) || (name && !entry.candidates.includes(name))) return;
  basket.list.unclear.shift();
  if (name) takeTyped(basket, name, entry.amount);
  nextUnclear(basket);
}

// Every other action ends the notice; it stays while unclear entries are still being answered.
function dropNotice(basket) {
  if (basket && basket.mode !== "unclear") basket.notice = null;
}

export function noticeText(notice) {
  if (!notice) return "";
  const names = (list) => {
    const all = [...new Set(list)];
    return all.slice(0, 10).join(", ") + (all.length > 10 ? ` and ${all.length - 10} more` : "");
  };
  return [
    notice.empty && "I couldn't read any items there. Try something like: 5 bacon, 3 blueberry muffin",
    notice.unknown.length && `I couldn't find: ${names(notice.unknown)}`,
    notice.full.length && `No room left (up to ${MAX_ITEMS} different items): ${names(notice.full)}`,
    notice.adjusted.length && `Amounts go from 1 to ${MAX_AMOUNT}, so I changed: ${names(notice.adjusted)}`,
  ]
    .filter(Boolean)
    .map((line) => `\n\n🐰 ${line}`)
    .join("");
}

// Removes one line from the basket.
export function removeLine(basket, name) {
  return basket.items.delete(name);
}

// The whole catalogue by first letter: [{ letter, items, menus: [[names]] }]. At most 25 letters (Discord's limit for a menu),
// so the last ones share an entry if needed; a letter with many items is spread over up to 3 menus.
export function buildBrowse(names = ITEMS.map((i) => i.name)) {
  const byName = (a, b) => a.localeCompare(b, "en", { sensitivity: "base" });
  const byLetter = new Map();
  for (const name of [...names].sort(byName)) {
    const letter = name.normalize("NFD").charAt(0).toUpperCase();
    byLetter.set(letter, [...(byLetter.get(letter) ?? []), name]);
  }
  const entries = [...byLetter].map(([letter, items]) => ({ letter, items }));
  while (entries.length > MAX_OPTIONS) {
    const last = entries.pop();
    const target = entries.at(-1);
    entries[entries.length - 1] = { letter: `${target.letter[0]}-${last.letter.at(-1)}`, items: [...target.items, ...last.items] };
  }
  return entries.map(({ letter, items }) => {
    const size = Math.ceil(items.length / Math.ceil(items.length / MAX_OPTIONS));
    return { letter, items, menus: Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size)) };
  });
}
export const BROWSE = buildBrowse();

export function parseAmount(text) {
  const t = String(text ?? "").trim();
  if (!/^\d{1,4}$/.test(t)) return null;
  const n = Number(t);
  return n >= 1 && n <= MAX_AMOUNT ? n : null;
}

export const basketItems = (basket) => [...basket.items].map(([name, amount]) => ({ name, amount }));

// A menu option for an item, with its picture if the emoji exists already.
function itemOption(name, { label = name, description, icon = name } = {}) {
  const emoji = [icon].flat().map(itemEmoji).find(Boolean); // the first one that has a picture
  return { label: label.slice(0, 100), value: name, ...(description ? { description: description.slice(0, 100) } : {}), ...(emoji ? { emoji } : {}) };
}
const inRequest = (basket, name) => (basket.items.has(name) ? `In your request: ${basket.items.get(name)}x` : undefined);
const categoryLabel = (name) => categoryOfItem(name)?.label.replace(/ \(\d+\/\d+\)$/, "");
const aliasText = (name) => `Looking for the purple crop? Many people mix it up with lavender, but it is **${name}**. Choose it below.`;

// The farm the items go to: the one picked for this request, otherwise the main farm (null = no tag saved).
export function farmOf(basket) {
  const farms = basket.userId ? getFarms(basket.userId) : [];
  return farms.find((f) => f.tag === basket.farmTag) ?? farms[0] ?? null;
}
const farmLabel = (farm) => (farm.name ? `${farm.name}${farm.main ? " (main farm)" : ""}` : farm.main ? "Main farm" : "Alt farm").slice(0, 100);
const farmText = (farm) => `${farm.name ? `${escapeMarkdown(farm.name)} ` : ""}\`${farm.tag}\``;

export function buildPicker(basket) {
  const items = basketItems(basket);
  const full = items.length >= MAX_ITEMS;
  const basketText = items.length
    ? items.map((i) => `**${i.amount}x** ${i.name}`).join("\n") + `\n\n${items.length} item type${items.length === 1 ? "" : "s"}`
    : "Nothing picked yet.";
  const embed = new EmbedBuilder().setTitle("🧺 Your request").setColor(PANEL_COLOR);
  const rows = [];
  const category = CATEGORIES.find((c) => c.id === basket.catId);
  const farm = farmOf(basket);
  const note = `${farm && !farm.main ? `\n\n**Send to:** ${farmText(farm)}` : ""}${basket.note ? `\n\n**Note:** ${basket.note}` : ""}`;
  const needTag = Boolean(basket.userId) && !getTags(basket.userId).length;
  const files = [];
  if (basket.mode === "qty" && basket.pending) {
    const item = findItem(basket.pending);
    embed.setDescription(`**${basket.pending}**\nHow many do you need?\n\n${basketText}${note}`);
    if (item?.file && fs.existsSync(item.file)) {
      files.push(new AttachmentBuilder(item.file, { name: "item.png" }));
      embed.setThumbnail("attachment://item.png");
    }
    embed.setFooter({ text: "Tap a number to add it to your request." });
    rows.push(
      new ActionRowBuilder().addComponents(
        ...[1, 2, 3, 4, 5].map((n) => button(`request:q:${n}`, String(n), "🧺"))
      ),
      new ActionRowBuilder().addComponents(
        ...[6, 7, 8, 9, 10].map((n) => button(`request:q:${n}`, String(n), "🧺"))
      ),
      new ActionRowBuilder().addComponents(
        ...[15, 20, 30, 50].map((n) => button(`request:q:${n}`, String(n), "🧺")),
        button("request:qother", "Other...", "✏️")
      ),
      new ActionRowBuilder().addComponents(button("request:back", "Back", "⬅️"))
    );
  } else if (basket.mode === "unclear" && basket.list?.unclear.length) {
    const { unclear, total, step } = basket.list;
    const { text, amount, candidates, alias } = unclear[0];
    embed.setTitle("🤔 Did you mean...?");
    embed.setDescription(`You typed: **${amount}x ${text}**\n${alias ? aliasText(alias) : "Choose the right item below, or skip it."}\n\n${basketText}${note}`);
    if (total > 1) embed.setFooter({ text: `Question ${total - unclear.length + 1} of ${total}` });
    rows.push(
      new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId(`request:listpick:${step}`)
          .setPlaceholder("Choose an item")
          .addOptions(candidates.slice(0, MAX_OPTIONS).map((name) => itemOption(name, { description: inRequest(basket, name) ?? categoryLabel(name) })))
      ),
      new ActionRowBuilder().addComponents(button(`request:listskip:${step}`, "Skip", "⏭️"))
    );
  } else if (basket.mode === "search") {
    let all = findMatches(basket.query);
    const alias = findAlias(basket.query);
    if (alias && !all.some((i) => i.name === alias.name)) all = [alias, ...all];
    const guess = !all.length;
    if (guess) all = findClosest(basket.query, MAX_OPTIONS);
    const shown = all.slice(0, MAX_OPTIONS).map((i) => i.name).sort((a, b) => a.localeCompare(b, "en", { sensitivity: "base" }));
    embed.setTitle(`🔎 Search results for '${basket.query}'`.slice(0, 256));
    if (!shown.length) {
      embed.setDescription(`${basketText}${note}\n\nNo items found. Try fewer letters, or use All items A-Z.`);
      rows.push(new ActionRowBuilder().addComponents(button("request:search", "Search again", "🔎"), button("request:back", "Back", "⬅️")));
    } else {
      const intro = alias ? aliasText(alias.name) : guess ? "No exact match, did you mean:" : all.length > MAX_OPTIONS ? `Showing the first ${MAX_OPTIONS}, type more letters to narrow it down.` : `${all.length} item${all.length === 1 ? "" : "s"} found. Choose one.`;
      embed.setDescription(`${basketText}${note}\n\n${intro}`);
      rows.push(
        new ActionRowBuilder().addComponents(
          new StringSelectMenuBuilder()
            .setCustomId("request:found")
            .setPlaceholder("Choose an item")
            .addOptions(shown.map((name) => itemOption(name, { description: categoryLabel(name) })))
        ),
        new ActionRowBuilder().addComponents(button("request:search", "Search again", "🔎"), button("request:back", "Back", "⬅️"))
      );
    }
  } else if (basket.mode === "browse") {
    const current = BROWSE.find((e) => e.letter === basket.letter);
    embed.setTitle("🔤 All items A-Z");
    embed.setDescription(`${basketText}${note}\n\n${current ? "Now choose the item, or pick another letter." : "What letter does your item start with?"}`);
    const examples = (list) => `${list.slice(0, 3).join(", ")}${list.length > 3 ? "..." : ""}`.slice(0, 100);
    rows.push(
      new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId("request:letter")
          .setPlaceholder("Pick a letter")
          .addOptions(BROWSE.map((e) => ({ ...itemOption(e.letter, { description: examples(e.items), icon: e.items[0] }), default: e === current })))
      )
    );
    current?.menus.forEach((names, k) => {
      rows.push(
        new ActionRowBuilder().addComponents(
          new StringSelectMenuBuilder()
            .setCustomId(`request:all:${k}`)
            .setPlaceholder((names.length > 1 ? `${names[0]} to ${names.at(-1)}` : names[0]).slice(0, 150))
            .addOptions(names.map((name) => itemOption(name, { description: inRequest(basket, name) })))
        )
      );
    });
    rows.push(new ActionRowBuilder().addComponents(button("request:back", "Back", "⬅️")));
  } else if (basket.mode === "farm") {
    const farms = getFarms(basket.userId).slice(0, MAX_OPTIONS);
    embed.setTitle("🏡 Which farm is accepting the items?");
    embed.setDescription("Pick the farm the items should go to. Only this farm is shown on your request, so helpers can't mix them up.");
    rows.push(
      new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId("request:farmpick")
          .setPlaceholder("Choose a farm")
          .addOptions(farms.map((f) => ({ label: farmLabel(f), value: f.tag, description: f.tag, emoji: "🏡", default: f.tag === farm?.tag })))
      ),
      new ActionRowBuilder().addComponents(button("request:farmadd", "Add an alt farm", "➕"), button("request:back", "Back", "⬅️"))
    );
  } else if (basket.mode === "remove") {
    embed.setTitle("🗑️ Remove item");
    embed.setDescription(`${basketText}${note}\n\nChoose the line you want to change or remove.`);
    rows.push(
      new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId("request:rmpick")
          .setPlaceholder("Choose a line")
          .addOptions(items.map((i) => itemOption(i.name, { label: `${i.amount}x ${i.name}` })))
      ),
      new ActionRowBuilder().addComponents(button("request:back", "Back", "⬅️"))
    );
  } else if (basket.mode === "edit" && basket.editing && basket.items.has(basket.editing)) {
    embed.setTitle("✏️ Change or remove");
    embed.setDescription(`**${basket.items.get(basket.editing)}x** ${basket.editing}\n\nChange the amount or take it out of your request.\n\n${basketText}${note}`);
    rows.push(
      new ActionRowBuilder().addComponents(
        button("request:rmchange", "Change quantity", "✏️"),
        button("request:rmdel", "Remove", "🗑️", ButtonStyle.Danger),
        button("request:back", "Back", "⬅️")
      )
    );
  } else if (basket.mode === "items" && category) {
    embed.setDescription(`${basketText}${note}\n\nChoose one item from **${category.label}**.`);
    embed.setFooter({ text: full ? `You have ${MAX_ITEMS} different items. You can still add more of those, or post the request.` : `Up to ${MAX_ITEMS} different items per request.` });
    rows.push(
      new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId("request:items")
          .setPlaceholder(`${category.label}: choose an item`.slice(0, 150))
          .addOptions(category.items.map((name) => itemOption(name, { description: inRequest(basket, name) })))
      ),
      new ActionRowBuilder().addComponents(button("request:back", "Back", "⬅️"))
    );
  } else {
    const tagHint = needTag ? "\n\nNo farm tag saved yet. Press 'Add my tag' so helpers know where to send items." : "";
    embed.setDescription(`${basketText}${note}${tagHint}${items.length ? "" : "\nChoose the machine that makes your item, or press **Type my list** to type everything at once."}${noticeText(basket.notice)}`);
    embed.setFooter({
      text: full ? `You have ${MAX_ITEMS} different items (the maximum). You can still add more of those, or post the request.` : `Up to ${MAX_ITEMS} different items per request.`,
    });
    // Discord allows 25 options per menu: one menu for the farm, the others for the machines.
    for (const menu of MENUS) {
      rows.push(
        new ActionRowBuilder().addComponents(
          new StringSelectMenuBuilder()
            .setCustomId(`request:cat:${menu.index}`)
            .setPlaceholder(menu.label)
            // The heading is a selected option, because only an option can show a picture on the closed menu.
            .addOptions({ ...itemOption("head", { label: menu.label, description: "Choose below", icon: menu.icon }), default: true })
            .addOptions(menu.categories.map((c) => itemOption(String(c.id), { label: c.label, description: `${c.items.slice(0, 3).join(", ")}${c.items.length > 3 ? "..." : ""}`.slice(0, 100), icon: [machineKey(c.label), c.icon] })))
        )
      );
    }
    // Only the ways to find an item at first; the buttons for the request itself come once something is picked.
    rows.push(
      new ActionRowBuilder().addComponents(
        button("request:list", "Type my list", "✏️"),
        button("request:search", "Search by name", "🔎"),
        button("request:browse", "All items A-Z", "🔤")
      )
    );
    const own = [
      ...(items.length ? [button("request:post", "Post request", "✅", ButtonStyle.Success)] : []),
      ...(items.length || basket.note ? [button("request:note", "Note", "📝")] : []),
      ...(items.length ? [button("request:rmitem", "Change or remove", "➖")] : []),
      ...(items.length || basket.note ? [button("request:clear", "Clear", "🗑️")] : []),
      ...(needTag ? [button("request:addtag", "Add my tag", "🏷️")] : items.length ? [button("request:farm", "Accepting on alt", "🏡")] : []),
    ];
    if (own.length) rows.push(new ActionRowBuilder().addComponents(...own));
  }
  return { embeds: [embed], components: rows, files, allowedMentions: NO_PINGS };
}

async function pickerView(basket) {
  const view = buildPicker(basket);
  if (["cat", "items", "search", "browse", "remove", "edit", "unclear"].includes(basket.mode)) {
    const strip = basket.items.size ? await renderStrip(basketItems(basket)) : null;
    if (strip) {
      view.files = [new AttachmentBuilder(strip, { name: "basket.png" })];
      view.embeds[0].setImage("attachment://basket.png");
    }
  }
  view.attachments = [];
  return view;
}

export async function openPicker(interaction, demo = false) {
  const basket = getBasket(interaction.user.id, true);
  basket.demo = demo; // true: "Post request" goes to the private demo forum
  basket.mode = "cat";
  basket.list = null;
  basket.notice = null;
  return show(interaction, basket, (view) => {
    delete view.attachments;
    return interaction.reply({ ...view, flags: MessageFlags.Ephemeral });
  });
}

// Sends the current screen. If Discord refuses it (an emoji may have been deleted), it is sent again without pictures.
export async function show(interaction, basket, send = (view) => interaction.update(view)) {
  try {
    return await send(await pickerView(basket));
  } catch (error) {
    if (error.code !== 50035) throw error; // "Invalid Form Body"
    console.error("Picker refused, trying again without pictures:", error.message);
    clearItemEmojis();
    loadItemEmojis(interaction.client).catch((e) => console.error("Item emojis could not be read:", e.message));
    // The map may be filled again at any time, so the pictures are taken out of this view itself.
    const view = await pickerView(basket);
    for (const row of view.components) for (const menu of row.components) for (const option of menu.options ?? []) delete option.data.emoji;
    return send(view);
  }
}

const expired = (interaction) =>
  interaction.reply({ content: "This one is too old or was already posted. Press **Request items** to start a new one 🧺", flags: MessageFlags.Ephemeral });

export function buildQtyModal() {
  const input = new TextInputBuilder().setCustomId("n").setLabel("How many?").setPlaceholder(`1 to ${MAX_AMOUNT}`).setStyle(TextInputStyle.Short).setMinLength(1).setMaxLength(3).setRequired(true);
  return new ModalBuilder().setCustomId("request:qtyform").setTitle("How many?").addComponents(new ActionRowBuilder().addComponents(input));
}

export function buildEditQtyModal(basket) {
  const input = new TextInputBuilder().setCustomId("n").setLabel("How many?").setPlaceholder(`1 to ${MAX_AMOUNT}`).setStyle(TextInputStyle.Short).setMinLength(1).setMaxLength(3).setRequired(true);
  const current = basket.editing && basket.items.get(basket.editing);
  if (current) input.setValue(String(current));
  return new ModalBuilder().setCustomId("request:editqtyform").setTitle("How many?").addComponents(new ActionRowBuilder().addComponents(input));
}

export function buildSearchModal() {
  const input = new TextInputBuilder().setCustomId("q").setLabel("Item name").setPlaceholder("bacon, cake, wheat...").setStyle(TextInputStyle.Short).setMinLength(1).setMaxLength(40).setRequired(true);
  return new ModalBuilder().setCustomId("request:searchform").setTitle("Search by name").addComponents(new ActionRowBuilder().addComponents(input));
}

export function buildListModal() {
  const input = new TextInputBuilder().setCustomId("list").setLabel("What do you need?").setPlaceholder("5 bacon, 3 blueberry muffin, 10 goat milk").setStyle(TextInputStyle.Paragraph).setMinLength(1).setMaxLength(500).setRequired(true);
  return new ModalBuilder().setCustomId("request:listform").setTitle("Type my list").addComponents(new ActionRowBuilder().addComponents(input));
}

export function buildNoteModal(basket) {
  const input = new TextInputBuilder().setCustomId("note").setLabel("Note (optional)").setPlaceholder("Anything helpers should know?").setStyle(TextInputStyle.Short).setMaxLength(100).setRequired(false);
  if (basket.note) input.setValue(basket.note);
  return new ModalBuilder().setCustomId("request:noteform").setTitle("Add a note").addComponents(new ActionRowBuilder().addComponents(input));
}

export function buildFarmModal() {
  const name = new TextInputBuilder().setCustomId("name").setLabel("Name of your alt farm").setPlaceholder("e.g. Bunny5").setStyle(TextInputStyle.Short).setMaxLength(30).setRequired(true);
  const tag = new TextInputBuilder().setCustomId("tag").setLabel("Farm tag").setPlaceholder("e.g. #ABC123XY").setStyle(TextInputStyle.Short).setMaxLength(20).setRequired(true);
  return new ModalBuilder().setCustomId("request:farmform").setTitle("🏡 Accepting on an alt farm").addComponents(new ActionRowBuilder().addComponents(name), new ActionRowBuilder().addComponents(tag));
}
export function buildTagModal() {
  const input = new TextInputBuilder().setCustomId("tag").setLabel("Farm tag (several farms: use spaces)").setPlaceholder("e.g. #ABC123XY").setStyle(TextInputStyle.Short).setMaxLength(150).setRequired(true);
  return new ModalBuilder().setCustomId("request:tagform").setTitle("🏷️ Your farm tag").addComponents(new ActionRowBuilder().addComponents(input));
}

const sumAmounts = (text) => Math.max(1, Math.min(99999, (String(text).match(/\d+/g) ?? []).reduce((a, n) => a + Number(n), 0)));

// items: [{ name, amount }]
// farm: { tag, name, main } or null. Only the farm the items go to is shown.
export function buildCard(userId, note, items, farm = null) {
  const where = farm && (farm.main ? `**Farm tag:** \`${farm.tag}\`` : `**Send to:** ${farmText(farm)} (alt farm)`);
  const needs = items.map((i) => `• ${i.name} x${i.amount}`).join("\n");
  const embed = new EmbedBuilder()
    .setTitle("🧺 Supplies wanted")
    .setDescription([`**From:** <@${userId}>`, where, `**Needs:**\n${needs}`, note && `**Note:** ${note}`].filter(Boolean).join("\n"))
    .setColor(TOM_BROWN);
  const row = new ActionRowBuilder().addComponents(
    button(`request:help:${userId}`, "I can help", "🙋"),
    button(`request:done:${userId}`, "Completed", "✅")
  );
  return { embeds: [embed], components: [row], allowedMentions: NO_PINGS, total: items.reduce((a, i) => a + i.amount, 0) };
}

export async function postCard(client, userId, note, items, farm = getFarms(userId)[0] ?? null) {
  const { total, ...card } = buildCard(userId, note, items, farm);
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
    const { hook, message: panel } = await sendAsTom(channel, { ...buildPanel(), flags: MessageFlags.SuppressNotifications });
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
  if (sub === "demo") {
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageMessages)) {
      return interaction.reply({ content: "Only staff can use the demo.", flags: MessageFlags.Ephemeral });
    }
    if (!demoForumId()) return interaction.reply({ content: "The demo forum is not set up yet.", flags: MessageFlags.Ephemeral });
    return openPicker(interaction, true);
  }
  if (sub === "leaderboard") {
    const rows = leaderboard(weekKey());
    const inRequestHelp = interaction.channelId === CHANNEL_ID;
    const embed = new EmbedBuilder()
      .setTitle("Top helpers this week")
      .setDescription(rows.length ? leaderboardLines(rows).join("\n") : "No helpers yet this week. Be the first!")
      .setFooter({ text: "1 point for every request you help with. Weeks run Monday to Sunday, Sydney time. The top helper wins a BEM set (89 barn expansion materials)." })
      .setColor(inRequestHelp ? TOM_BROWN : PANEL_COLOR);
    if (inRequestHelp) {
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
  dropNotice(basket);
  if (kind === "listform") {
    if (!basket) return expired(interaction);
    applyList(basket, interaction.fields.getTextInputValue("list"));
    return show(interaction, basket);
  }
  if (kind === "tagform") {
    const tags = parseTags(interaction.fields.getTextInputValue("tag"));
    if (!tags) {
      return interaction.reply({ content: "That doesn't look like a farm tag. It looks like #ABC123XY (several farms: separate them with a space).", flags: MessageFlags.Ephemeral });
    }
    saveTags(interaction.user.id, tags);
    if (!basket) return interaction.reply({ content: `Saved ${tags.join(", ")} 🏷️`, flags: MessageFlags.Ephemeral });
    return show(interaction, basket);
  }
  if (kind === "farmform") {
    const tags = parseTags(interaction.fields.getTextInputValue("tag"));
    if (tags?.length !== 1) return interaction.reply({ content: "That doesn't look like a farm tag. It looks like #ABC123XY. Press the button to try again.", flags: MessageFlags.Ephemeral });
    const name = interaction.fields.getTextInputValue("name").replace(/[`\s]+/g, " ").trim().slice(0, 30);
    saveFarm(interaction.user.id, tags[0], name);
    if (!basket) return expired(interaction);
    basket.farmTag = tags[0];
    basket.mode = "cat";
    return show(interaction, basket);
  }
  if (kind === "qtyform" || kind === "editqtyform" || kind === "noteform" || kind === "searchform") {
    if (!basket) return expired(interaction);
    if (kind === "searchform") {
      basket.query = interaction.fields.getTextInputValue("q").trim().replace(/\s+/g, " ").slice(0, 40);
      basket.mode = "search";
      basket.pending = null;
    } else if (kind === "editqtyform") {
      const amount = parseAmount(interaction.fields.getTextInputValue("n"));
      if (!amount) {
        return interaction.reply({ content: `Please enter a whole number from 1 to ${MAX_AMOUNT}. Press Change quantity to try again.`, flags: MessageFlags.Ephemeral });
      }
      if (basket.editing) setAmount(basket, basket.editing, amount);
      basket.editing = null;
      basket.mode = "cat";
    } else if (kind === "noteform") {
      basket.note = interaction.fields.getTextInputValue("note").trim();
    } else {
      const amount = parseAmount(interaction.fields.getTextInputValue("n"));
      if (!amount) {
        return interaction.reply({ content: `Please enter a whole number from 1 to ${MAX_AMOUNT}. Press Other... to try again.`, flags: MessageFlags.Ephemeral });
      }
      if (!basket.pending) return show(interaction, basket);
      if (!addToBasket(basket, basket.pending, amount)) {
        return interaction.reply({ content: `You can ask for up to ${MAX_ITEMS} different items per request.`, flags: MessageFlags.Ephemeral });
      }
      basket.pending = null;
      basket.mode = "cat";
    }
    return show(interaction, basket);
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
  if (action === "demoask") return openPicker(interaction, true);
  if (action.startsWith("demo")) return handleDemoButton(interaction);
  const flags = MessageFlags.Ephemeral;
  if (["note", "search", "clear", "post", "list", "listskip", "undo", "back", "q", "qother", "addtag", "farm", "farmadd", "browse", "bprev", "bnext", "rmitem", "rmchange", "rmdel"].includes(action)) return handlePickerButton(interaction, action);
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
    return interaction.reply({ content: "Only the person asking (or staff) can mark this as completed.", flags });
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
      content: "Who helped you? Pick everyone who delivered. Each of them gets 1 point for this week's leaderboard.",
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
  if (action === "listskip") {
    answerUnclear(basket, interaction.customId.split(":")[2], null);
    return show(interaction, basket);
  }
  dropNotice(basket);
  if (action === "list") return interaction.showModal(buildListModal());
  if (action === "note") return interaction.showModal(buildNoteModal(basket));
  if (action === "search") return interaction.showModal(buildSearchModal());
  if (action === "addtag") return interaction.showModal(buildTagModal());
  if (action === "farmadd") return interaction.showModal(buildFarmModal());
  if (action === "farm") {
    if (getFarms(interaction.user.id).length < 2) return interaction.showModal(buildFarmModal());
    basket.mode = "farm";
  }
  if (action === "qother") return basket.pending ? interaction.showModal(buildQtyModal()) : interaction.deferUpdate();
  if (action === "undo") {
    return interaction.reply({ content: "That button was replaced. Press the button again (it is now called Remove item).", flags: MessageFlags.Ephemeral });
  }
  if (action === "browse") {
    basket.mode = "browse";
    basket.letter = null;
  }
  if (action === "bprev" || action === "bnext") {
    basket.letter = null; // buttons of an older version of this screen
    basket.mode = "browse";
  }
  if (action === "rmitem") {
    if (!basket.items.size) return show(interaction, basket);
    basket.mode = "remove";
  }
  if (action === "rmchange") return basket.editing && basket.items.has(basket.editing) ? interaction.showModal(buildEditQtyModal(basket)) : show(interaction, basket);
  if (action === "rmdel") {
    if (basket.editing) removeLine(basket, basket.editing);
    basket.editing = null;
    basket.mode = "cat";
  }
  if (action === "back") {
    if (basket.mode === "edit") basket.mode = basket.items.size ? "remove" : "cat";
    else if (basket.mode === "qty") {
      basket.mode = basket.from === "browse" ? "browse" : basket.from === "search" && basket.query ? "search" : basket.catId !== null ? "items" : "cat";
    } else basket.mode = "cat";
    basket.pending = null;
  }
  if (action === "q") {
    const amount = parseAmount(interaction.customId.split(":")[2]);
    if (!basket.pending || !amount) return show(interaction, basket);
    if (!addToBasket(basket, basket.pending, amount)) {
      return interaction.reply({ content: `You can ask for up to ${MAX_ITEMS} different items per request.`, flags: MessageFlags.Ephemeral });
    }
    basket.pending = null;
    basket.mode = "cat";
  }
  if (action === "clear") {
    basket.items.clear();
    basket.history = [];
    basket.editing = null;
    basket.note = "";
    basket.farmTag = null;
    basket.pending = null;
    basket.mode = "cat";
  }
  if (action === "post") {
    if (!basket.items.size) return interaction.deferUpdate();
    await interaction.deferUpdate();
    if (basket.demo) {
      const items = basketItems(basket);
      const { total, ...card } = buildCard(interaction.user.id, basket.note, items, farmOf(basket));
      const thread = await postDemoRequest(interaction.client, interaction.user.id, items, card);
      dropBasket(interaction.user.id);
      return interaction.editReply({ content: `Demo post created: ${thread.url}`, embeds: [], components: [], files: [], attachments: [], allowedMentions: NO_PINGS });
    }
    const message = await postCard(interaction.client, interaction.user.id, basket.note, basketItems(basket), farmOf(basket));
    dropBasket(interaction.user.id);
    return interaction.editReply({
      content: `Posted in <#${CHANNEL_ID}> 🧺 ${message.url}`,
      embeds: [],
      components: [],
      files: [],
      attachments: [],
      allowedMentions: NO_PINGS,
    });
  }
  return show(interaction, basket);
}

export async function handleSelect(interaction) {
  const [, action, requesterId, messageId] = interaction.customId.split(":");
  if (action === "demopick") return handleDemoSelect(interaction);
  if (action === "cat" || action === "letter" || action === "items" || action === "found" || action === "all" || action === "rmpick" || action === "listpick" || action === "farmpick") {
    const basket = getBasket(interaction.user.id);
    if (!basket) return expired(interaction);
    if (action === "listpick") {
      answerUnclear(basket, requesterId, interaction.values[0]); // the id's third part is the step here
      return show(interaction, basket);
    }
    if (interaction.values[0] === "head") return interaction.deferUpdate(); // the heading of a category menu
    dropNotice(basket);
    if (action === "farmpick") {
      basket.farmTag = interaction.values[0];
      basket.mode = "cat";
    } else if (action === "letter") {
      basket.letter = interaction.values[0];
      basket.mode = "browse";
    } else if (action === "cat") {
      const category = CATEGORIES.find((c) => c.id === Number(interaction.values[0]));
      if (!category) return interaction.deferUpdate();
      basket.catId = category.id;
      basket.mode = "items";
    } else if (action === "rmpick") {
      const name = interaction.values[0];
      if (!basket.items.has(name)) return show(interaction, basket);
      basket.editing = name;
      basket.mode = "edit";
    } else if (action === "found" || action === "all") {
      const name = interaction.values[0];
      if (!findItem(name)) return interaction.deferUpdate();
      if (!basket.items.has(name) && basket.items.size >= MAX_ITEMS) {
        return interaction.reply({ content: `You can ask for up to ${MAX_ITEMS} different items per request.`, flags: MessageFlags.Ephemeral });
      }
      basket.pending = name;
      basket.from = action === "all" ? "browse" : "search";
      basket.mode = "qty";
    } else {
      const category = CATEGORIES.find((c) => c.id === basket.catId);
      const name = interaction.values[0];
      if (!category?.items.includes(name)) return interaction.deferUpdate();
      if (!basket.items.has(name) && basket.items.size >= MAX_ITEMS) {
        return interaction.reply({ content: `You can ask for up to ${MAX_ITEMS} different items per request.`, flags: MessageFlags.Ephemeral });
      }
      basket.pending = name;
      basket.from = "items";
      basket.mode = "qty";
    }
    return show(interaction, basket);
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
