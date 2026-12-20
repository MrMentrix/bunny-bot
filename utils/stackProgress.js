// How far each player is with stacking a reserved item: data/stackProgress.json
// { "<guildId>|<neighborhoodId>": { "<item key>": { "<userId>": amount } } }
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const filePath = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data", "stackProgress.json");
// Boards of neighborhoods in these modes have stacking progress (the Power and Mystery Derby boards).
export const TRACKED_MODES = ["power", "mystery"];

function readAll() {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return {};
  }
}

export const readProgress = (guildId, neighborhoodId) => readAll()[`${guildId}|${neighborhoodId}`] ?? {};

const bucket = (guildId, neighborhoodId) => `${guildId}|${neighborhoodId}`;

export function getProgress(guildId, neighborhoodId, key, userId) {
  return readAll()[bucket(guildId, neighborhoodId)]?.[key]?.[userId] ?? 0;
}

// amount 0 removes the entry.
export function setProgress(guildId, neighborhoodId, key, userId, amount) {
  const all = readAll();
  const items = (all[bucket(guildId, neighborhoodId)] ??= {});
  const users = (items[key] ??= {});
  if (amount > 0) users[userId] = amount;
  else delete users[userId];
  if (!Object.keys(users).length) delete items[key];
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(all, null, 2));
}

// Per item of a board: how many players are on their way and how many are done (capped by the reservations).
export function progressSummary(guildId, neighborhoodId, items, itemKey, counts) {
  const stored = readAll()[bucket(guildId, neighborhoodId)] ?? {};
  return items.map((item, i) => {
    const users = Object.values(stored[itemKey(item.item)] ?? {});
    const done = users.filter((n) => n >= item.maxQuantity).length;
    const going = users.filter((n) => n > 0 && n < item.maxQuantity).length;
    const cap = counts[i] ?? 0;
    return { done: Math.min(done, cap), going: Math.min(going, Math.max(0, cap - Math.min(done, cap))) };
  });
}
