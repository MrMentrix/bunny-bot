// PRIVATE DEMO (to be redesigned or removed): /request demo turns a request into a forum post in a private forum.
// Self-contained: to remove it, delete this file, its lines in commands/request.js and index.js (search "demo"), and the forum.
// Demo A (forum): each request is a forum post. Demo B (chat): a private text channel with a sticky "Request items" panel as last message;
// each request is a card in the channel with a thread on it.
// Setup (once, at start): data/request-demo.json = { "guildId", "name", "chatName" (optional, creates demo B), "viewers": [user ids] }. Channel ids are kept in data/request-demo.channel.json.
// The demo never writes to the donation store (no leaderboard credit).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, EmbedBuilder, MessageFlags, PermissionFlagsBits, UserSelectMenuBuilder } from "discord.js";
import { getTomHook } from "./tomWebhook.js";

const dataDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data");
const specPath = path.join(dataDir, "request-demo.json");
const statePath = path.join(dataDir, "request-demo.channel.json");
const DONE_COLOR = 0x57f287;
const NO_PINGS = { parse: [] };
const flags = MessageFlags.Ephemeral;

export const DEMO_TAGS = [
  { name: "Open", emoji: { name: "🧺" } },
  { name: "Helping", emoji: { name: "🙋" } },
  { name: "Done", emoji: { name: "✅" } },
];
const STATE_NAMES = DEMO_TAGS.map((t) => t.name);
const TOPIC = "Private demo: each request is one post. Tom posts the request, neighbours press I can help, the requester presses Mark done.";

// --- pure helpers (tested in scripts/smoke-test.js) ---
// "Apple x1, Cabbage x1, Bread x1", at most 100 characters (Discord's limit for a thread name).
export function demoTitle(items) {
  const text = items.map((i) => `${i.name} x${i.amount}`).join(", ");
  return text.length <= 100 ? text : `${text.slice(0, 99).trimEnd()}…`;
}

// Replaces the state tag (Open/Helping/Done) in a list of applied tag ids and keeps all others. `available`: [{ id, name }].
export function withState(applied, available, state) {
  const stateIds = new Set(available.filter((t) => STATE_NAMES.includes(t.name)).map((t) => t.id));
  const next = available.find((t) => t.name === state)?.id;
  return [...applied.filter((id) => !stateIds.has(id)), ...(next ? [next] : [])];
}

const read = () => (fs.existsSync(statePath) ? JSON.parse(fs.readFileSync(statePath, "utf8")) : {});
export const demoForumId = () => read().channelId ?? null;
export const demoChatId = () => read().chat?.channelId ?? null;
const writeChat = (patch) => fs.writeFileSync(statePath, JSON.stringify({ ...read(), chat: { ...read().chat, ...patch } }));

// "forum" | "chat" | null (anything else, also the old value true, means forum).
export function demoStyleOf(value) {
  if (value === "chat") return "chat";
  return value === "forum" || value === true ? "forum" : null;
}
// Title of a finished card.
export const isCompletedTitle = (title) => String(title ?? "").includes("Completed");
// request:<action>:<requester>[:<card id>]; the card id is only needed in the chat demo (the thread has the same id).
export const demoId = (action, requesterId, cardId) => `request:${action}:${requesterId}${cardId ? `:${cardId}` : ""}`;

// --- setup: creates the private forum once (idempotent) ---
export async function setupRequestDemo(guild) {
  if (!fs.existsSync(specPath)) return;
  const spec = JSON.parse(fs.readFileSync(specPath, "utf8"));
  if (spec.guildId && spec.guildId !== guild.id) return;
  const channels = await guild.channels.fetch();
  let forum = channels.get(read().channelId) ?? channels.find((c) => c?.type === ChannelType.GuildForum && c.name === spec.name);
  if (!forum) {
    forum = await guild.channels.create({
      name: spec.name,
      type: ChannelType.GuildForum,
      topic: TOPIC,
      availableTags: DEMO_TAGS,
      permissionOverwrites: [
        { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
        {
          id: guild.client.user.id,
          allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.SendMessagesInThreads, PermissionFlagsBits.CreatePublicThreads, PermissionFlagsBits.ManageThreads, PermissionFlagsBits.ManageWebhooks, PermissionFlagsBits.EmbedLinks, PermissionFlagsBits.AttachFiles],
        },
        ...(spec.viewers ?? []).map((id) => ({ id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.SendMessagesInThreads] })),
      ],
      reason: "Private request demo",
    });
    console.log(`Created the private request demo forum ${forum.id}.`);
  }
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(statePath, JSON.stringify({ ...read(), channelId: forum.id }));
  await postGuide(forum);
  if (spec.chatName) await setupChat(guild, spec).catch((error) => console.error("Demo chat setup failed:", error.message));
  const missing = DEMO_TAGS.filter((tag) => !forum.availableTags.some((t) => t.name === tag.name));
  if (missing.length) await forum.setAvailableTags([...forum.availableTags, ...missing], "Demo tags");
}

