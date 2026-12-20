// Dates and message layouts of the derby registration.
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  StringSelectMenuBuilder,
  escapeMarkdown,
} from "discord.js";
import { goalFor, startNote, typeInfo, TYPES } from "../config/derby.js";
import { PANEL_COLOR } from "../config/theme.js";

export const HOUR = 60 * 60 * 1000;
export const DAY = 24 * HOUR;
const OPEN_LEAD = 2 * DAY + 20.5 * HOUR; // Saturday 11:30 UTC before Tuesday 08:00 UTC

// The first derby start (Tuesday 08:00 UTC) after `now`.
export function nextStart(now) {
  const date = new Date(now);
  let start = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), 8);
  start += ((2 - new Date(start).getUTCDay() + 7) % 7) * DAY;
  return start > now ? start : start + 7 * DAY;
}

export const opensAt = (start) => start - OPEN_LEAD;
export const stamp = (ms, style = "F") => `<t:${Math.floor(ms / 1000)}:${style}>`;

// Every answered farm; someone sitting out counts as one entry under their server name.
export function entries(derby) {
  return Object.entries(derby.answers)
    .sort(([, a], [, b]) => a.at - b.at)
    .flatMap(([userId, answer]) =>
      (answer.status === "in" ? answer.farms : [answer.name]).map((farm) => ({
        userId,
        farm,
        playing: answer.status === "in",
        key: `${userId}:${answer.status}:${farm.toLowerCase()}`.slice(0, 100),
      }))
    );
}

// Splits lines into embed fields (1024 characters each) and stops at the character budget.
function listFields(title, lines, budget) {
  const chunks = [""];
  let used = 0;
  for (const [index, line] of lines.entries()) {
    if (used + line.length + 1 > budget) {
      chunks.push(`…and ${lines.length - index} more`);
      break;
    }
    used += line.length + 1;
    const last = chunks.at(-1);
    if (last && last.length + line.length + 1 > 1024) chunks.push(line);
    else chunks[chunks.length - 1] = last ? `${last}\n${line}` : line;
  }
  return chunks.map((value, index) => ({ name: index ? `${title} (continued)` : title, value: value || "Nobody yet" }));
}

export function buildRegistration(hood, derby, type, closed = false) {
  const all = entries(derby);
  const playing = all.filter((e) => e.playing);
  const out = all.filter((e) => !e.playing);
  const players = new Set(playing.map((e) => e.userId)).size;
  const embed = new EmbedBuilder()
    .setTitle(`${hood.name} | Derby Registration`)
    .setColor(hood.color ?? PANEL_COLOR)
    .setDescription(
      [
        `**Type:** ${type === "chill" ? "Chilly Bunny Derby" : TYPES[type] ?? "to be announced"}`,
        `**Start:** ${stamp(derby.start)} (${stamp(derby.start, "R")})`,
        ...(goalFor(type) ? [`**Goal:** ${goalFor(type)}`] : []),
        `**Rules:** <#${hood.rulesChannelId}>`,
        "",
        ...(typeInfo(type) ? [typeInfo(type), ""] : []),
        startNote(type),
        "",
        closed ? "**Registration is closed.**" : "**Please answer even if you're sitting out!**",
      ].join("\n")
    )
    .addFields(
      ...listFields(`✅ Opted in (${playing.length})`, playing.map((e) => escapeMarkdown(e.farm)), 3500),
      ...listFields(`💤 Opted out (${out.length})`, out.map((e) => escapeMarkdown(e.farm)), 1500)
    );

  const button = (action, label, style) =>
    new ButtonBuilder().setCustomId(`derby:${action}:${hood.key}:${derby.start}`).setLabel(label).setStyle(style).setDisabled(closed);
  const row = new ActionRowBuilder().addComponents(
    button("join", "Opt in", ButtonStyle.Secondary),
    button("multi", "Multiple farms", ButtonStyle.Secondary),
    button("out", "Opt out", ButtonStyle.Secondary)
  );
  return { embeds: [embed], components: [row] };
}

