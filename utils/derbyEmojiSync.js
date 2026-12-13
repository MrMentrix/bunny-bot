import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { loadDerbyItems } from "./derbyItems.js";
import { getEmojiForItem, reloadEmojis, extraFile } from "./derbyEmojis.js";
import { itemKey, itemSlug } from "./derbyNames.js";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const MAX_SIDE = 128;
const MAX_BYTES = 256 * 1024;

function readExtra() {
  try {
    return JSON.parse(fs.readFileSync(extraFile, "utf8")) ?? {};
  } catch {
    return {};
  }
}

function writeExtra(data) {
  fs.mkdirSync(path.dirname(extraFile), { recursive: true });
  fs.writeFileSync(extraFile, JSON.stringify(data, null, 2));
}

// Scales a PNG down to <= 128x128 (and < 256 KB) and returns the buffer.
async function resizePng(file) {
  const img = await loadImage(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(img.width, img.height));
  const w = Math.max(1, Math.round(img.width * scale));
  const h = Math.max(1, Math.round(img.height * scale));
  const canvas = createCanvas(w, h);
  canvas.getContext("2d").drawImage(img, 0, 0, w, h);
  const buffer = await canvas.encode("png");
  if (buffer.length >= MAX_BYTES) throw new Error(`icon too large (${buffer.length} bytes)`);
  return buffer;
}

// Downloads the wiki image "File:<Name>.png" into a fresh temp directory.
async function downloadWikiIcon(itemName) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "derby-icon-"));
  const fileName = itemName.replace(/ /g, "_") + ".png";
  const url = `https://hayday.fandom.com/wiki/Special:FilePath/${encodeURIComponent(fileName)}`;
  const res = await fetch(url, { redirect: "follow", headers: { "User-Agent": "Mozilla/5.0" } });
  if (!res.ok) throw new Error(`wiki image not found (${res.status})`);
  const target = path.join(dir, fileName);
  fs.writeFileSync(target, Buffer.from(await res.arrayBuffer()));
  return target;
}

async function iconFor(itemName) {
  const slug = itemSlug(itemName);
  const local = [path.join(root, "assets", "emojis", `${slug}.png`), path.join(root, "assets", "hayday-icons", `${slug}.png`)];
  for (const file of local) {
    if (fs.existsSync(file)) return resizePng(file);
  }
  return resizePng(await downloadWikiIcon(itemName));
}

function emojiNameFor(slug, taken) {
  let name = slug.replace(/-/g, "_").replace(/[^a-z0-9_]/g, "");
  if (name.length < 2) name = `bun_${name}`;
  if (taken.has(name)) name = `bun_${name}`;
  name = name.slice(0, 32);
  let n = 2;
  while (taken.has(name)) name = `${name.slice(0, 28)}_${n++}`;
  return name;
}

// Creates application emojis for board items that have none yet; remembers them in data/emoji-extra.json.
export async function syncDerbyEmojis(client) {
  const missing = loadDerbyItems().filter((entry) => !getEmojiForItem(entry.item));
  if (!missing.length) {
    console.log("Derby emojis: nothing to create.");
    return;
  }
  const remote = await client.application.emojis.fetch();
  const byName = new Map([...remote.values()].map((e) => [e.name, e]));
  const extra = readExtra();
  let created = 0;
  let adopted = 0;
  const failed = [];

  for (const entry of missing) {
    const slug = itemSlug(entry.item);
    try {
      const wanted = emojiNameFor(slug, new Set());
      // After a crash the emoji may already exist on Discord: reuse it instead of creating a duplicate.
      const existing = byName.get(wanted) ?? byName.get(`bun_${wanted}`);
      let emoji = existing;
      if (!emoji) {
        const name = emojiNameFor(slug, new Set(byName.keys()));
        emoji = await client.application.emojis.create({ attachment: await iconFor(entry.item), name });
        byName.set(emoji.name, emoji);
        created++;
        console.log(`Derby emoji created: ${entry.item} -> :${emoji.name}: (${emoji.id})`);
      } else {
        adopted++;
      }
      extra[entry.item] = { emojiId: emoji.id, emojiName: emoji.name };
      writeExtra(extra);
      reloadEmojis();
    } catch (error) {
      failed.push(entry.item);
      console.error(`Derby emoji failed for ${entry.item}: ${error.message}`);
    }
  }
  console.log(
    `Derby emojis: ${created} created, ${adopted} reused, ${failed.length} failed${failed.length ? ` (${failed.join(", ")})` : ""}.`
  );
}
