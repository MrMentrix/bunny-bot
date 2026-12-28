// Log of a closed ticket: one post in the log forum with a card, and below it the whole conversation again,
// with the names, pictures, cards and files of the ticket (sent through a webhook of the bot).
// Without the forum the card goes to the old log channel, with the conversation in a thread under it.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, SnowflakeUtil, ThreadAutoArchiveDuration, escapeMarkdown } from "discord.js";
import { BRAND_COLOR } from "../config/theme.js";
import { TICKET_TYPES } from "../config/ticketTypes.js";

const assetsDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "assets");
const HOOK_NAME = "Ticket log";
const NO_PINGS = { parse: [] };
const MAX_TEXT = 1900;
const GROUP_MS = 10 * 60 * 1000; // messages of one person within this time are shown together

// Look of the card per ticket type. picture: file in assets/, the bunny on the right side of the card.
const LOOKS = {
  application: { title: "🏡 Application closed", color: 0xfea5d1, picture: "application-bunny.png" },
  guest: { title: "🐇 Guest application closed", color: 0x9bd8a5, picture: "welcome-bunny.png" },
  "support-services": { title: "💬 Support ticket closed", color: 0x8ec5ff, picture: "support-bunny.png" },
  "join-our-staff": { title: "⭐ Staff application closed", color: 0xffd166, picture: "staff-bunny.png" },
  violation: { title: "⚠️ Violation ticket closed", color: 0xf28b82, picture: "rules-bunny.png" },
  invite: { title: "💌 Invitation closed", color: 0xf6d77a, picture: "welcome-bunny.png" },
  giveaway: { title: "🎁 Giveaway ticket closed", color: 0xc9a7ff, picture: "giveaway-bunny.png" },
};

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
export function openFor(ms) {
  const minutes = Math.max(1, Math.round(ms / 60000));
  if (minutes < 60) return plural(minutes, "minute");
  if (minutes < 1440) return plural(Math.round(minutes / 60), "hour");
  return plural(Math.round(minutes / 1440), "day");
}

// A mention, or just the name if the account is unknown (old logs).
const person = (id, name) => (id ? `<@${id}>` : escapeMarkdown(name ?? "Unknown member"));

export function buildLogCard({ typeKey, typeLabel, creator, creatorId, creatorName, closedById, closedByName, claimedBy, openedAt, closedAt = Date.now(), messages = 0 }) {
  const look = LOOKS[typeKey] ?? { title: "Ticket closed", color: BRAND_COLOR };
  const stamp = (ms) => `<t:${Math.floor(ms / 1000)}:d>`;
  const embed = new EmbedBuilder()
    .setTitle(look.title)
    .setColor(look.color)
    .setDescription(
      [
        `**Member:** ${person(creatorId, creatorName)}`,
        `**Ticket:** ${typeLabel}`,
        ...(claimedBy ? [`**Taken care of by:** <@${claimedBy}>`] : []),
        `**Closed by:** ${person(closedById, closedByName)}`,
        `**Open:** ${stamp(openedAt)} to ${stamp(closedAt)} (${openFor(closedAt - openedAt)})`,
        `**Messages:** ${messages}`,
      ].join("\n")
    )
    .setAuthor({ name: creatorName ?? "Unknown member", ...(creator ? { iconURL: creator.displayAvatarURL({ extension: "png", size: 128 }) } : {}) });
  if (look.picture) embed.setThumbnail(`attachment://${look.picture}`);
  return embed;
}

export const cardFiles = (typeKey) => (LOOKS[typeKey]?.picture ? [{ attachment: path.join(assetsDir, LOOKS[typeKey].picture), name: LOOKS[typeKey].picture }] : []);

// All messages of the ticket, oldest first. `beforeId`: leaves out the "Closing ticket..." message.
export async function fetchConversation(channel, beforeId) {
  const all = [];
  let before = beforeId;
  for (;;) {
    const batch = await channel.messages.fetch({ limit: 100, ...(before ? { before } : {}) });
    all.push(...batch.values());
    if (batch.size < 100) break;
    before = batch.last().id;
  }
  return all.reverse().filter((m) => !m.system);
}

