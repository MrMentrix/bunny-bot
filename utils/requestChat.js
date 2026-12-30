// Demo of a simpler request help: members type a normal message in one private channel and the bot turns it into a card.
// Runs next to the request forum and shares nothing with its points.
// data/requestChat.json: { channelId, introSent, listId, points: { user id: n }, asks: { id: ask }, requests: { id: request } }
//   id: the member's message. request: { userId, name, tag, items, left, status: open|done, at, cardId, postedAt, bumps, picture, helpers: [{ id, name, noticeId }] }
//   ask ("Did you mean...?"): { userId, name, tag, left, unclear, messageId, at }
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  EmbedBuilder,
  MessageFlags,
  OverwriteType,
  PermissionFlagsBits,
  StringSelectMenuBuilder,
  escapeMarkdown,
} from "discord.js";
import { TOM_BROWN } from "../config/requestText.js";
import { splitNickname } from "./farmName.js";
import { buildTagModal, getFarms, parseTags, saveTags } from "./farmTags.js";
import { renderStrip } from "./itemCatalog.js";
import { itemEmoji } from "./itemEmojis.js";
import { MAX_AMOUNT, MAX_ITEMS } from "./requestList.js";
import { readRequest } from "./requestSentence.js";

const filePath = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data", "requestChat.json");
const CHANNEL_NAME = "request-demo-chat";
const VIEWERS_FROM = "1583268370483253371"; // private channel whose viewers also see the demo
const DONE_COLOR = 0x57f287;
const NO_PINGS = { parse: [] };
const SELF_HELP = true; // demo only: you can press "It's in my shop!" on your own request, to try it alone
const flags = MessageFlags.Ephemeral;
const PICTURE = "items.png";

const CHECK_MS = 5 * 60 * 1000;
const BUMP_AFTER_MS = 3 * 60 * 60 * 1000;
const BUMP_MESSAGES = 5;
const MAX_BUMPS = 2;
const ASK_MS = 24 * 60 * 60 * 1000; // an unanswered question is removed
const KEEP_MS = 30 * 24 * 60 * 60 * 1000; // finished requests
const UNSENT_MS = 10 * 60 * 1000; // a card that was never sent (the bot stopped in between)
const MAX_LINES = 20;
const MAX_LIST_TEXT = 3900;

// --- state: every read and change is synchronous, so quick clicks cannot overwrite each other ---
const load = () => ({ channelId: null, introSent: false, listId: null, points: {}, asks: {}, requests: {}, ...(fs.existsSync(filePath) ? JSON.parse(fs.readFileSync(filePath, "utf8")) : {}) });
function change(edit) {
  const data = load();
  const result = edit(data);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(`${filePath}.tmp`, JSON.stringify(data, null, 1));
  fs.renameSync(`${filePath}.tmp`, filePath);
  return result;
}
const getOpen = (id) => {
  const request = load().requests[id];
  return request?.status === "open" ? request : null;
};

// Jobs for the same message run one after the other and read the state when they start, so the newest state is shown last.
const queues = new Map();
function inOrder(key, job) {
  const next = (queues.get(key) ?? Promise.resolve()).then(job);
  const settled = next.catch(() => null).then(() => queues.get(key) === settled && queues.delete(key));
  queues.set(key, settled);
  return next;
}

// --- pure parts (tested in scripts/smoke-test.js) ---
// Farm name without the levels and without anything that looks like a mention.
export const cleanName = (displayName) => (splitNickname(displayName).name || String(displayName)).replace(/[<>@]/g, "").trim().slice(0, 40) || "Someone";
const nameList = (helpers) => {
  const names = helpers.slice(0, 15).map((h) => escapeMarkdown(h.name)).join(", ");
  return helpers.length > 15 ? `${names} and ${helpers.length - 15} more` : names;
};
const itemLine = ({ name, amount }) => {
  const emoji = itemEmoji(name);
  return `${emoji ? `<:${emoji.name}:${emoji.id}>` : "•"} **${name}** x${amount}`;
};
const button = (action, id, label, emoji, style = ButtonStyle.Secondary) =>
  new ButtonBuilder().setCustomId(`request:chat:${action}:${id}`).setLabel(label).setEmoji(emoji).setStyle(style);