// Demo B: private text channel with the sticky panel (idempotent).
async function setupChat(guild, spec) {
  const channels = await guild.channels.fetch();
  let chat = channels.get(read().chat?.channelId) ?? channels.find((c) => c?.type === ChannelType.GuildText && c.name === spec.chatName);
  if (!chat) {
    chat = await guild.channels.create({
      name: spec.chatName,
      type: ChannelType.GuildText,
      topic: "Private demo: press Request items, Tom posts your request here and opens a thread for it.",
      permissionOverwrites: [
        { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
        {
          id: guild.client.user.id,
          allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.SendMessagesInThreads, PermissionFlagsBits.CreatePublicThreads, PermissionFlagsBits.ManageThreads, PermissionFlagsBits.ManageWebhooks, PermissionFlagsBits.EmbedLinks, PermissionFlagsBits.AttachFiles],
        },
        ...(spec.viewers ?? []).map((id) => ({ id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.SendMessagesInThreads] })),
      ],
      reason: "Private request demo (chat)",
    });
    console.log(`Created the private request demo chat ${chat.id}.`);
  }
  fs.mkdirSync(dataDir, { recursive: true });
  writeChat({ channelId: chat.id });
  // After a restart the panel is only posted if it is gone: every new post would notify people.
  const panelId = read().chat?.panelId;
  if (!panelId || !(await chat.messages.fetch(panelId).catch(() => null))) await refreshPanel(chat);
}

// Sticky panel: always the last message. Deletes the old one (failure is ignored) and posts a fresh one at the bottom.
const panelPayload = () => ({
  username: "Tom",
  embeds: [
    new EmbedBuilder()
      .setTitle("Need A Helping Paw? 🧺")
      .setDescription("Press **Request items**, pick what you need and press Post request. Tom posts it here and opens a thread for it, so everyone can chat there 🤎")
      .setColor(0x7a4113),
  ],
  components: [new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId("request:demoask").setLabel("Request items").setEmoji("🧺").setStyle(ButtonStyle.Secondary))],
  allowedMentions: NO_PINGS,
  flags: MessageFlags.SuppressNotifications,
});
let panelQueue = Promise.resolve();
export function refreshPanel(chat) {
  const run = async () => {
    const hook = await getTomHook(chat);
    const oldId = read().chat?.panelId;
    const message = await hook.send(panelPayload());
    writeChat({ panelId: message.id });
    if (oldId) await hook.deleteMessage(oldId).catch(() => null);
  };
  panelQueue = panelQueue.then(run, run).catch((error) => console.error("Demo panel failed:", error.message));
  return panelQueue;
}

// Pinned "how to request" post with the button that opens the picker (people should not type requests by hand).
async function postGuide(forum) {
  if (read().guideThreadId) return;
  const embed = new EmbedBuilder()
    .setTitle("Need A Helping Paw? 🧺")
    .setDescription("Do not write a post by hand. Press **Request items** below, pick the items and amounts you need, and press Post request. Your request then appears here as its own post, and your neighbours hop in to help 🤎")
    .setColor(0x7a4113);
  const hook = await getTomHook(forum);
  const message = await hook.send({
    username: "Tom",
    threadName: "Start here: how to request items",
    embeds: [embed],
    components: [new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId("request:demoask").setLabel("Request items").setEmoji("🧺").setStyle(ButtonStyle.Secondary))],
    allowedMentions: NO_PINGS,
  });
  const thread = await forum.threads.fetch(message.channelId);
  await thread.pin().catch((error) => console.error("Demo: could not pin the guide:", error.message));
  fs.writeFileSync(statePath, JSON.stringify({ ...read(), guideThreadId: thread.id }));
  console.log(`Posted the demo guide ${thread.id}.`);
}

