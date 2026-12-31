// Word chain: every word starts with the last letter of the word before. Any mistake starts the chain again.
// data/wordChain.json: { started, letter, lastUser, words: [{ word, userId, id }], high, beaten, points: { user id: n },
//   shame: { user id: n }, extra: [words added by staff], broken: { id, word, userId, before } }
//   id: the member's message. broken.before: the chain before the last mistake, so staff can bring it back.
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, PermissionFlagsBits } from "discord.js";
import { PANEL_COLOR } from "../config/theme.js";
import { teacherWebhook } from "./academy.js";
import { ITEMS } from "./itemCatalog.js";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const filePath = path.join(root, "data", "wordChain.json");
const CHANNEL_ID = "1545610089174401024";
const OLD_BOT_ID = "1222301436054999181"; // the game waits until this bot can no longer write in the channel
const NO_PINGS = { parse: [] };

const plain = (text) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const DICTIONARY = new Set(zlib.gunzipSync(fs.readFileSync(path.join(root, "config", "words.txt.gz"))).toString().split("\n"));
// Words from item names ("Bacon and eggs": bacon, eggs), with a simple singular and plural.
const FARM_WORDS = new Set(
  ITEMS.flatMap(({ name }) => plain(name).split(/[^a-z]+/))
    .filter((word) => word.length > 2 && !["and", "with", "the", "for"].includes(word))
    .flatMap((word) => [word, `${word}s`, word.replace(/s$/, "")]),
);

// --- pure parts (tested in scripts/smoke-test.js) ---
export const newState = () => ({ started: false, letter: "l", lastUser: null, words: [], high: 72, beaten: false, points: {}, shame: {}, extra: [], broken: null });

// The word in a message, or null for anything that is not a single word (chat, links, emojis).
export function wordIn(content) {
  const text = plain(String(content ?? "").trim()).replace(/^[^a-z0-9<:]+|[^a-z0-9>:]+$/g, "").replace(/['’]/g, "");
  return /^[a-z]{2,45}$/.test(text) ? text : null;
}
export const isFarmWord = (word) => FARM_WORDS.has(word);
const isWord = (state, word) => DICTIONARY.has(word) || FARM_WORDS.has(word) || state.extra.includes(word);

// Plays a word and changes the state. Returns { ok, farm, record } or { ok: false, reason: a key of SHAME, length, unknown }.
export function play(state, { word, userId, id }) {
  const unknown = !isWord(state, word);
  const reason =
    state.lastUser === userId ? "twice"
    : state.letter && word[0] !== state.letter ? "letter"
    : unknown ? "unknown"
    : state.words.some((w) => w.word === word) ? "used"
    : null;
  if (reason) {
    const length = state.words.length;
    const { words, letter, lastUser, beaten } = state;
    state.broken = { id, word, userId, before: { words, letter, lastUser, beaten } };
    state.shame[userId] = (state.shame[userId] ?? 0) + 1;
    Object.assign(state, { words: [], lastUser: null, beaten: false });
    return { ok: false, reason, length, unknown: reason === "unknown" };
  }
  const farm = isFarmWord(word);
  state.words.push({ word, userId, id });
  Object.assign(state, { letter: word.at(-1), lastUser: userId });
  state.points[userId] = (state.points[userId] ?? 0) + (farm ? 2 : 1);
  const record = state.words.length > state.high && !state.beaten;
  if (record) state.beaten = true;
  state.high = Math.max(state.high, state.words.length);
  return { ok: true, farm, record };
}

// Staff: the word is real after all. Brings the chain back if that word caused the last mistake.
export function accept(state, word, id = null) {
  if (!isWord(state, word)) state.extra.push(word);
  const { broken } = state;
  if (!id || broken?.id !== id || broken.word !== word) return false;
  Object.assign(state, broken.before, { broken: null });
  if (state.shame[broken.userId] > 1) state.shame[broken.userId]--;
  else delete state.shame[broken.userId];
  return play(state, { word, userId: broken.userId, id }).ok;
}

const bold = (word) => `**${word[0].toUpperCase()}${word.slice(1)}**`;
const SHAME = {
  used: (who, word) => `${bold(word)} was already used. Were you listening in class, ${who}?`,
  unknown: (who, word) => `${bold(word)} isn't a word, ${who}. See me after class.`,
  twice: (who) => `${who}, let the other students have a turn.`,
  letter: (who, word, letter) => `We needed a word with **${letter.toUpperCase()}**, ${who}. Back to kindergarten!`,
};
export const editShame = ({ userId, word, letter }) =>
  `🔔 **Shame!** <@${userId}>, you can't edit your word, that's cheating! It said ${bold(word)} before, and that's what counts.\nThe next word starts with **${letter.toUpperCase()}**.`;
const TITLES = ["🔔 Shame! 🔔", "🚨 Chain breaker! 🚨", "💔 And it's gone…", "🐰 The bunnies are judging you", "🍞 That one got burnt"];
export function buildBreak(state, { userId, reason, length, unknown, id, word }, pick = Math.random()) {
  const embed = new EmbedBuilder()
    .setTitle(TITLES[Math.floor(pick * TITLES.length)])
    .setDescription(`${SHAME[reason](`<@${userId}>`, word, state.letter)}\nThe chain ended at **${length} ${length === 1 ? "word" : "words"}**.\n\n**Start again with a word beginning with ${state.letter.toUpperCase()}.** High score: **${state.high}**`)
    .setColor(0xed4245);
  const components = unknown
    ? [new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(`wordchain:real:${id}:${word}`).setLabel("It's a real word (staff)").setStyle(ButtonStyle.Secondary))]
    : [];
  return { embeds: [embed], components, allowedMentions: NO_PINGS };
}

const ranking = (counts, unit) =>
  Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([id, n], i) => `${i + 1}. <@${id}> · ${n} ${n === 1 ? unit : `${unit}s`}`).join("\n");