// farmTag: the saved tag of the member; a tag from the message itself (request.tag) goes first.
export function buildCard(id, request, farmTag = null) {
  const done = request.status === "done";
  const name = escapeMarkdown(request.name);
  const where = request.tag ? `**Send to:** \`${request.tag}\`` : farmTag ? `**Farm tag:** \`${farmTag}\`` : null;
  const helpers = request.helpers.length ? `**${done ? "Thanks to" : "In the shop of"}:** ${nameList(request.helpers)}` : null;
  const embed = new EmbedBuilder()
    .setTitle(done ? `✅ ${name} got everything` : `🧺 ${name} needs`)
    .setDescription([request.items.map(itemLine).join("\n"), [where, helpers].filter(Boolean).join("\n")].filter(Boolean).join("\n\n"))
    .setColor(done ? DONE_COLOR : TOM_BROWN);
  if (request.left?.length && !done) embed.setFooter({ text: `Up to ${MAX_ITEMS} different items per request, so I left out: ${request.left.join(", ")}`.slice(0, 500) });
  if (request.picture) embed.setImage(`attachment://${PICTURE}`);
  const row = new ActionRowBuilder().addComponents(
    button("shop", id, "It's in my shop!", "🛒", ButtonStyle.Primary),
    button("done", id, "Got it, thanks!", "✅", ButtonStyle.Success),
    ...(where ? [] : [button("tag", id, "Add my farm tag", "🏷️")])
  );
  return { embeds: [embed], components: done ? [] : [row], allowedMentions: NO_PINGS };
}

export function buildAsk(id, ask) {
  const { text, amount, candidates } = ask.unclear[0];
  const option = (name) => ({ label: name, value: name, ...(itemEmoji(name) ? { emoji: itemEmoji(name) } : {}) });
  const select = new StringSelectMenuBuilder()
    .setCustomId(`request:chat:pick:${id}:${ask.unclear.length}`) // the number makes a second click on an old question harmless
    .setPlaceholder("Choose the item")
    .addOptions(...candidates.slice(0, 5).map(option), { label: "None of these", value: "none" });
  return { content: `🤔 **${amount}x ${escapeMarkdown(text)}**: did you mean...?`, components: [new ActionRowBuilder().addComponents(select)], allowedMentions: NO_PINGS };
}

// requests: the open ones with a card, in any order.
export function buildList(requests, channelUrl) {
  const sorted = [...requests].sort((a, b) => a.at - b.at);
  const lines = [];
  let length = 0;
  for (const r of sorted) {
    const items = r.items.map((i) => `${i.name} x${i.amount}`).join(", ");
    const shop = r.helpers.length ? ` · 🛒 in the shop of ${escapeMarkdown(r.helpers[0].name)}${r.helpers.length > 1 ? ` and ${r.helpers.length - 1} more` : ""}` : "";
    const line = `• [${escapeMarkdown(r.name.replace(/[[\]]/g, ""))}](${channelUrl}/${r.cardId}): ${items}${shop}`;
    if (lines.length >= MAX_LINES || length + line.length + 1 > MAX_LIST_TEXT) break;
    lines.push(line);
    length += line.length + 1;
  }
  if (sorted.length > lines.length) lines.push(`and ${sorted.length - lines.length} more`);
  const embed = new EmbedBuilder().setTitle("🧺 Still needed").setColor(TOM_BROWN).setDescription(lines.join("\n") || "Nothing right now, everyone is happy! 🐰");
  return { embeds: [embed], allowedMentions: NO_PINGS };
}