// --- posting ---
const demoRow = (userId) =>
  new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`request:demohelp:${userId}`).setLabel("I can help").setEmoji("🙋").setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(`request:demodone:${userId}`).setLabel("Mark done").setEmoji("✅").setStyle(ButtonStyle.Secondary)
  );

// card: the payload of buildCard() (embeds, optional files). Returns the thread.
export async function postDemoRequest(client, userId, items, card, style = "forum") {
  if (style === "chat") return postChatRequest(client, userId, items, card);
  const forum = await client.channels.fetch(demoForumId() ?? "0").catch(() => null);
  if (!forum) throw new Error("The demo forum is not set up.");
  const hook = await getTomHook(forum);
  const message = await hook.send({
    username: "Tom",
    threadName: demoTitle(items),
    appliedTags: withState([], forum.availableTags, "Open"),
    embeds: card.embeds,
    files: card.files,
    components: [demoRow(userId)],
    allowedMentions: NO_PINGS,
  });
  const thread = await forum.threads.fetch(message.channelId);
  await thread.members.add(userId).catch((error) => console.error("Demo: could not add the requester:", error.message));
  return thread;
}

async function postChatRequest(client, userId, items, card) {
  const chat = await client.channels.fetch(demoChatId() ?? "0").catch(() => null);
  if (!chat) throw new Error("The demo chat is not set up.");
  const hook = await getTomHook(chat);
  const message = await hook.send({ username: "Tom", embeds: card.embeds, files: card.files, components: [demoRow(userId)], allowedMentions: NO_PINGS });
  const thread = await chat.threads.create({ startMessage: message.id, name: demoTitle(items), autoArchiveDuration: 10080, reason: "Request thread" });
  await thread.members.add(userId).catch((error) => console.error("Demo: could not add the requester:", error.message));
  await refreshPanel(chat);
  return thread;
}

const keepImage = (embed, message) => {
  const file = message?.attachments?.first?.();
  if (file) embed.setImage(`attachment://${file.name}`);
  return embed;
};
const helpersOf = (description) => {
  const line = description.split("\n").find((l) => l.startsWith("**Offers:**")) ?? "";
  return [...line.matchAll(/<@(\d+)>/g)].map((m) => m[1]);
};
const say = async (thread, content, users = []) => {
  const hook = await getTomHook(thread.parent);
  return hook.send({ username: "Tom", threadId: thread.id, content, allowedMentions: { parse: [], users } });
};
const canClose = (interaction, requesterId) =>
  interaction.user.id === requesterId || interaction.memberPermissions?.has(PermissionFlagsBits.ManageMessages);

async function setState(thread, state) {
  if (thread.parent.type !== ChannelType.GuildForum) return; // chat demo: the state is shown on the card
  await thread.setAppliedTags(withState(thread.appliedTags, thread.parent.availableTags, state));
}

// Where does the click come from? Forum: inside the post (thread id = card id). Chat: on the card in the channel (thread id = card id too).
async function resolveDemo(interaction, cardIdFromId) {
  const ch = interaction.channel;
  if (ch?.isThread?.() && ch.parentId === demoForumId()) return { kind: "forum", thread: ch, hookChannel: ch.parent, cardId: ch.id };
  if (ch && ch.id === demoChatId()) {
    const cardId = cardIdFromId || interaction.message?.id;
    const thread = cardId ? await ch.threads.fetch(cardId).catch(() => null) : null;
    if (thread) return { kind: "chat", thread, hookChannel: ch, cardId };
  }
  return null;
}
const NOT_DEMO = { content: "This demo request is not in the demo.", flags };

