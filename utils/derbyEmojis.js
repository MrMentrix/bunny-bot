import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { itemKey } from "./derbyNames.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, "..");
const extraFile = path.join(root, "data", "emoji-extra.json");

const baseMapping = JSON.parse(fs.readFileSync(path.join(root, "assets", "emoji-map.json"), "utf8"));

const byItem = new Map();
const byEmojiId = new Map();

function readExtra() {
  try {
    const data = JSON.parse(fs.readFileSync(extraFile, "utf8"));
    return data && typeof data === "object" ? data : {};
  } catch {
    return {};
  }
}

// Rebuilds the lookup tables: assets/emoji-map.json, overlaid with the runtime file data/emoji-extra.json
// ({ "<item>": { emojiId, emojiName } }, written by derbyEmojiSync.js).
export function reloadEmojis() {
  byItem.clear();
  byEmojiId.clear();
  const add = (item, emojiId, emojiName) => {
    const entry = { item, emojiId, emojiName };
    byItem.set(itemKey(item), entry);
    byEmojiId.set(emojiId, entry);
  };
  for (const m of baseMapping) add(m.item, m.emojiId, m.emojiName);
  for (const [item, m] of Object.entries(readExtra())) {
    if (m?.emojiId && m?.emojiName) add(item, m.emojiId, m.emojiName);
  }
}

reloadEmojis();

export function getEmojiForItem(itemName) {
  return byItem.get(itemKey(itemName)) ?? null;
}

// Returns the normalized item key (see itemKey) for a reaction emoji id, or null.
export function getItemForEmojiId(emojiId) {
  const entry = byEmojiId.get(emojiId);
  return entry ? itemKey(entry.item) : null;
}

export { extraFile };