// newer: messages below the card (null = not counted yet).
export function shouldBump(request, newer = null, now = Date.now()) {
  if (request.status !== "open" || !request.cardId || request.helpers.length || request.bumps >= MAX_BUMPS) return false;
  return now - request.postedAt >= BUMP_AFTER_MS && (newer === null || newer >= BUMP_MESSAGES);
}

export function buildIntro() {
  const embed = new EmbedBuilder()
    .setTitle("Need something? Just ask! 🧺")
    .setColor(TOM_BROWN)
    .setDescription(
      [
        "Type what you need and how many, like you would tell a friend:",
        "> I need 3 cookies and 10 iron bars please",
        "> can someone give me 2 bacon?",
        "",
        "I turn it into a card. If you have the items, put them in your shop and press **It's in my shop!** Once you have everything, press **Got it, thanks!**",
        "",
        "-# This is a demo, points here don't count.",
      ].join("\n")
    );
  return { embeds: [embed], allowedMentions: NO_PINGS };
}

// --- sending and editing ---
const theChannel = (client) => client.channels.fetch(load().channelId);
const cardOf = (id, request) => buildCard(id, request, getFarms(request.userId)[0]?.tag);
const replyTo = (messageId) => ({ messageReference: messageId, failIfNotExists: false });

// The card with its picture; the card also works without one.
async function cardWithPicture(id, request) {
  const strip = await renderStrip(request.items).catch((error) => console.error("Request chat: no picture:", error.message));
  const payload = cardOf(id, { ...request, picture: Boolean(strip) });
  return { ...payload, files: strip ? [new AttachmentBuilder(strip, { name: PICTURE })] : [] };
}

// Only called inside inOrder(id). Returns the message; the state then points at it.
async function sendCard(channel, id, request) {
  const payload = await cardWithPicture(id, request);
  const message = await channel.send({ ...payload, reply: replyTo(id) });
  change((d) => d.requests[id] && Object.assign(d.requests[id], { cardId: message.id, postedAt: Date.now(), picture: payload.files.length > 0 }));
  return message;
}

function postCard(channel, id) {
  return inOrder(id, async () => {
    const request = getOpen(id);
    if (!request || request.cardId) return;
    try {
      await sendCard(channel, id, request);
    } catch (error) {
      change((d) => delete d.requests[id]);
      throw error;
    }
  });
}

async function editCard(channel, id, { items = false } = {}) {
  const request = load().requests[id];
  if (!request?.cardId) return;
  const payload = items ? { ...(await cardWithPicture(id, request)), attachments: [] } : cardOf(id, request);
  await channel.messages.edit(request.cardId, payload);
  if (items) change((d) => d.requests[id] && (d.requests[id].picture = payload.files.length > 0));
}

// Answers a click with the current card; if the card was posted again in the meantime, the new one is edited.
function updateCard(interaction, id) {
  return inOrder(id, async () => {
    const request = load().requests[id];
    if (!request) return;
    if (request.cardId === interaction.message.id) return interaction.update(cardOf(id, request));
    await interaction.deferUpdate().catch(() => null);
    await editCard(interaction.channel, id);
  }).catch((error) => console.error("Request chat: could not update a card:", error.message));
}

// The pinned list, edited in place. Cards that staff deleted leave the list here.
export function refreshList(client) {
  return inOrder("list", async () => {
    const channel = await theChannel(client);
    for (const [id, request] of Object.entries(load().requests)) {
      if (request.status !== "open" || !request.cardId) continue;
      const gone = await channel.messages.fetch(request.cardId).then(() => false, (error) => error.code === 10008); // "Unknown Message"
      if (gone) change((d) => d.requests[id]?.cardId === request.cardId && d.requests[id].status === "open" && delete d.requests[id]);
    }
    const { requests, listId } = load();
    const list = buildList(Object.values(requests).filter((r) => r.status === "open" && r.cardId), channel.url);
    if (listId) {
      try {
        return await channel.messages.edit(listId, list);
      } catch (error) {
        if (error.code !== 10008) throw error;
      }
    }
    const message = await channel.send(list);
    change((d) => (d.listId = message.id));
    await message.pin().catch((error) => console.error("Request chat: could not pin the list:", error.message));
  }).catch((error) => console.error("Request chat: list failed:", error.message));
}

