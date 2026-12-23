// PRIVATE DEMO (to be redesigned or removed): /request demo turns a request into a forum post in a private forum.
// Self-contained: to remove it, delete this file, its lines in commands/request.js and index.js (search "demo"), and the forum.
// Each request is a forum post: the card with one clear item picture (that is what the forum list shows), then all items with their amounts.
// Setup (once, at start): data/request-demo.json = { "guildId", "name", "viewers": [user ids] }. The ids are kept in data/request-demo.channel.json.
// The demo never writes to the donation store (no leaderboard credit).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, EmbedBuilder, MessageFlags, PermissionFlagsBits, UserSelectMenuBuilder } from "discord.js";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { renderCover } from "./itemCatalog.js";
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
const GUIDE_TAG = { name: "Start here", emoji: { name: "👉" }, moderated: true };
const GUIDE_VERSION = 2; // raise it to update the pinned guide at the next start
const GUIDE_TITLE = "👉 TAP HERE to request items";
const topicFor = (guideId) => `**Need items?** Tap here: <#${guideId}>
**Want to help?** Open a request and press **I can help**.`;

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

// Title of a finished card.
export const isCompletedTitle = (title) => String(title ?? "").includes("Completed");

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
      availableTags: DEMO_TAGS,
      permissionOverwrites: [
        { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages] }, // only the bot makes posts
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
  const missing = [GUIDE_TAG, ...DEMO_TAGS].filter((tag) => !forum.availableTags.some((t) => t.name === tag.name));
  if (missing.length) forum = await forum.setAvailableTags([...forum.availableTags, ...missing], "Demo tags");
  await updateGuide(forum);
}

const askButton = (label, style) => new ButtonBuilder().setCustomId("request:demoask").setLabel(label).setEmoji("🧺").setStyle(style);

// Tom on a bright background, so the guide stands out between the item pictures.
export async function guidePicture(tomFile, size = 512) {
  const canvas = createCanvas(size, size);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#ffc93c";
  ctx.fillRect(0, 0, size, size);
  const img = await loadImage(tomFile);
  const scale = (size * 0.92) / Math.max(img.width, img.height);
  ctx.drawImage(img, (size - img.width * scale) / 2, (size - img.height * scale) / 2, img.width * scale, img.height * scale);
  return canvas.toBuffer("image/png");
}

export function guidePayload(picture) {
  const embed = new EmbedBuilder()
    .setTitle("Need A Helping Paw? 🧺")
    .setDescription(
      [
        "**1.** Press the green button below",
        "**2.** Pick your items and how many you need",
        "**3.** Press **Post request**",
        "",
        "That's it! Your request gets its own post here, and your neighbours hop in to help 🤎",
      ].join("\n")
    )
    .setColor(0x7a4113);
  if (picture) embed.setImage("attachment://tom.png");
  return {
    embeds: [embed],
    files: picture ? [{ attachment: picture, name: "tom.png" }] : [],
    components: [new ActionRowBuilder().addComponents(askButton("Request items", ButtonStyle.Success))],
    allowedMentions: NO_PINGS,
  };
}

// The pinned "how to request" post with the button that opens the picker: posted once, updated when GUIDE_VERSION changes.
async function updateGuide(forum) {
  const state = read();
  let thread = state.guideThreadId ? await forum.threads.fetch(state.guideThreadId).catch(() => null) : null;
  if (thread && state.guideVersion === GUIDE_VERSION) return;
  const tomFile = path.join(dataDir, "tom-full.png");
  const payload = guidePayload(fs.existsSync(tomFile) ? await guidePicture(tomFile) : null);
  const tag = forum.availableTags.find((t) => t.name === GUIDE_TAG.name)?.id;
  const hook = await getTomHook(forum);
  if (thread) {
    if (thread.archived) await thread.setArchived(false);
    await hook.editMessage(thread.id, { threadId: thread.id, ...payload, attachments: [] });
    await thread.setName(GUIDE_TITLE);
    if (tag) await thread.setAppliedTags([tag]);
  } else {
    const message = await hook.send({ username: "Tom", threadName: GUIDE_TITLE, appliedTags: tag ? [tag] : [], ...payload });
    thread = await forum.threads.fetch(message.channelId);
    await thread.pin().catch((error) => console.error("Demo: could not pin the guide:", error.message));
  }
  await forum.setTopic(topicFor(thread.id));
  // Members cannot write posts themselves, so the button is the only way in.
  await forum.permissionOverwrites.edit(forum.guild.roles.everyone, { SendMessages: false });
  fs.writeFileSync(statePath, JSON.stringify({ channelId: forum.id, guideThreadId: thread.id, guideVersion: GUIDE_VERSION }));
  console.log(`Demo guide ${thread.id} is up to date.`);
}

// --- posting ---
const demoRow = (userId) =>
  new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`request:demohelp:${userId}`).setLabel("I can help").setEmoji("🙋").setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(`request:demodone:${userId}`).setLabel("Mark done").setEmoji("✅").setStyle(ButtonStyle.Secondary),
    askButton("Request items too", ButtonStyle.Secondary)
  );

