// The public request forum: every request is a post with one card and one picture (the forum list shows just the middle item, see renderForumStrip).
// Members cannot write posts themselves; the button in the pinned guide is the way in.
// Setup (at start): data/request-demo.json = { "guildId", "name", "viewers": [user ids] }; the ids are kept in data/request-demo.channel.json.
// The button ids still start with "demo", so posts from the test phase keep working.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, EmbedBuilder, MessageFlags, PermissionFlagsBits, SnowflakeUtil, ThreadAutoArchiveDuration, UserSelectMenuBuilder } from "discord.js";
import { renderForumStrip } from "./itemCatalog.js";
import { creditRequest, getRequest, recordRequest } from "./supplyDonations.js";
import { getTomHook } from "./tomWebhook.js";

const dataDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data");
const specPath = path.join(dataDir, "request-demo.json");
const statePath = path.join(dataDir, "request-demo.channel.json");
const DONE_COLOR = 0x57f287;
const NO_PINGS = { parse: [] };
const flags = MessageFlags.Ephemeral;

export const STATE_TAGS = [
  { name: "Open", emoji: { name: "🧺" } },
  { name: "Helping", emoji: { name: "🙋" } },
  { name: "Done", emoji: { name: "✅" } },
];
const STATE_NAMES = STATE_TAGS.map((t) => t.name);
const GUIDE_TAG = { name: "Start here", emoji: { name: "👉" }, moderated: true };
const GUIDE_VERSION = 4; // raise it to update the pinned guide at the next start
const GUIDE_TITLE = "👉 TAP HERE to request items";
const topicFor = (guideId) => `**Need items?** Tap here: <#${guideId}>
**Want to help?** Open a request and press **I can help**.`;

// --- pure helpers (tested in scripts/smoke-test.js) ---
// "Apple x1, Cabbage x1, Bread x1", at most 100 characters (Discord's limit for a thread name).
export function requestTitle(items) {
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
export const requestForumId = () => read().channelId ?? null;

// Title of a finished card.
export const isCompletedTitle = (title) => String(title ?? "").includes("Completed");

// --- setup: creates the forum once, private until it is opened by hand (idempotent) ---
export async function setupRequestForum(guild) {
  if (!fs.existsSync(specPath)) return;
  const spec = JSON.parse(fs.readFileSync(specPath, "utf8"));
  if (spec.guildId && spec.guildId !== guild.id) return;
  const channels = await guild.channels.fetch();
  let forum = channels.get(read().channelId) ?? channels.find((c) => c?.type === ChannelType.GuildForum && c.name === spec.name);
  if (!forum) {
    forum = await guild.channels.create({
      name: spec.name,
      type: ChannelType.GuildForum,
      availableTags: STATE_TAGS,
      permissionOverwrites: [
        { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages] }, // only the bot makes posts
        {
          id: guild.client.user.id,
          allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.SendMessagesInThreads, PermissionFlagsBits.CreatePublicThreads, PermissionFlagsBits.ManageThreads, PermissionFlagsBits.ManageWebhooks, PermissionFlagsBits.EmbedLinks, PermissionFlagsBits.AttachFiles],
        },
        ...(spec.viewers ?? []).map((id) => ({ id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.SendMessagesInThreads] })),
      ],
      reason: "Request forum",
    });
    console.log(`Created the request forum ${forum.id}.`);
  }
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(statePath, JSON.stringify({ ...read(), channelId: forum.id }));
  const missing = [GUIDE_TAG, ...STATE_TAGS].filter((tag) => !forum.availableTags.some((t) => t.name === tag.name));
  if (missing.length) forum = await forum.setAvailableTags([...forum.availableTags, ...missing], "Request tags");
  await updateGuide(forum);
}

const askButton = (label, style) => new ButtonBuilder().setCustomId("request:demoask").setLabel(label).setEmoji("🧺").setStyle(style);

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
        "",
        "**🏆 Help others and win a BEM set!**",
        "• Open a request and press **I can help**, then send the items",
        "• The person asking presses **Completed** and picks who helped",
        "• Every request you help with is **1 point**, no matter how many items you send",
        "• Most points from Monday to Sunday (Sydney time) wins a **BEM set**: 89 barn expansion materials!",
        "",
        "Every Monday I announce the winner, and everyone starts again at 0.",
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