// --- buttons: request:demohelp / request:demodone / request:democlose ---
export async function handleDemoButton(interaction) {
  const [, action, requesterId, cardIdFromId] = interaction.customId.split(":");
  const ctx = await resolveDemo(interaction, cardIdFromId);
  if (!ctx) return interaction.reply(NOT_DEMO);
  const { thread, kind } = ctx;
  const doneTag = kind === "forum" ? thread.parent.availableTags.find((t) => t.name === "Done")?.id : null;
  const done = kind === "forum" ? doneTag && thread.appliedTags.includes(doneTag) : isCompletedTitle(interaction.message?.embeds?.[0]?.title) || thread.locked;
  if (done) return interaction.reply({ content: "This one is already done.", flags });

  if (action === "demohelp") {
    if (interaction.user.id === requesterId) return interaction.reply({ content: "That's your own request 😄", flags });
    const embed = keepImage(EmbedBuilder.from(interaction.message.embeds[0]), interaction.message);
    const lines = embed.data.description.split("\n");
    const mention = `<@${interaction.user.id}>`;
    const at = lines.findIndex((l) => l.startsWith("**Offers:**"));
    if (at >= 0 && lines[at].includes(mention)) return interaction.reply({ content: "You're already on it.", flags });
    if (at >= 0) lines[at] += `, ${mention}`;
    else lines.push(`**Offers:** ${mention}`);
    await interaction.update({ embeds: [embed.setDescription(lines.join("\n").slice(0, 4096))], allowedMentions: NO_PINGS });
    if (thread.archived) await thread.setArchived(false).catch(() => null);
    await thread.members.add(interaction.user.id).catch(() => null);
    await setState(thread, "Helping");
    await say(thread, `${mention} offered to help 🙋`);
    return;
  }

  if (!canClose(interaction, requesterId)) return interaction.reply({ content: "Only the person asking (or staff) can mark this done.", flags });
  const cardTail = kind === "chat" ? cardIdFromId || ctx.cardId : undefined;
  if (action === "demodone") {
    const hint = helpersOf(interaction.message.embeds[0].description ?? "").filter((id) => id !== requesterId).slice(0, 10);
    const select = new UserSelectMenuBuilder().setCustomId(demoId("demopick", requesterId, cardTail)).setPlaceholder("Who helped?").setMinValues(1).setMaxValues(10);
    if (hint.length) select.setDefaultUsers(hint);
    const close = new ButtonBuilder().setCustomId(demoId("democlose", requesterId, cardTail)).setLabel("Nobody helped, just close").setEmoji("✅").setStyle(ButtonStyle.Secondary);
    return interaction.reply({
      content: "Who helped you? (Demo: nothing is counted for the leaderboard.)",
      components: [new ActionRowBuilder().addComponents(select), new ActionRowBuilder().addComponents(close)],
      flags,
    });
  }
  if (action === "democlose") return finishDemo(interaction, ctx, requesterId, []);
}

// --- select: request:demopick ---
export async function handleDemoSelect(interaction) {
  const [, , requesterId, cardIdFromId] = interaction.customId.split(":");
  const ctx = await resolveDemo(interaction, cardIdFromId);
  if (!ctx) return interaction.reply(NOT_DEMO);
  if (!canClose(interaction, requesterId)) return interaction.reply({ content: "Only the person asking (or staff) can do this.", flags });
  const helpers = [...interaction.users.values()].filter((u) => !u.bot && u.id !== requesterId).map((u) => u.id);
  if (!helpers.length) return interaction.reply({ content: "Pick at least one helper (not yourself, no bots).", flags });
  return finishDemo(interaction, ctx, requesterId, helpers);
}

async function finishDemo(interaction, { kind, thread, hookChannel, cardId }, requesterId, helpers) {
  const hook = await getTomHook(hookChannel);
  const source = kind === "forum" ? thread : hookChannel;
  const starter = await source.messages.fetch(cardId).catch(() => null);
  if (!starter?.embeds[0]) return interaction.update({ content: "I can't find the request card any more.", components: [] });
  if (isCompletedTitle(starter.embeds[0].title)) return interaction.update({ content: "This one is already done.", components: [] });
  const embed = keepImage(EmbedBuilder.from(starter.embeds[0]), starter).setTitle("✅ Completed").setColor(DONE_COLOR);
  if (helpers.length) embed.setDescription(`${embed.data.description}\n**Thanks to:** ${helpers.map((id) => `<@${id}>`).join(", ")}`.slice(0, 4096));
  await hook.editMessage(starter.id, { ...(kind === "forum" ? { threadId: thread.id } : {}), embeds: [embed], components: [], allowedMentions: NO_PINGS });
  await interaction.update({ content: "Done, thank you! (Demo: nothing was counted.)", components: [] });
  if (thread.archived) await thread.setArchived(false).catch(() => null);
  await setState(thread, "Done");
  await say(thread, helpers.length ? `Completed, thanks to ${helpers.map((id) => `<@${id}>`).join(", ")} 🤎` : "Completed 🤎");
  await thread.setLocked(true).catch(() => null);
  await thread.setArchived(true).catch(() => null);
}