// --- setup and the check every 5 minutes ---
export async function setupRequestChat(guild) {
  const channels = await guild.channels.fetch();
  const viewersFrom = channels.get(VIEWERS_FROM);
  if (!viewersFrom) return; // another server
  let channel = channels.get(load().channelId) ?? channels.find((c) => c?.type === ChannelType.GuildText && c.name === CHANNEL_NAME);
  if (!channel) {
    const me = guild.client.user.id;
    const { ViewChannel, SendMessages, ReadMessageHistory, EmbedLinks, AttachFiles, UseExternalEmojis, ManageMessages, PinMessages } = PermissionFlagsBits;
    const own = [ViewChannel, SendMessages, ReadMessageHistory, EmbedLinks, AttachFiles, UseExternalEmojis, ManageMessages, PinMessages];
    const listed = viewersFrom.permissionOverwrites.cache.filter((o) => o.type === OverwriteType.Member && !o.deny.has(ViewChannel)).map((o) => o.id);
    const viewers = new Set([guild.ownerId, ...listed]);
    viewers.delete(me);
    channel = await guild.channels.create({
      name: CHANNEL_NAME,
      type: ChannelType.GuildText,
      permissionOverwrites: [
        { id: guild.roles.everyone.id, type: OverwriteType.Role, deny: [ViewChannel] },
        // The bot can only hand out permissions it has itself.
        { id: me, type: OverwriteType.Member, allow: own.filter((p) => guild.members.me?.permissions.has(p) ?? true) },
        ...[...viewers].map((id) => ({ id, type: OverwriteType.Member, allow: [ViewChannel, SendMessages, ReadMessageHistory] })),
      ],
      reason: "Request chat demo",
    });
    console.log(`Created the request chat ${channel.id}.`);
  }
  if (load().channelId !== channel.id) change((d) => Object.assign(d, { channelId: channel.id, introSent: false, listId: null, asks: {}, requests: {} }));
  if (!load().introSent) {
    change((d) => (d.introSent = true)); // before sending, so it is never posted twice
    try {
      const intro = await channel.send(buildIntro());
      await intro.pin().catch((error) => console.error("Request chat: could not pin the intro:", error.message));
    } catch (error) {
      change((d) => (d.introSent = false));
      throw error;
    }
  }
  const check = () => checkRequests(guild.client).catch((error) => console.error("Request chat check failed:", error.message));
  await check();
  setInterval(check, CHECK_MS).unref();
}

// Posts forgotten requests again, tidies up and refreshes the list.
export async function checkRequests(client, now = Date.now()) {
  const channel = await theChannel(client);
  const oldAsks = Object.entries(load().asks).filter(([, a]) => now - a.at > ASK_MS);
  change((d) => {
    for (const [id] of oldAsks) delete d.asks[id];
    for (const [id, r] of Object.entries(d.requests)) {
      if ((r.status === "done" && now - r.at > KEEP_MS) || (r.status === "open" && !r.cardId && now - r.at > UNSENT_MS)) delete d.requests[id];
    }
  });
  for (const [, ask] of oldAsks) if (ask.messageId) await channel.messages.delete(ask.messageId).catch(() => null);
  for (const [id, r] of Object.entries(load().requests)) {
    if (shouldBump(r, null, now)) await bump(channel, id, now).catch((error) => console.error("Request chat: could not post a card again:", error.message));
  }
  await refreshList(client);
}