// The pinned "how to request" post with the button that opens the picker: posted once, edited when GUIDE_VERSION changes.
async function updateGuide(forum) {
  const state = read();
  const old = state.guideThreadId ? await forum.threads.fetch(state.guideThreadId).catch(() => null) : null;
  if (old && state.guideVersion === GUIDE_VERSION) return;
  const tomFile = path.join(dataDir, "tom-full.png");
  const tag = forum.availableTags.find((t) => t.name === GUIDE_TAG.name)?.id;
  const hook = await getTomHook(forum);
  const payload = guidePayload(fs.existsSync(tomFile) ? tomFile : null);
  let thread = old;
  if (old) {
    if (old.archived) await old.setArchived(false);
    await hook.editMessage(old.id, { threadId: old.id, ...payload, attachments: [] }); // edited, so nobody is notified again
  } else {
    const message = await hook.send({ username: "Tom", threadName: GUIDE_TITLE, appliedTags: tag ? [tag] : [], ...payload });
    thread = await forum.threads.fetch(message.channelId);
    await thread.pin().catch((error) => console.error("Requests: could not pin the guide:", error.message));
  }
  await forum.setTopic(topicFor(thread.id));
  // Members cannot write posts themselves, so the button is the only way in.
  await forum.permissionOverwrites.edit(forum.guild.roles.everyone, { SendMessages: false });
  fs.writeFileSync(statePath, JSON.stringify({ channelId: forum.id, guideThreadId: thread.id, guideVersion: GUIDE_VERSION }));
  console.log(`Request guide ${thread.id} is up to date.`);
}

// --- posting ---
const cardRow = (userId) =>
  new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`request:demohelp:${userId}`).setLabel("I can help").setEmoji("🙋").setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(`request:demodone:${userId}`).setLabel("Completed").setEmoji("✅").setStyle(ButtonStyle.Secondary)
  );

// card: the payload of buildCard() (embed without picture). Returns the thread.
export async function postRequest(client, userId, items, card) {
  const forum = await client.channels.fetch(requestForumId() ?? "0").catch(() => null);
  if (!forum) throw new Error("The request forum is not set up.");
  const hook = await getTomHook(forum);
  const picture = await renderForumStrip(items);
  if (picture) card.embeds[0].setImage("attachment://items.png");
  const message = await hook.send({
    username: "Tom",
    threadName: requestTitle(items),
    appliedTags: withState([], forum.availableTags, "Open"),
    embeds: card.embeds,
    files: picture ? [{ attachment: picture, name: "items.png" }] : [],
    components: [cardRow(userId)],
    allowedMentions: NO_PINGS,
  });
  const thread = await forum.threads.fetch(message.channelId);
  recordRequest(thread.id, userId, items.reduce((sum, i) => sum + i.amount, 0));
  await thread.setAutoArchiveDuration(ThreadAutoArchiveDuration.OneWeek).catch(() => null);
  await thread.members.add(userId).catch((error) => console.error("Requests: could not add the requester:", error.message));
  return thread;
}

// A message by staff opens a completed post again, so it shows up in the channel list. It is closed once nobody has written for a while.
const QUIET_MS = 10 * 60 * 1000;
export function shouldClose(thread, doneTagId, now = Date.now()) {
  if (!doneTagId || thread.archived || !thread.appliedTags.includes(doneTagId)) return false;
  return now - SnowflakeUtil.timestampFrom(thread.lastMessageId ?? thread.id) >= QUIET_MS;
}
export async function closeCompleted(client) {
  const forum = await client.channels.fetch(requestForumId() ?? "0").catch(() => null);
  if (!forum) return;
  const doneTagId = forum.availableTags.find((t) => t.name === "Done")?.id;
  const { threads } = await forum.threads.fetchActive();
  for (const thread of threads.values()) {
    if (thread.parentId === forum.id && shouldClose(thread, doneTagId)) await thread.setArchived(true, "Request completed");
  }
}

// A post by Tom in the forum (weekly winners).
export async function postInForum(client, title, payload) {
  const forum = await client.channels.fetch(requestForumId() ?? "0").catch(() => null);
  if (!forum) throw new Error("The request forum is not set up.");
  const hook = await getTomHook(forum);
  return hook.send({ username: "Tom", threadName: title, allowedMentions: NO_PINGS, ...payload });
}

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

