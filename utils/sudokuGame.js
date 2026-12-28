// Hay Day Sudoku: one puzzle a day (new at 00:00 UTC), played on a private board. The post in the channel shows who solved it.
// data/sudoku.json: { post: { date, messageId }, boards: { user id: { board, selected, startedAt } } of today, results: { date: { user id: { name, ms } } } }
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, StringSelectMenuBuilder, escapeMarkdown } from "discord.js";
import { PANEL_COLOR } from "../config/theme.js";
import { drawBoard, ITEMS } from "./sudokuBoard.js";
import { CELLS, cellName, puzzleFor } from "./sudokuPuzzle.js";

const filePath = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data", "sudoku.json");
const CHANNEL_ID = "1565565012611702874";
const DAY = 86400000;
const NO_PINGS = { parse: [] };
const MEDALS = ["🥇", "🥈", "🥉"];

// --- dates and scores (tested in scripts/smoke-test.js) ---
export const dateOf = (ms = Date.now()) => new Date(ms).toISOString().slice(0, 10);
const shift = (date, days) => dateOf(Date.parse(date) + days * DAY);
export const mondayOf = (date) => shift(date, -((new Date(date).getUTCDay() + 6) % 7));
export const duration = (ms) => {
  const s = Math.max(1, Math.round(ms / 1000));
  return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
};
export const ranked = (day = {}) => Object.entries(day).map(([userId, r]) => ({ userId, ...r })).sort((a, b) => a.ms - b.ms);
// Solving it: 1 point, the three fastest get 3, 2 and 1 on top.
export function weekScores(results, monday) {
  const scores = {};
  for (let i = 0; i < 7; i++) {
    ranked(results[shift(monday, i)]).forEach(({ userId, name }, place) => {
      const score = (scores[userId] ??= { userId, name, points: 0, solved: 0 });
      score.points += 1 + Math.max(0, 3 - place);
      score.solved++;
      score.name = name;
    });
  }
  return Object.values(scores).sort((a, b) => b.points - a.points || b.solved - a.solved);
}
// Days in a row; today still counts as open.
export function streakOf(results, userId, today) {
  let date = results[today]?.[userId] ? today : shift(today, -1);
  let n = 0;
  for (; results[date]?.[userId]; date = shift(date, -1)) n++;
  return n;
}

// --- storage ---
let store = null;
const data = () => (store ??= { post: null, boards: {}, results: {}, ...(fs.existsSync(filePath) ? JSON.parse(fs.readFileSync(filePath, "utf8")) : {}) });
function save() {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(`${filePath}.tmp`, JSON.stringify(data()));
  fs.renameSync(`${filePath}.tmp`, filePath);
}
let cached = null;
const puzzle = (date) => (cached?.date === date ? cached : (cached = { date, ...puzzleFor(date) }));

// --- the post in the channel ---
const nameOf = (r) => escapeMarkdown(r.name);
export function buildPost(date, results) {
  const today = ranked(results[date]);
  const text = [
    "One puzzle a day, the same for everyone. Every row, every column and every box needs each of the six items **exactly once**:",
    ITEMS.map((i) => i.emoji).join(" "),
    "",
    "Press **Play** to get your own board. Nobody else can see it, and **your time starts right away**.",
  ];
  const embed = new EmbedBuilder()
    .setTitle("🧩 Hay Day Sudoku")
    .setColor(PANEL_COLOR)
    .setDescription(text.join("\n"))
    .setImage("attachment://sudoku.png")
    .addFields({
      name: today.length ? `Solved today (${today.length})` : "Solved today",
      value: today.length ? [...today.slice(0, 15).map((r, i) => `${MEDALS[i] ?? "✅"} ${nameOf(r)} · ${duration(r.ms)}`), ...(today.length > 15 ? [`and ${today.length - 15} more`] : [])].join("\n") : "Nobody yet. Will you be the first?",
    });
  const before = ranked(results[shift(date, -1)]);
  if (before.length) embed.addFields({ name: "Yesterday's fastest", value: before.slice(0, 3).map((r, i) => `${MEDALS[i]} ${nameOf(r)} · ${duration(r.ms)}`).join("\n") });
  if (mondayOf(date) === date) {
    const scores = weekScores(results, shift(date, -7));
    const winners = scores.filter((s) => s.points === scores[0].points);
    if (winners.length) embed.addFields({ name: "🏆 Last week's winner", value: `${winners.map(nameOf).join(" and ")} with ${winners[0].points} points` });
  }
  return { embeds: [embed], components: [new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId("sudoku:play").setLabel("Play").setEmoji("🧩").setStyle(ButtonStyle.Success))], allowedMentions: NO_PINGS };
}

