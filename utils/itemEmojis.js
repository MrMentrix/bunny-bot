// Pictures of the catalogue items as emojis, for the select menus of /request.
// Items that already have a derby emoji share it; the others get their own application emoji ("hd_<item>").
// The map only holds emojis Discord has confirmed, so a menu never points at one that does not exist.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ITEMS, normalise } from "./itemCatalog.js";
import { getEmojiForItem } from "./derbyEmojis.js";
import { CATEGORIES, machineKey } from "./requestCategories.js";

const machineDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "assets", "machine-icons");
// Pictures of the machines: assets/machine-icons/<machine>.png, e.g. "bbq-grill.png".
export const MACHINES = CATEGORIES.map((c) => ({ name: machineKey(c.label), file: path.join(machineDir, `${normalise(c.label).replace(/ /g, "-")}.png`) })).filter((m) => fs.existsSync(m.file));

const PAUSE_MS = 1000; // between two new emojis
const known = new Map(); // item name -> { id, name }

// The prefix keeps these names apart from the derby emojis. Too long names are cut and get a short hash, so they stay unique.
export function emojiNameOf(itemName) {
  const name = `hd_${normalise(itemName).replace(/ /g, "_")}`;
  return name.length <= 32 ? name : `${name.slice(0, 27)}_${createHash("sha1").update(name).digest("hex").slice(0, 4)}`;
}

export const itemEmoji = (itemName) => known.get(itemName) ?? null;
export const setItemEmoji = (itemName, { id, name }) => known.set(itemName, { id, name });
export const clearItemEmojis = () => known.clear();

// Reads the bot's emojis from Discord into the map; returns the items that have a picture but no emoji yet.
export async function loadItemEmojis(client) {
  const remote = await client.application.emojis.fetch();
  const byName = new Map([...remote.values()].map((e) => [e.name, e]));
  known.clear();
  const missing = [];
  for (const item of ITEMS) {
    const emoji = remote.get(getEmojiForItem(item.name)?.emojiId) ?? byName.get(emojiNameOf(item.name));
    if (emoji) setItemEmoji(item.name, emoji);
    else if (item.file) missing.push(item);
  }
  for (const machine of MACHINES) {
    const emoji = byName.get(emojiNameOf(machine.name));
    if (emoji) setItemEmoji(machine.name, emoji);
    else missing.push(machine);
  }
  return missing;
}

// Creates the missing emojis one after another. Safe to run at every start: existing ones are reused, nothing is deleted.
export async function syncItemEmojis(client, pause = PAUSE_MS) {
  const missing = await loadItemEmojis(client);
  if (!missing.length) return console.log("Item emojis: nothing to create.");
  console.log(`Item emojis: creating ${missing.length}.`);
  let created = 0;
  const failed = [];
  for (const item of missing) {
    try {
      setItemEmoji(item.name, await client.application.emojis.create({ attachment: fs.readFileSync(item.file), name: emojiNameOf(item.name) }));
      created++;
    } catch (error) {
      failed.push(item.name);
      console.error(`Item emoji failed for ${item.name}: ${error.message}`);
    }
    await new Promise((resolve) => setTimeout(resolve, pause));
  }
  console.log(`Item emojis: ${created} created, ${failed.length} failed.`);
}
