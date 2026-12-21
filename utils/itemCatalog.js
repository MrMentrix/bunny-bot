// One catalogue of all Hay Day items (name -> icon file), built from assets/manifest.json.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { itemKey } from "./derbyNames.js";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const manifest = JSON.parse(fs.readFileSync(path.join(root, "assets", "manifest.json"), "utf8"));

export const ITEMS = manifest
  .map((m) => ({ name: m.name, key: itemKey(m.name), file: path.join(root, m.file) }))
  .sort((a, b) => a.name.localeCompare(b.name));
const byKey = new Map(ITEMS.map((item) => [item.key, item]));

export const findItem = (name) => byKey.get(itemKey(name)) ?? null;

// Autocomplete: names starting with the text first, then names containing it.
export function searchItems(text, limit = 25) {
  const q = String(text ?? "").trim().toLowerCase();
  if (!q) return ITEMS.slice(0, limit);
  const starts = ITEMS.filter((item) => item.key.startsWith(q));
  const contains = ITEMS.filter((item) => !item.key.startsWith(q) && item.key.includes(q));
  return [...starts, ...contains].slice(0, limit);
}

// A strip of icons with the amount under each one (PNG buffer), or null if no item has an icon.
export async function renderStrip(entries) {
  const cell = 96;
  const icons = [];
  for (const { name, amount } of entries) {
    const item = findItem(name);
    if (!item || !fs.existsSync(item.file)) continue;
    icons.push({ img: await loadImage(item.file), amount });
  }
  if (!icons.length) return null;
  const canvas = createCanvas(icons.length * cell, cell + 28);
  const ctx = canvas.getContext("2d");
  ctx.font = "bold 22px sans-serif";
  ctx.textAlign = "center";
  ctx.fillStyle = "#f0ebf2";
  icons.forEach(({ img, amount }, i) => {
    const scale = Math.min((cell - 8) / img.width, (cell - 8) / img.height);
    const w = img.width * scale;
    const h = img.height * scale;
    ctx.drawImage(img, i * cell + (cell - w) / 2, (cell - h) / 2, w, h);
    ctx.fillText(`x${amount}`, i * cell + cell / 2, cell + 22);
  });
  return canvas.toBuffer("image/png");
}