// Staff checklist. `missing` are the names of members who haven't answered.
export function buildChecklist(hood, derby, type, missing) {
  const all = entries(derby);
  const verified = new Set(derby.verified);
  const line = (e) => `${verified.has(e.key) ? "✅" : "⬜"} ${escapeMarkdown(e.farm)}`;
  const playing = all.filter((e) => e.playing);
  const out = all.filter((e) => !e.playing);
  const embed = new EmbedBuilder()
    .setTitle(`${hood.name} | Derby Checklist`)
    .setColor(PANEL_COLOR)
    .setDescription(
      `**Type:** ${TYPES[type] ?? "to be announced"} · **Start:** ${stamp(derby.start)}\n` +
        `Verified in-game: ${all.filter((e) => verified.has(e.key)).length}/${all.length}`
    )
    .addFields(
      ...listFields(`Opted in (${playing.length} farms)`, playing.map(line), 2600),
      ...listFields(`Opted out (${out.length})`, out.map(line), 1300),
      ...listFields(`No answer yet (${missing.length})`, missing.map((name) => escapeMarkdown(name)), 1300)
    );

  // A message holds 5 menus of 25 options each.
  const shown = all.slice(0, 125);
  const rows = [];
  for (let page = 0; page * 25 < shown.length; page++) {
    const part = shown.slice(page * 25, page * 25 + 25);
    const menu = new StringSelectMenuBuilder()
      .setCustomId(`derby:verify:${hood.key}:${derby.start}:${page}`)
      .setPlaceholder(`Verified in-game: farms ${page * 25 + 1}-${page * 25 + part.length}`)
      .setMinValues(0)
      .setMaxValues(part.length)
      .addOptions(
        part.map((e) => ({
          label: e.farm.slice(0, 100),
          value: e.key,
          description: e.playing ? "Opted in" : "Opted out",
          default: verified.has(e.key),
        }))
      );
    rows.push(new ActionRowBuilder().addComponents(menu));
  }
  return { embeds: [embed], components: rows, allowedMentions: { parse: [] } };
}

// Reminder messages: at most 100 mentions and 2000 characters each.
export function reminderMessages(intro, userIds) {
  const messages = [];
  let users = [];
  let content = intro;
  for (const id of userIds) {
    const mention = `<@${id}>`;
    if (users.length === 100 || content.length + mention.length + 1 > 2000) {
      messages.push({ content, allowedMentions: { parse: [], users } });
      users = [];
      content = intro;
    }
    content += `${users.length ? " " : "\n"}${mention}`;
    users.push(id);
  }
  if (users.length) messages.push({ content, allowedMentions: { parse: [], users } });
  return messages;
}

export const LIST_PAGE = 20; // 4 rows of Warn buttons; the 5th row is the Excuse menu

const LISTS = {
  answer: {
    title: "No registration answer",
    intro: "These members didn't answer the registration. Excuse anyone who arranged a break with staff.",
  },
  tasks: {
    title: "No task log image",
    intro:
      "These members opted in, but I found no image from them in the task log during the derby. " +
      "**Please check before warning** (threads, late posts, other farms).",
  },
};

// Staff list of one page of possible violations. Only open entries have a button and a menu option.
export function buildViolationList(hood, start, kind, list, page) {
  const ids = list.pages[page].ids;
  const name = (id) => list.members[id].name;
  const line = (id) => {
    const { status, by } = list.members[id];
    if (status === "warned") return `⚠️ ${escapeMarkdown(name(id))}: warned by ${escapeMarkdown(by)}`;
    if (status === "excused") return `💤 ${escapeMarkdown(name(id))}: excused by ${escapeMarkdown(by)}`;
    return `⬜ ${escapeMarkdown(name(id))}`;
  };
  const part = list.pages.length > 1 ? ` (${page + 1}/${list.pages.length})` : "";
  const embed = new EmbedBuilder()
    .setTitle(`${hood.name} | ${LISTS[kind].title}${part}`)
    .setColor(PANEL_COLOR)
    .setDescription([`**Derby of** ${stamp(start, "D")}`, LISTS[kind].intro, "", ...ids.map(line)].join("\n").slice(0, 4096));

  const open = ids.filter((id) => !list.members[id].status);
  const rows = [];
  for (let i = 0; i < open.length; i += 5) {
    rows.push(
      new ActionRowBuilder().addComponents(
        open.slice(i, i + 5).map((id) =>
          new ButtonBuilder()
            .setCustomId(`derby:warn:${hood.key}:${start}:${kind}:${id}`)
            .setLabel(`Warn ${name(id)}`.slice(0, 80))
            .setStyle(ButtonStyle.Danger)
        )
      )
    );
  }
  if (open.length) {
    rows.push(
      new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId(`derby:excuse:${hood.key}:${start}:${kind}:${page}`)
          .setPlaceholder("Excuse (break arranged with staff)")
          .setMinValues(1)
          .setMaxValues(open.length)
          .addOptions(open.map((id) => ({ label: name(id).slice(0, 100), value: id })))
      )
    );
  }
  return { embeds: [embed], components: rows, allowedMentions: { parse: [] } };
}