const requestThread = (interaction) => (interaction.channel?.isThread?.() && interaction.channel.parentId === requestForumId() ? interaction.channel : null);
const NOT_HERE = { content: "This request is no longer active.", flags };

// --- buttons: request:demohelp / request:demodone / request:democlose ---
export async function handleForumButton(interaction) {
  const [, action, requesterId] = interaction.customId.split(":");
  const thread = requestThread(interaction);
  if (!thread) return interaction.reply(NOT_HERE);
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
    if (thread.archived) await thread.setArchived(false).catch(() => null);
    await interaction.update({ embeds: [embed.setDescription(lines.join("\n").slice(0, 4096))], allowedMentions: NO_PINGS });
    await thread.members.add(interaction.user.id).catch(() => null);
    await setState(thread, "Helping");
    await say(thread, `<@${requesterId}> ${mention} can help you out 🙋`, [requesterId]);
    return;
  }

  if (!canClose(interaction, requesterId)) return interaction.reply({ content: "Only the person asking (or staff) can mark this as completed.", flags });
  if (action === "demodone") {
    const hint = helpersOf(interaction.message.embeds[0].description ?? "").filter((id) => id !== requesterId).slice(0, 10);
    const select = new UserSelectMenuBuilder().setCustomId(`request:demopick:${requesterId}`).setPlaceholder("Who helped?").setMinValues(1).setMaxValues(10);
    if (hint.length) select.setDefaultUsers(hint);
    const close = new ButtonBuilder().setCustomId(`request:democlose:${requesterId}`).setLabel("Nobody helped, just close").setEmoji("✅").setStyle(ButtonStyle.Secondary);
    return interaction.reply({
      content: "Who helped you? Pick everyone who delivered. Each of them gets 1 point for this week's leaderboard.",
      components: [new ActionRowBuilder().addComponents(select), new ActionRowBuilder().addComponents(close)],
      flags,
    });
  }
  if (action === "democlose") return finishRequest(interaction, thread, requesterId, []);
}

// --- select: request:demopick ---
export async function handleForumSelect(interaction) {
  const requesterId = interaction.customId.split(":")[2];
  const thread = requestThread(interaction);
  if (!thread) return interaction.reply(NOT_HERE);
  if (!canClose(interaction, requesterId)) return interaction.reply({ content: "Only the person asking (or staff) can do this.", flags });
  const helpers = [...interaction.users.values()].filter((u) => !u.bot && u.id !== requesterId).map((u) => u.id);
  if (!helpers.length) return interaction.reply({ content: "Pick at least one helper (not yourself, no bots).", flags });
  return finishRequest(interaction, thread, requesterId, helpers);
}

async function finishRequest(interaction, thread, requesterId, helpers) {
  const hook = await getTomHook(thread.parent);
  const starter = await thread.messages.fetch(thread.id).catch(() => null);
  if (!starter?.embeds[0]) return interaction.update({ content: "I can't find the request card any more.", components: [] });
  if (isCompletedTitle(starter.embeds[0].title)) return interaction.update({ content: "This one is already done.", components: [] });
  if (!creditRequest(thread.id, requesterId, getRequest(thread.id)?.total ?? 0, helpers)) return interaction.update({ content: "This one is already done.", components: [] });
  if (thread.archived) await thread.setArchived(false).catch(() => null);
  const embed = keepImage(EmbedBuilder.from(starter.embeds[0])).setTitle("✅ Completed").setColor(DONE_COLOR);
  if (helpers.length) embed.setDescription(`${embed.data.description}\n**Thanks to:** ${helpers.map((id) => `<@${id}>`).join(", ")}`.slice(0, 4096));
  await hook.editMessage(starter.id, { threadId: thread.id, embeds: [embed], components: [], allowedMentions: NO_PINGS });
  await interaction.update({ content: helpers.length ? "Done, thank you! Your helpers got their points." : "Closed.", components: [] });
  await setState(thread, "Done");
  await say(thread, helpers.length ? `Completed, thanks to ${helpers.map((id) => `<@${id}>`).join(", ")} 🤎` : "Completed 🤎");
  await thread.setLocked(true).catch(() => null);
  await thread.setArchived(true).catch(() => null);
}