async function newDay(client, date) {
  const old = data().post;
  const channel = await client.channels.fetch(CHANNEL_ID);
  Object.assign(data(), { post: { date, messageId: null }, boards: {} });
  save(); // before sending, so a restart never posts it twice
  const cover = await drawBoard({ clues: Array(CELLS).fill(0), title: new Date(date).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" }) });
  try {
    const message = await channel.send({ ...buildPost(date, data().results), files: [{ attachment: cover, name: "sudoku.png" }] });
    data().post.messageId = message.id;
  } catch (error) {
    data().post = old;
    throw error;
  } finally {
    save();
  }
  if (old?.messageId) await channel.messages.edit(old.messageId, { components: [] }).catch(() => {});
  console.log(`Posted the sudoku for ${date}.`);
}

async function refreshPost(client) {
  const { post, results } = data();
  if (!post?.messageId) return;
  const channel = await client.channels.fetch(CHANNEL_ID);
  await channel.messages.edit(post.messageId, buildPost(post.date, results));
}

export function startSudoku(client) {
  let busy = false;
  const tick = async () => {
    if (busy || data().post?.date === dateOf()) return;
    busy = true;
    await newDay(client, dateOf()).catch((error) => console.error("Sudoku post failed:", error.message));
    busy = false;
  };
  tick();
  setInterval(tick, 30_000);
}

// --- the private board ---
export function boardRows({ clues, board, selected }) {
  const select = (id, from, to, label) => {
    const cells = Array.from({ length: to - from }, (_, k) => from + k).filter((i) => !clues[i]);
    return new ActionRowBuilder().addComponents(
      new StringSelectMenuBuilder()
        .setCustomId(`sudoku:${id}`)
        .setPlaceholder(label)
        .addOptions(cells.map((i) => ({ label: cellName(i), value: String(i), description: board[i] ? ITEMS[board[i] - 1].name : "empty", default: i === selected })))
    );
  };
  const item = (n) => new ButtonBuilder().setCustomId(`sudoku:put:${n}`).setEmoji(ITEMS[n - 1].emoji).setStyle(ButtonStyle.Primary).setDisabled(selected === null);
  return [
    select("top", 0, CELLS / 2, "Choose a square in rows 1 to 3"),
    select("bottom", CELLS / 2, CELLS, "Choose a square in rows 4 to 6"),
    new ActionRowBuilder().addComponents(item(1), item(2), item(3)),
    new ActionRowBuilder().addComponents(item(4), item(5), item(6), new ButtonBuilder().setCustomId("sudoku:put:0").setLabel("Empty").setStyle(ButtonStyle.Secondary).setDisabled(selected === null || !board[selected])),
  ];
}
// The next empty square after this one, so a whole row can be filled quickly.
export const nextEmpty = (board, from) => {
  for (let k = 1; k <= CELLS; k++) if (!board[(from + k) % CELLS]) return (from + k) % CELLS;
  return from;
};

async function view(game, text) {
  const { clues } = puzzle(dateOf());
  const picture = await drawBoard({ clues, ...game });
  return { content: text, files: [{ attachment: picture, name: "board.png" }], attachments: [], components: boardRows({ clues, ...game }) };
}
const HOW = "Choose a square, then tap what goes in. The pink squares are fixed. You can close this and come back with **Play**, but the clock keeps running.";

// Play: a new board, or the one from before.
export async function play(interaction) {
  const today = dateOf();
  const { userId, solved } = { userId: interaction.user.id, solved: data().results[today]?.[interaction.user.id] };
  if (data().post?.date !== today) return interaction.editReply("The new puzzle is coming in a moment, try again in a minute!");
  if (solved) return interaction.editReply(`You already solved today's puzzle in **${duration(solved.ms)}**! 🎉 The next one comes <t:${Date.parse(today) / 1000 + 86400}:R>.`);
  const { clues } = puzzle(today);
  const game = (data().boards[userId] ??= { board: [...clues], selected: nextEmpty(clues, -1), startedAt: Date.now() });
  save();
  return interaction.editReply(await view(game, HOW));
}

// A tap on the private board: { select: square } or { put: item }.
export async function move(interaction, { select = null, put = null }) {
  const today = dateOf();
  const game = data().boards[interaction.user.id];
  const over = (content) => interaction.editReply({ content, components: [], attachments: [] });
  if (data().results[today]?.[interaction.user.id]) return over("You already solved this one! 🎉");
  if (!game || data().post?.date !== today) return over("This puzzle is over. Press **Play** under the newest one!");
  const { clues, solution } = puzzle(today);
  if (select !== null && !clues[select]) game.selected = select;
  let text = HOW;
  if (put !== null && game.selected !== null) {
    game.board[game.selected] = put;
    if (game.board.every(Boolean)) {
      if (game.board.every((v, i) => v === solution[i])) {
        const ms = Date.now() - game.startedAt;
        (data().results[today] ??= {})[interaction.user.id] = { name: interaction.member?.displayName ?? interaction.user.displayName, ms };
        delete data().boards[interaction.user.id];
        save();
        const place = ranked(data().results[today]).findIndex((r) => r.userId === interaction.user.id) + 1;
        const streak = streakOf(data().results, interaction.user.id, today);
        const done = await drawBoard({ clues, board: solution, title: "Solved!" });
        await interaction.editReply({
          content: `**Solved in ${duration(ms)}!** 🎉 You're number **${place}** today${streak > 1 ? `, and on a **${streak} day streak** 🔥` : ""}. Please don't share the solution.`,
          files: [{ attachment: done, name: "board.png" }],
          attachments: [],
          components: [],
        });
        return refreshPost(interaction.client);
      }
      text = "**Not quite!** The board is full, but something is in the wrong place. Take another look 👀";
    } else if (put) game.selected = nextEmpty(game.board, game.selected);
  }
  save();
  return interaction.editReply(await view(game, text));
}

// /sudoku: the week so far and the member's own numbers.
export function standings(userId) {
  const today = dateOf();
  const { results } = data();
  const scores = weekScores(results, mondayOf(today));
  const own = Object.values(results).map((day) => day[userId]).filter(Boolean);
  return new EmbedBuilder()
    .setTitle("🧩 Hay Day Sudoku: this week")
    .setColor(PANEL_COLOR)
    .setDescription(scores.slice(0, 10).map((s, i) => `${MEDALS[i] ?? `**${i + 1}.**`} ${nameOf(s)} · ${s.points} points (${s.solved} solved)`).join("\n") || "Nobody has solved one this week yet.")
    .addFields(
      { name: "You", value: own.length ? `Solved: ${own.length} · Best time: ${duration(Math.min(...own.map((r) => r.ms)))} · Streak: ${streakOf(results, userId, today)}` : "You haven't solved one yet." },
      { name: "Points", value: "1 for every solved puzzle, and 3, 2 and 1 extra for the three fastest of the day. The week starts on Monday at 00:00 UTC." }
    );
}