// Messages written by people: the automatic ones of the bot are shown in the log, but not counted.
export const countWritten = (messages) => messages.filter((m) => !m.author.bot && !m.webhookId).length;

export function splitText(text, max = MAX_TEXT) {
  const parts = [];
  let rest = text;
  while (rest.length > max) {
    const cut = rest.lastIndexOf("\n", max) > max / 2 ? rest.lastIndexOf("\n", max) : max;
    parts.push(rest.slice(0, cut));
    rest = rest.slice(cut).replace(/^\n/, "");
  }
  if (rest) parts.push(rest);
  return parts;
}

// Pictures inside cards point at files of the ticket channel, which is deleted afterwards, so only the text of a card is kept.
const plainEmbed = (embed) => {
  const { title, description, fields, color, author, footer } = embed.data ?? embed;
  const copy = { title, description, fields, color, author: author && { name: author.name }, footer: footer && { text: footer.text } };
  return title || description || fields?.length ? copy : null;
};

// Turns the messages into webhook posts: [{ username, avatarURL, content, embeds, files }]
export function toPosts(messages) {
  const posts = [];
  let last = null;
  for (const m of messages) {
    // Discord refuses webhook names that contain its own name or "clyde".
    const username = (m.member?.displayName ?? m.author.displayName ?? m.author.username).replace(/discord|clyde/gi, "…").slice(0, 80) || "Member";
    const text = [m.content, m.messageSnapshots?.first?.()?.content && `*Forwarded:* ${m.messageSnapshots.first().content}`, ...[...(m.stickers?.values() ?? [])].map((s) => `*Sticker: ${s.name}*`)].filter(Boolean).join("\n");
    const embeds = m.embeds.filter((e) => (e.data?.type ?? "rich") === "rich").map(plainEmbed).filter(Boolean);
    const files = [...m.attachments.values()].map((a) => ({ url: a.url, name: a.name }));
    const together = last && last.authorId === m.author.id && last.username === username && m.createdTimestamp - last.at < GROUP_MS;
    if (together && !embeds.length && !files.length && !last.embeds.length && !last.files.length && last.content.length + text.length < MAX_TEXT) {
      last.content += `\n${text}`;
      last.at = m.createdTimestamp;
      continue;
    }
    if (!text && !embeds.length && !files.length) continue;
    const time = together ? "" : `-# <t:${Math.floor(m.createdTimestamp / 1000)}:f>\n`;
    const parts = splitText(text);
    if (!parts.length) parts.push("");
    parts.forEach((part, i) => {
      const end = i === parts.length - 1;
      last = {
        authorId: m.author.id,
        username,
        avatarURL: m.author.displayAvatarURL({ extension: "png", size: 128 }),
        content: `${i === 0 ? time : ""}${part}`.trimEnd(),
        embeds: end ? embeds : [],
        files: end ? files : [],
        at: m.createdTimestamp,
      };
      posts.push(last);
    });
  }
  return posts;
}

async function sendPost(hook, threadId, post) {
  const base = { threadId, username: post.username, avatarURL: post.avatarURL, embeds: post.embeds, allowedMentions: NO_PINGS };
  if (!post.files.length) return hook.send({ ...base, content: post.content });
  try {
    return await hook.send({ ...base, content: post.content, files: post.files.map((f) => ({ attachment: f.url, name: f.name })) });
  } catch (error) {
    console.error("Ticket log: a file could not be saved:", error.message);
    const names = post.files.map((f) => `*File not saved: ${f.name}*`).join("\n");
    return hook.send({ ...base, content: `${post.content}\n${names}`.trim().slice(0, 2000) });
  }
}

const asText = (messages) =>
  messages.map((m) => `[${m.createdAt.toISOString()}] ${m.author.username}: ${[m.content, ...m.embeds.map((e) => JSON.stringify(plainEmbed(e))), ...[...m.attachments.values()].map((a) => a.name)].filter(Boolean).join(" ")}`).join("\n");

// "Anna · Support", at most 100 characters (Discord's limit for a post title).
export function logTitle(name, typeKey) {
  const end = ` · ${TICKET_TYPES[typeKey]?.tag ?? "Ticket"}`;
  return `${[...(name || "Unknown member")].slice(0, 45).join("")}${end}`;
}