// card: the payload of buildCard() (embed without picture); strip: picture of all items with their amounts. Returns the thread.
// The first message has one clear picture without a number, because the forum list shows the first picture of a post.
export async function postDemoRequest(client, userId, items, card, strip) {
  const forum = await client.channels.fetch(demoForumId() ?? "0").catch(() => null);
  if (!forum) throw new Error("The demo forum is not set up.");
  const hook = await getTomHook(forum);
  const cover = await renderCover(items.map((i) => i.name));
  if (cover) card.embeds[0].setImage(`attachment://${COVER}`);
  const message = await hook.send({
    username: "Tom",
    threadName: demoTitle(items),
    appliedTags: withState([], forum.availableTags, "Open"),
    embeds: card.embeds,
    files: cover ? [{ attachment: cover, name: COVER }] : [],
    components: [demoRow(userId)],
    allowedMentions: NO_PINGS,
  });
  const thread = await forum.threads.fetch(message.channelId);
  if (strip) {
    const all = new EmbedBuilder().setColor(card.embeds[0].data.color).setImage("attachment://items.png");
    await hook
      .send({ username: "Tom", threadId: thread.id, embeds: [all], files: [{ attachment: strip, name: "items.png" }], allowedMentions: NO_PINGS })
      .catch((error) => console.error("Demo: could not post the item pictures:", error.message));
  }
  await thread.members.add(userId).catch((error) => console.error("Demo: could not add the requester:", error.message));
  return thread;
}

const COVER = "cover.png";
// Points the picture at the uploaded file again, so it stays on the card after an edit.
const keepImage = (embed) => {
  const name = embed.data.image?.url?.split("?")[0].split("/").pop();
  if (name) embed.setImage(`attachment://${name}`);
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
  await thread.setAppliedTags(withState(thread.appliedTags, thread.parent.availableTags, state));
}

const demoThread = (interaction) => (interaction.channel?.isThread?.() && interaction.channel.parentId === demoForumId() ? interaction.channel : null);
const NOT_DEMO = { content: "This demo request is not in the demo.", flags };

// --- buttons: request:demohelp / request:demodone / request:democlose ---
export async function handleDemoButton(interaction) {
  const [, action, requesterId] = interaction.customId.split(":");
  const thread = demoThread(interaction);
  if (!thread) return interaction.reply(NOT_DEMO);
  const doneTag = thread.parent.availableTags.find((t) => t.name === "Done")?.id;
  if (doneTag && thread.appliedTags.includes(doneTag)) return interaction.reply({ content: "This one is already done.", flags });

  if (action === "demohelp") {
    if (interaction.user.id === requesterId) return interaction.reply({ content: "That's your own request 😄", flags });
    const embed = keepImage(EmbedBuilder.from(interaction.message.embeds[0]));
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
  if (action === "demodone") {
    const hint = helpersOf(interaction.message.embeds[0].description ?? "").filter((id) => id !== requesterId).slice(0, 10);
    const select = new UserSelectMenuBuilder().setCustomId(`request:demopick:${requesterId}`).setPlaceholder("Who helped?").setMinValues(1).setMaxValues(10);
    if (hint.length) select.setDefaultUsers(hint);
    const close = new ButtonBuilder().setCustomId(`request:democlose:${requesterId}`).setLabel("Nobody helped, just close").setEmoji("✅").setStyle(ButtonStyle.Secondary);
    return interaction.reply({
      content: "Who helped you? (Demo: nothing is counted for the leaderboard.)",
      components: [new ActionRowBuilder().addComponents(select), new ActionRowBuilder().addComponents(close)],
      flags,
    });
  }
  if (action === "democlose") return finishDemo(interaction, thread, requesterId, []);
}

// --- select: request:demopick ---
export async function handleDemoSelect(interaction) {
  const requesterId = interaction.customId.split(":")[2];
  const thread = demoThread(interaction);
  if (!thread) return interaction.reply(NOT_DEMO);
  if (!canClose(interaction, requesterId)) return interaction.reply({ content: "Only the person asking (or staff) can do this.", flags });
  const helpers = [...interaction.users.values()].filter((u) => !u.bot && u.id !== requesterId).map((u) => u.id);
  if (!helpers.length) return interaction.reply({ content: "Pick at least one helper (not yourself, no bots).", flags });
  return finishDemo(interaction, thread, requesterId, helpers);
}

async function finishDemo(interaction, thread, requesterId, helpers) {
  const hook = await getTomHook(thread.parent);
  const starter = await thread.messages.fetch(thread.id).catch(() => null);
  if (!starter?.embeds[0]) return interaction.update({ content: "I can't find the request card any more.", components: [] });
  if (isCompletedTitle(starter.embeds[0].title)) return interaction.update({ content: "This one is already done.", components: [] });
  const embed = keepImage(EmbedBuilder.from(starter.embeds[0])).setTitle("✅ Completed").setColor(DONE_COLOR);
  if (helpers.length) embed.setDescription(`${embed.data.description}\n**Thanks to:** ${helpers.map((id) => `<@${id}>`).join(", ")}`.slice(0, 4096));
  await hook.editMessage(starter.id, { threadId: thread.id, embeds: [embed], components: [], allowedMentions: NO_PINGS });
  await interaction.update({ content: "Done, thank you! (Demo: nothing was counted.)", components: [] });
  if (thread.archived) await thread.setArchived(false).catch(() => null);
  await setState(thread, "Done");
  await say(thread, helpers.length ? `Completed, thanks to ${helpers.map((id) => `<@${id}>`).join(", ")} 🤎` : "Completed 🤎");
  await thread.setLocked(true).catch(() => null);
  await thread.setArchived(true).catch(() => null);
}