export function buildScores(state) {
  const embed = new EmbedBuilder()
    .setTitle("🧩 Word Chain")
    .setDescription(`Chain: **${state.words.length}** · High score: **${state.high}**\nNext word starts with **${state.letter.toUpperCase()}**`)
    .addFields(
      { name: "🏆 Top players", value: ranking(state.points, "point") || "Nobody yet" },
      { name: "🔔 Hall of shame", value: ranking(state.shame, "time") || "Nobody yet 🐰" },
    )
    .setColor(PANEL_COLOR);
  return { embeds: [embed], allowedMentions: NO_PINGS };
}

export const buildIntro = (state) => ({
  embeds: [
    new EmbedBuilder()
      .setTitle("🧩 Word Chain")
      .setDescription(
        [
          "Send one word that starts with the last letter of the word before.",
          "",
          "**These break the chain:**",
          "• going twice in a row",
          "• the wrong first letter",
          "• a word that was already used",
          "• a word that doesn't exist",
          "",
          "No editing your word! I'll tell everyone what it was 👀",
          "Hay Day words get a 🐰 and 2 points instead of 1. Messages with more than one word don't count, so you can still chat.",
          "",
          `High score to beat: **${state.high}**\nFirst word starts with **${state.letter.toUpperCase()}**. Use \`/wordchain scores\` to see who's winning.`,
        ].join("\n"),
      )
      .setColor(PANEL_COLOR),
  ],
  allowedMentions: NO_PINGS,
});

// --- state: every read and change is synchronous, so quick messages cannot overwrite each other ---
export const load = () => ({ ...newState(), ...(fs.existsSync(filePath) ? JSON.parse(fs.readFileSync(filePath, "utf8")) : {}) });
export function change(edit) {
  const state = load();
  const result = edit(state);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(`${filePath}.tmp`, JSON.stringify(state));
  fs.renameSync(`${filePath}.tmp`, filePath);
  return result;
}

// --- Discord ---
// The Teacher runs the game. If the webhook fails, the bot posts itself, so the game never stops.
let teacher = null;
export async function say(channel, payload) {
  try {
    teacher ??= await teacherWebhook(channel.guild, channel);
    return await teacher.hook.send({ ...payload, ...teacher.as });
  } catch (error) {
    teacher = null;
    console.error("Word chain: could not post as the Teacher:", error.message);
    return channel.send(payload);
  }
}

async function oldBotWrites(channel) {
  try {
    const member = await channel.guild.members.fetch({ user: OLD_BOT_ID, force: true });
    return channel.permissionsFor(member).has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages]);
  } catch (error) {
    return error.code !== 10007; // 10007: no longer on the server
  }
}

// Starts the game as soon as the old bot is gone. Called at the start, when a member leaves and when the channel changes.
export async function startWordChain(guild) {
  const channel = guild.channels.cache.get(CHANNEL_ID);
  if (!channel || load().started || (await oldBotWrites(channel))) return;
  if (!change((state) => !state.started && (state.started = true))) return;
  await say(channel, buildIntro(load()));
  console.log("Word chain started.");
}
export const handleWordChainLeave = (member) => member.id === OLD_BOT_ID && tryStart(member.guild);
export const handleWordChainChannel = (channel) => channel.id === CHANNEL_ID && tryStart(channel.guild);
const tryStart = (guild) => startWordChain(guild).catch((error) => console.error("Word chain start failed:", error.message));

export async function handleWordChainMessage(message) {
  if (message.channelId !== CHANNEL_ID || message.author.bot || message.webhookId) return;
  const word = wordIn(message.content);
  if (!word || !load().started) return;
  try {
    const turn = { word, userId: message.author.id, id: message.id };
    const { state, result } = change((state) => ({ state, result: play(state, turn) }));
    if (result.ok) {
      await message.react(result.farm ? "🐰" : "✅");
      if (result.record) await say(message.channel, { content: `🎉 **New high score!** The chain is at **${state.words.length}** now, keep going!`, allowedMentions: NO_PINGS });
      return;
    }
    await message.react("❌").catch(() => null);
    await say(message.channel, buildBreak(state, { ...turn, ...result }));
  } catch (error) {
    console.error("Word chain failed:", error.message);
  }
}

// An edited word: the chain keeps the original, and everyone sees it.
export async function handleWordChainEdit(message) {
  if (message.channelId !== CHANNEL_ID) return;
  try {
    const now = wordIn(message.content);
    const original = change((state) => {
      const entry = state.words.find((w) => w.id === message.id) ?? (state.broken?.id === message.id ? state.broken : null);
      if (!entry || entry.edited || entry.word === now || message.content == null) return null;
      entry.edited = true;
      state.shame[entry.userId] = (state.shame[entry.userId] ?? 0) + 1;
      return { ...entry, letter: state.letter };
    });
    if (!original) return;
    await say(message.channel, {
      content: editShame(original),
      allowedMentions: NO_PINGS,
    });
  } catch (error) {
    console.error("Word chain edit failed:", error.message);
  }
}

// If the newest word is deleted, the others still need to know it.
export async function handleWordChainDelete(message) {
  if (message.channelId !== CHANNEL_ID) return;
  try {
    const state = load();
    const last = state.words.at(-1);
    if (!state.started || last?.id !== message.id) return;
    await say(message.channel, { content: `👀 The last word was deleted. It was **${last.word}**, so the next word starts with **${state.letter.toUpperCase()}**.`, allowedMentions: NO_PINGS });
  } catch (error) {
    console.error("Word chain delete failed:", error.message);
  }
}