function bump(channel, id, now) {
  return inOrder(id, async () => {
    const old = load().requests[id];
    if (!old || !shouldBump(old, null, now)) return;
    const newer = (await channel.messages.fetch({ after: old.cardId, limit: BUMP_MESSAGES })).size;
    const exists = await channel.messages.fetch(old.cardId).then(() => true, (error) => error.code !== 10008);
    const request = load().requests[id];
    if (!exists || !request || !shouldBump(request, newer, now)) return; // somebody may have pressed a button meanwhile
    change((d) => (d.requests[id].bumps += 1)); // before sending, so it is never posted twice
    await sendCard(channel, id, request);
    await channel.messages.delete(old.cardId).catch((error) => console.error("Request chat: could not delete an old card:", error.message));
  });
}

// --- messages ---
export async function handleRequestChatMessage(message) {
  if (!message.guildId || message.author?.bot || message.webhookId || message.system) return;
  try {
    if (load().channelId !== message.channelId) return;
    const found = readRequest(message.content);
    if (!found) return;
    const { id } = message;
    const base = { userId: message.author.id, name: cleanName(message.member?.displayName ?? message.author.username), tag: found.tag, left: found.left, at: Date.now() };
    const isNew = change((d) => {
      if (d.requests[id] || d.asks[id]) return false;
      if (found.items.length) d.requests[id] = newRequest(base, found.items);
      if (found.unclear.length) d.asks[id] = { ...base, unclear: found.unclear, messageId: null };
      return true;
    });
    if (!isNew) return;
    if (found.items.length) {
      await postCard(message.channel, id);
      refreshList(message.client);
    }
    if (found.unclear.length) await sendAsk(message.channel, id);
  } catch (error) {
    console.error("Request chat: message failed:", error.message);
  }
}

const newRequest = ({ userId, name, tag, left, at }, items) => ({ userId, name, tag, items, left, status: "open", at, cardId: null, postedAt: at, bumps: 0, picture: false, helpers: [] });

async function sendAsk(channel, id) {
  const ask = load().asks[id];
  if (!ask) return;
  try {
    const message = await channel.send({ ...buildAsk(id, ask), reply: replyTo(id) });
    change((d) => d.asks[id] && (d.asks[id].messageId = message.id));
  } catch (error) {
    change((d) => delete d.asks[id]);
    throw error;
  }
}