async function getLogHook(channel) {
  const hooks = await channel.fetchWebhooks();
  return hooks.find((h) => h.name === HOOK_NAME && h.owner?.id === channel.client.user.id) ?? channel.createWebhook({ name: HOOK_NAME, reason: "Ticket conversations" });
}

async function replay(channel, thread, posts) {
  if (!posts.length) throw new Error("there is nothing to show");
  const hook = await getLogHook(channel);
  for (const post of posts) await sendPost(hook, thread.id, post);
}

const textFile = (text, name) => ({ files: [new AttachmentBuilder(Buffer.from(text, "utf8"), { name })], allowedMentions: NO_PINGS });

// One forum post: card, conversation, archived. `posts`: from toPosts(); `text`: the same as plain text, attached if the conversation cannot be shown.
// `onCreated`: called with the post before the conversation is added.
export async function postToForum(forum, { typeKey, name, embed, posts, text, fileName, onCreated }) {
  const tag = forum.availableTags.find((t) => t.name === TICKET_TYPES[typeKey]?.tag);
  const thread = await forum.threads.create({
    name: logTitle(name, typeKey),
    autoArchiveDuration: ThreadAutoArchiveDuration.OneDay,
    appliedTags: tag ? [tag.id] : [],
    message: { embeds: [embed], files: cardFiles(typeKey), allowedMentions: NO_PINGS },
  });
  onCreated?.(thread);
  if (text) {
    try {
      await replay(forum, thread, posts);
    } catch (error) {
      console.error("Ticket log: the conversation could not be shown, saving it as a file:", error.message);
      await thread.send(textFile(text, fileName));
    }
  }
  await thread.setArchived(true).catch(() => null); // keeps the channel list tidy, it can still be opened and read
  return thread;
}

async function postToChannel(logChannel, { typeKey, name, embed, posts, text, fileName }) {
  const card = await logChannel.send({ embeds: [embed], files: cardFiles(typeKey), allowedMentions: NO_PINGS });
  if (!text) return card;
  try {
    const thread = await card.startThread({ name: `${name}: conversation`.slice(0, 100), autoArchiveDuration: ThreadAutoArchiveDuration.OneDay });
    await replay(logChannel, thread, posts);
    const open = new ButtonBuilder().setLabel("Read the conversation").setEmoji("💬").setStyle(ButtonStyle.Link).setURL(thread.url);
    await card.edit({ components: [new ActionRowBuilder().addComponents(open)] });
    await thread.setArchived(true).catch(() => null);
  } catch (error) {
    console.error("Ticket log: the conversation could not be shown, saving it as a file:", error.message);
    await card.reply(textFile(text, fileName));
  }
  return card;
}

// Posts the log of a ticket and returns { url, messages, creatorName (username) }. Throws if nothing could be saved.
export async function postTicketLog({ forum, logChannel, channel, ticket, typeLabel, closedById, beforeId }) {
  const { guild, client } = channel;
  const creator = await client.users.fetch(ticket.creatorId).catch(() => null);
  const member = await guild.members.fetch(ticket.creatorId).catch(() => null);
  const creatorName = member?.displayName ?? creator?.displayName;
  const messages = await fetchConversation(channel, beforeId);
  const log = () => ({
    typeKey: ticket.type,
    name: creatorName ?? channel.name,
    embed: buildLogCard({
      typeKey: ticket.type,
      typeLabel,
      creator,
      creatorId: ticket.creatorId,
      creatorName,
      closedById,
      claimedBy: ticket.claimedBy,
      openedAt: ticket.createdAt ?? SnowflakeUtil.timestampFrom(channel.id),
      messages: countWritten(messages),
    }),
    posts: toPosts(messages),
    text: asText(messages),
    fileName: `${channel.name}.txt`,
  });
  const saved = { messages: countWritten(messages), creatorName: creator?.username ?? null };
  if (forum) {
    try {
      return { ...saved, url: (await postToForum(forum, log())).url };
    } catch (error) {
      if (!logChannel) throw error;
      console.error("Ticket log: the forum did not work, using the log channel:", error.message);
    }
  }
  return { ...saved, url: (await postToChannel(logChannel, log())).url };
}
