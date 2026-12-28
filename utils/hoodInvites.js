// Invitations to ButterBunnies: a private ticket with a personal message and three buttons, and one staff list of the answers.
// data/hoodInvites.json: { listMessageId, invites: { user id: { name, channelId, answer, at } } }
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, escapeMarkdown } from "discord.js";
import { PANEL_COLOR } from "../config/theme.js";
import { splitNickname } from "./farmName.js";

const filePath = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data", "hoodInvites.json");
const LIST_CHANNEL_ID = "1583268370483253371"; // private channel
const NO_PINGS = { parse: [] };

const load = () => (fs.existsSync(filePath) ? JSON.parse(fs.readFileSync(filePath, "utf8")) : { listMessageId: null, invites: {} });
function save(data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(`${filePath}.tmp`, JSON.stringify(data, null, 1));
  fs.renameSync(`${filePath}.tmp`, filePath);
}
function change(edit) {
  const data = load();
  edit(data);
  save(data);
  return data;
}
export const getInvite = (userId) => load().invites[userId] ?? null;
export const addInvite = (userId, invite) => change((d) => (d.invites[userId] = { answer: null, at: Date.now(), ...invite }));
export const setAnswer = (userId, answer) => change((d) => d.invites[userId] && Object.assign(d.invites[userId], { answer, at: Date.now() }));

const INVITE_TEXT = [
  "We're so glad to see Bunny Bakers growing, and we're finally ready to start moving people over to our next level hood, ButterBunnies. I'd love for you to be one of them!",
  "Just so you know, we're in the Novice League right now and not in Champions anymore. That's only because I had to remake the hood: the name didn't match our other ones, and I wanted it to be perfect before bringing anyone over. I'd already won trophies in there all on my own, so I know we'll be back up quickly. Champions is only about 3 derbies away!",
  "It's more for people who know their way around a derby, so not really a beginner hood. We wait 14 hours before taking tasks, so we can stack if we want to, or fill the board with easy ones and grab those.",
  "Would you want to join me? No pressure at all, if you're happy where you are, that's totally fine! And if you have any questions, just ask me here.",
];

export function buildInvite(userId, displayName, ...rows) {
  const name = escapeMarkdown(splitNickname(displayName).name || displayName);
  const button = (answer, label, emoji, style) => new ButtonBuilder().setCustomId(`butterinvite:${answer}:${userId}`).setLabel(label).setEmoji(emoji).setStyle(style);
  return {
    content: `<@${userId}>, you have a message from Bunny! 💌`,
    embeds: [new EmbedBuilder().setColor(PANEL_COLOR).setDescription([`Hey ${name}! 🧈`, ...INVITE_TEXT].join("\n\n"))],
    components: [
      new ActionRowBuilder().addComponents(
        button("yes", "I'm in!", "🧈", ButtonStyle.Success),
        button("no", "Not this time", "🥛", ButtonStyle.Secondary),
        button("ask", "I have a question", "💬", ButtonStyle.Primary)
      ),
      ...rows,
    ],
    allowedMentions: { parse: [], users: [userId] },
  };
}

export const ANSWERS = {
  yes: "Yay, welcome to ButterBunnies! 🧈 Here's our tag. If a derby is running, please finish your tasks first. Tell us here when you've moved, then we'll change your role on the server.",
  no: "That's totally fine, thank you for telling us! 🩷 Nothing changes for you.",
  ask: "Of course! Just write your question here and we'll answer as soon as we can. You can still press one of the other buttons afterwards.",
};

// isOpen: whether the ticket channel still exists.
export function buildList(invites, isOpen = () => true) {
  const all = Object.entries(invites);
  const group = (title, answer) => {
    const list = all.filter(([, i]) => i.answer === answer);
    return list.length ? [`**${title}** (${list.length})\n${list.map(([, i]) => `${escapeMarkdown(i.name)} · ${isOpen(i.channelId) ? `<#${i.channelId}>` : "ticket closed"}`).join("\n")}`] : [];
  };
  const text = [...group("🧈 I'm in!", "yes"), ...group("🥛 Not this time", "no"), ...group("💬 Has a question", "ask"), ...group("⏳ No answer yet", null)].join("\n\n");
  return { embeds: [new EmbedBuilder().setTitle("ButterBunnies invitations").setColor(PANEL_COLOR).setDescription(text || "Nobody has been invited yet.")], allowedMentions: NO_PINGS };
}

let queue = Promise.resolve();
// One update after the other, so two answers at the same time never post the list twice.
export function refreshList(client) {
  queue = queue.then(async () => {
    const { listMessageId, invites } = load();
    const channel = await client.channels.fetch(LIST_CHANNEL_ID);
    const list = buildList(invites, (id) => channel.guild.channels.cache.has(id));
    const old = listMessageId && (await channel.messages.fetch(listMessageId).catch(() => null));
    if (old) return old.edit(list);
    const message = await channel.send(list);
    change((d) => (d.listMessageId = message.id));
  }).catch((error) => console.error("Invitation list failed:", error.message));
  return queue;
}