// --- buttons: request:chat:shop | done | tag | mytag:<id> ---
const tell = (interaction, content, components = []) => interaction.reply({ content, components, flags, allowedMentions: NO_PINGS });
const GONE = "This request is no longer active.";
const BAD_TAG = "That doesn't look like a farm tag. It looks like #ABC123XY. Press the button to try again.";
const tagHint = (id) => ({
  content: "You have no farm tag saved yet, so they may not find your shop. Add it here and I'll put it in the message 🏷️",
  components: [new ActionRowBuilder().addComponents(button("mytag", id, "Add my farm tag", "🏷️"))],
});
const noticeText = (request, helper) => {
  const tag = getFarms(helper.id)[0]?.tag;
  return `<@${request.userId}> **${escapeMarkdown(helper.name)}** has it in the shop!${tag ? ` Farm tag: \`${tag}\`` : ""}`;
};

export async function handleChatButton(interaction) {
  const [, , action, id] = interaction.customId.split(":");
  const request = getOpen(id);
  const user = interaction.user;
  if (action === "mytag") return interaction.showModal(buildTagModal(`request:chat:mytag:${id}`)); // also useful when the request is done
  if (!request) return tell(interaction, load().requests[id] ? "This one is already done." : GONE);
  // The bot may have stopped right after sending the card.
  if (!request.cardId) change((d) => (d.requests[id].cardId = interaction.message.id));

  if (action === "tag") {
    if (user.id !== request.userId) return tell(interaction, "Only the person asking can add their farm tag here.");
    return interaction.showModal(buildTagModal(`request:chat:tag:${id}`));
  }

  if (action === "shop") {
    if (user.id === request.userId && !SELF_HELP) return tell(interaction, "That's your own request 😄");
    const hasTag = getFarms(user.id).length > 0;
    if (request.helpers.some((h) => h.id === user.id)) {
      return hasTag ? tell(interaction, "I already noted that it's in your shop, thank you! 🩷") : tell(interaction, `Already noted, thank you! ${tagHint(id).content}`, tagHint(id).components);
    }
    const helper = { id: user.id, name: cleanName(interaction.member?.displayName ?? user.displayName ?? user.username), noticeId: null };
    change((d) => d.requests[id].helpers.push(helper));
    await updateCard(interaction, id);
    refreshList(interaction.client);
    const notice = await interaction.channel.send({
      content: noticeText(request, helper),
      reply: replyTo(load().requests[id]?.cardId ?? interaction.message.id),
      allowedMentions: { parse: [], users: [request.userId], repliedUser: false },
    });
    change((d) => {
      const saved = d.requests[id]?.helpers.find((h) => h.id === user.id);
      if (saved) saved.noticeId = notice.id;
    });
    if (!hasTag) await interaction.followUp({ ...tagHint(id), flags, allowedMentions: NO_PINGS });
    return;
  }

  if (action === "done") {
    if (user.id !== request.userId && !interaction.memberPermissions?.has(PermissionFlagsBits.ManageMessages)) {
      return tell(interaction, "Only the person asking (or staff) can close this.");
    }
    change((d) => {
      d.requests[id].status = "done";
      delete d.asks[id];
      for (const h of d.requests[id].helpers) d.points[h.id] = (d.points[h.id] ?? 0) + 1;
    });
    await updateCard(interaction, id);
    await refreshList(interaction.client);
  }
}

// --- modals: request:chat:tag:<id> (the person asking) | request:chat:mytag:<id> (a helper) ---
export async function handleChatModal(interaction) {
  const [, , kind, id] = interaction.customId.split(":");
  const tags = parseTags(interaction.fields.getTextInputValue("tag"));
  if (!tags) return tell(interaction, BAD_TAG);
  saveTags(interaction.user.id, tags, { replace: false });
  if (kind === "tag") return updateCard(interaction, id);
  await interaction.update({ content: `Saved ${tags.join(", ")} 🏷️`, components: [], allowedMentions: NO_PINGS });
  const request = load().requests[id];
  const helper = request?.helpers.find((h) => h.id === interaction.user.id);
  if (helper?.noticeId) await interaction.channel.messages.edit(helper.noticeId, { content: noticeText(request, helper), allowedMentions: NO_PINGS }).catch(() => null);
}

// --- select: request:chat:pick:<id>:<questions left> ---
export async function handleChatSelect(interaction) {
  const [, , , id, left] = interaction.customId.split(":");
  const ask = load().asks[id];
  if (!ask) return tell(interaction, GONE);
  if (interaction.user.id !== ask.userId) return tell(interaction, "Only the person asking can choose here.");
  if (ask.unclear.length !== Number(left)) return interaction.deferUpdate();
  const [{ amount, candidates }, ...rest] = ask.unclear;
  const name = candidates.find((c) => c === interaction.values[0]);
  const isNew = change((d) => {
    if (rest.length) d.asks[id].unclear = rest;
    else delete d.asks[id];
    if (!name) return false;
    const request = d.requests[id];
    if (!request) return Boolean((d.requests[id] = newRequest({ ...ask, at: Date.now() }, [{ name, amount }])));
    const line = request.items.find((i) => i.name === name);
    if (line) line.amount = Math.min(MAX_AMOUNT, line.amount + amount);
    else if (request.items.length < MAX_ITEMS) request.items.push({ name, amount });
    return false;
  });
  if (rest.length) await interaction.update(buildAsk(id, load().asks[id] ?? { ...ask, unclear: rest }));
  else {
    await interaction.deferUpdate();
    await interaction.deleteReply().catch(() => null);
  }
  if (!name) return;
  if (isNew) await postCard(interaction.channel, id);
  else await inOrder(id, () => editCard(interaction.channel, id, { items: true }));
  await refreshList(interaction.client);
}
