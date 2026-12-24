// Closed tickets of every member (data/ticketHistory.json, a list, kept for good) and the overview for /history.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { EmbedBuilder, escapeMarkdown } from "discord.js";
import { VIOLATIONS } from "../config/derby.js";
import { BRAND_COLOR } from "../config/theme.js";
import { TICKET_TYPES } from "../config/ticketTypes.js";

const filePath = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data", "ticketHistory.json");

// Only a missing file counts as new, so a broken file is never overwritten.
const readAll = () => (fs.existsSync(filePath) ? JSON.parse(fs.readFileSync(filePath, "utf8")) : []);

// importedFrom (old logs only): id of the old message, so it is never added twice.
export function addHistory(record) {
  const all = readAll();
  if (record.importedFrom && all.some((r) => r.importedFrom === record.importedFrom)) return;
  all.push(record);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(`${filePath}.tmp`, JSON.stringify(all, null, 2));
  fs.renameSync(`${filePath}.tmp`, filePath);
}

// Records of a member, newest first. Old logs without a known account are matched by username.
export function historyOf(guildId, user, records = readAll()) {
  const name = user.username.toLowerCase();
  return records
    .filter((r) => r.guildId === guildId && (r.creatorId ? r.creatorId === user.id : r.creatorName?.toLowerCase() === name))
    .sort((a, b) => b.closedAt - a.closedAt);
}

const day = (ms) => `<t:${Math.floor(ms / 1000)}:d>`;
const short = (text, max) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);

// The lines that fit, then "and N more".
export function limitLines(lines, maxChars) {
  const shown = [];
  let used = 0;
  for (const line of lines) {
    if (used + line.length + 1 > maxChars) break;
    shown.push(line);
    used += line.length + 1;
  }
  if (shown.length < lines.length) shown.push(`and ${lines.length - shown.length} more`);
  return shown;
}

const closedLine = (r) => {
  const type = TICKET_TYPES[r.type];
  const by = r.closedById ? `<@${r.closedById}>` : escapeMarkdown(r.closedByName ?? "unknown");
  return `${type?.emoji ?? "🎫"} ${type?.tag ?? r.label} · closed ${day(r.closedAt)} by ${by}${r.logUrl ? ` · [log](${r.logUrl})` : ""}`;
};
const warningLine = (w) =>
  `${VIOLATIONS[w.kind]?.label ?? "Violation"} · ${day(w.at)} by ${escapeMarkdown(w.byName ?? "unknown")}${w.removed ? ` · removed ${day(w.removed.at)}` : ""}\n> ${short((w.reason ?? "").replace(/\s+/g, " "), 120)}`;

// open: [[channelId, ticket]]; closed: from historyOf(); warnings: from getWarnings().
export function buildHistory({ user, name, open, closed, warnings }) {
  const newest = [...warnings].sort((a, b) => b.at - a.at);
  const active = newest.filter((w) => !w.removed);
  const past = newest.filter((w) => w.removed);
  const section = (title, lines, maxChars) => (lines.length ? [[`**${title}** (${lines.length})`, ...limitLines(lines, maxChars)].join("\n")] : []);
  const text = [
    ...section("Open tickets", open.map(([id, t]) => `${TICKET_TYPES[t.type]?.emoji ?? "🎫"} <#${id}> · opened ${t.createdAt ? day(t.createdAt) : "earlier"}`), 500),
    ...section("Closed tickets", closed.map(closedLine), 1800),
    ...section("Active warnings", active.map(warningLine), 750),
    ...section("Past warnings", past.map(warningLine), 750),
  ].join("\n\n");
  return new EmbedBuilder()
    .setAuthor({ name: `History of ${name}`.slice(0, 256), iconURL: user.displayAvatarURL({ extension: "png", size: 128 }) })
    .setColor(BRAND_COLOR)
    .setDescription(`<@${user.id}>\n\n${text || "No tickets and no warnings so far."}`);
}
