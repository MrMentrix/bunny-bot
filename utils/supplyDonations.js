// Weekly donation tracking for supply requests. A week runs Monday to Sunday in Sydney time.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const filePath = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data", "supplyDonations.json");
const DAY = 86400000;
const sydney = new Intl.DateTimeFormat("en-CA", { timeZone: "Australia/Sydney", year: "numeric", month: "2-digit", day: "2-digit", weekday: "short" });

// Monday (Sydney) of the week containing the timestamp, as "YYYY-MM-DD".
export function weekKey(ts = Date.now()) {
  const p = Object.fromEntries(sydney.formatToParts(new Date(ts)).map((x) => [x.type, x.value]));
  const sinceMonday = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(p.weekday);
  return new Date(Date.UTC(+p.year, +p.month - 1, +p.day) - sinceMonday * DAY).toISOString().slice(0, 10);
}

export const previousWeekKey = (key) => new Date(Date.parse(key) - 7 * DAY).toISOString().slice(0, 10);

function load() {
  try {
    const data = JSON.parse(fs.readFileSync(filePath, "utf8"));
    return { weeks: {}, requests: {}, lastPostedWeek: null, ...data };
  } catch {
    return { weeks: {}, requests: {}, lastPostedWeek: null };
  }
}

function save(data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(data));
}

// Remember a request card so "Mark done" knows how many items it asked for.
export function recordRequest(messageId, requesterId, total) {
  const data = load();
  data.requests[messageId] = { requesterId, total, creditedAt: null };
  save(data);
}

export const getRequest = (messageId) => load().requests[messageId] ?? null;

// Credits every helper with one donation for the request, once per card. Returns false if it was already credited.
export function creditRequest(messageId, requesterId, total, helperIds, now = Date.now()) {
  const data = load();
  const request = (data.requests[messageId] ??= { requesterId, total, creditedAt: null });
  if (request.creditedAt) return false;
  request.creditedAt = now;
  request.helpers = helperIds;
  const week = (data.weeks[weekKey(now)] ??= {});
  for (const id of new Set(helperIds)) {
    const entry = (week[id] ??= { donations: 0 });
    entry.donations = donationsOf(entry) + 1;
    entry.requests = entry.donations;
    entry.last = now;
  }
  save(data);
  return true;
}

export function markClosed(messageId, requesterId, total, now = Date.now()) {
  return creditRequest(messageId, requesterId, total, [], now);
}

// Old records only have "requests" (and "items"); the score is the number of donations.
export const donationsOf = (entry) => entry?.donations ?? entry?.requests ?? 0;

// Most donations first; on a tie whoever reached that count first (earlier last donation) ranks higher, then by id.
export function leaderboard(key = weekKey(), limit = 10) {
  const week = load().weeks[key] ?? {};
  return Object.entries(week)
    .map(([userId, v]) => ({ userId, donations: donationsOf(v), last: v.last ?? Infinity }))
    .sort((a, b) => b.donations - a.donations || a.last - b.last || a.userId.localeCompare(b.userId))
    .slice(0, limit);
}

export const getLastPostedWeek = () => load().lastPostedWeek;
export function setLastPostedWeek(key) {
  const data = load();
  data.lastPostedWeek = key;
  save(data);
}
