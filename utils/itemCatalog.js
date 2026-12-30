// Catalogue of the Hay Day production items (name -> icon file): everything on the reservation boards
// (assets/derby-items.json) plus a few common machine products and the field crops (Soybean, Garlic, Oats, ...).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { itemKey } from "./derbyNames.js";
import { GROUPS } from "./requestGroups.js";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const manifest = JSON.parse(fs.readFileSync(path.join(root, "assets", "manifest.json"), "utf8"));

const EXTRAS = [
  "Soybean", "Black bean", "Chamomile", "Asparagus", "Lily", "Garlic", "Cabbage", "Beetroot", "Bell pepper", "Chickpea", "Oats", "Pineapple",
  "Cream", "Butter", "Cheese", "Bread", "Corn bread", "Cookie", "Popcorn", "Pancake", "Brown sugar", "White sugar",
  "Hamburger", "Bacon pie", "Apple pie", "Fish pie", "Pizza", "Spicy pizza", "Casserole",
  "Cream cake", "Cheesecake", "Strawberry cake", "Chocolate cake", "Fancy cake", "Lemon cake", "Potato feta cake", "Honey apple cake",
  "Apple jam", "Raspberry jam", "Blackberry jam", "Cherry jam", "Strawberry jam", "Peach jam", "Grape jam", "Plum jam",
  "Cherry juice", "Berry juice", "Orange juice", "Grape juice",
  "Cotton fabric", "Blue sweater", "Violet dress", "Wooly chaps",
  "Silver bar", "Gold bar", "Platinum bar", "Iron bar", "Refined coal",
];
const derbyKeys = new Set(JSON.parse(fs.readFileSync(path.join(root, "assets", "derby-items.json"), "utf8")).map((i) => itemKey(i.name)));
for (const name of EXTRAS) derbyKeys.add(itemKey(name));
for (const [, names] of GROUPS) for (const name of names.split("|")) derbyKeys.add(itemKey(name));

// Items that exist but have no picture yet (icon = null); they show up by name everywhere, as a plain tile on the card.
export const NO_ICON_ITEMS = ["Steamed Mussels", "Grilled Mussels", "Mussel Linguine", "Mussel Chowder", "Mussel Nigiri"];

// Fishing gear cannot be donated, so it is not offered in requests.
const EXCLUDED = new Set(["Red lure", "Green lure", "Blue lure", "Purple lure", "Gold lure", "Fishing net", "Mystery net", "Lobster trap", "Duck trap"].map(itemKey));

export const ITEMS = [
  ...manifest
    .filter((m) => derbyKeys.has(itemKey(m.name)) && !EXCLUDED.has(itemKey(m.name)))
    .map((m) => ({ name: m.name, key: itemKey(m.name), file: path.join(root, m.file) })),
  ...NO_ICON_ITEMS.filter((name) => !manifest.some((m) => itemKey(m.name) === itemKey(name))).map((name) => ({ name, key: itemKey(name), file: null })),
]
  .sort((a, b) => a.name.localeCompare(b.name));
// Known by name and picture, but not offered in the /request menus and its search; only the request chat accepts them.
export const CHAT_ITEMS = manifest.filter((m) => m.name === "Fish fillet").map((m) => ({ name: m.name, key: itemKey(m.name), file: path.join(root, m.file) }));
const byKey = new Map([...ITEMS, ...CHAT_ITEMS].map((item) => [item.key, item]));

export const findItem = (name) => byKey.get(itemKey(name)) ?? null;

// Autocomplete: names starting with the text first, then names containing it.
export function searchItems(text, limit = 25) {
  const q = String(text ?? "").trim().toLowerCase();
  if (!q) return ITEMS.slice(0, limit);
  const starts = ITEMS.filter((item) => item.key.startsWith(q));
  const contains = ITEMS.filter((item) => !item.key.startsWith(q) && item.key.includes(q));
  return [...starts, ...contains].slice(0, limit);
}

// --- Forgiving search by typed name -------------------------------------------------------------------
// Normalises case, diacritics and punctuation; "squash" also drops doubled letters so sound-alikes match.
export const normalise = (text) =>
  String(text ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
export const squash = (text) => text.replace(/(.)\1+/g, "$1");

export function editDistance(a, b) {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

const searchable = ITEMS.map((item) => {
  const norm = normalise(item.name);
  const words = norm.split(" ");
  return { item, norm, squashed: squash(norm), words, squashedWords: words.map(squash) };
});

// Items matching every typed word as the start of a word or as part of the name (doubled letters ignored).
// Order: whole name starts with the text, then every word starts a name word, then the rest.
export function findMatches(text) {
  const q = normalise(text);
  if (!q) return [];
  const qs = squash(q);
  const qWords = qs.split(" ");
  const ranked = [];
  for (const s of searchable) {
    if (!qWords.every((w) => s.squashed.includes(w))) continue;
    const rank = s.squashed.startsWith(qs) ? 0 : qWords.every((w) => s.squashedWords.some((v) => v.startsWith(w))) ? 1 : 2;
    ranked.push({ item: s.item, rank });
  }
  return ranked.sort((a, b) => a.rank - b.rank).map((r) => r.item);
}

// Names people often mix up with another item: typing the key suggests the item.
const ALIASES = { lavender: "Indigo" };

// The item suggested for a commonly mixed-up word (or null).
export function findAlias(text) {
  const name = ALIASES[normalise(text)];
  return name ? findItem(name) ?? null : null;
}

// Closest names for a misspelled text (edit distance 1, or 2 for long words); best first.
export function findClosest(text, limit = 25) {
  const q = normalise(text);
  if (!q) return [];
  const qWords = squash(q).split(" ");
  const scored = [];
  for (const s of searchable) {
    let total = 0;
    let ok = true;
    for (const w of qWords) {
      const tol = w.length >= 7 ? 2 : w.length >= 4 ? 1 : 0;
      let best = Infinity;
      for (const v of s.squashedWords) {
        best = Math.min(best, editDistance(w, v), v.length > w.length ? editDistance(w, v.slice(0, w.length)) + 0.5 : Infinity);
      }
      if (best > tol) { ok = false; break; }
      total += best;
    }
    if (ok) scored.push({ item: s.item, total });
  }
  return scored.sort((a, b) => a.total - b.total || a.item.name.localeCompare(b.item.name)).slice(0, limit).map((r) => r.item);
}

// Forum version of the strip. The forum list cuts a square out of the middle of a post's picture, so the middle square holds
// exactly one item and no number: the amounts stand to the right of each item. An even number of items gets an empty place at the end.
export async function renderForumStrip(entries, size = 200) {
  const items = entries.map(({ name, amount }) => ({ item: findItem(name), amount })).filter((e) => e.item);
  if (!items.length) return null;
  const places = items.length % 2 ? items.length : items.length + 1;
  const gap = Math.round(size * 0.5); // room for the amount
  const canvas = createCanvas(gap + places * (size + gap), size);
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingQuality = "high";
  ctx.textBaseline = "middle";
  for (const [i, { item, amount }] of items.entries()) {
    const x = gap + i * (size + gap);
    const large = item.file?.replace(`${path.sep}hayday-icons${path.sep}`, `${path.sep}hayday-icons-original${path.sep}`);
    const source = [large, item.file].find((f) => f && fs.existsSync(f));
    if (source) {
      const img = await loadImage(source);
      const scale = (size * 0.92) / Math.max(img.width, img.height);
      ctx.drawImage(img, x + (size - img.width * scale) / 2, (size - img.height * scale) / 2, img.width * scale, img.height * scale);
    } else {
      // No picture yet: a neutral tile with the item's initial.
      ctx.fillStyle = "#4a4350";
      ctx.beginPath();
      ctx.roundRect(x + size * 0.12, size * 0.12, size * 0.76, size * 0.76, size * 0.14);
      ctx.fill();
      ctx.fillStyle = "#f0ebf2";
      ctx.textAlign = "center";
      ctx.font = `bold ${Math.round(size * 0.45)}px sans-serif`;
      ctx.fillText(item.name.charAt(0).toUpperCase(), x + size / 2, size / 2);
    }
    const text = `x${amount}`;
    ctx.fillStyle = "#f0ebf2";
    ctx.textAlign = "left";
    let font = Math.round(size * 0.27);
    do ctx.font = `bold ${font}px sans-serif`;
    while (ctx.measureText(text).width > gap - 6 && --font > 10);
    ctx.fillText(text, x + size + 2, size * 0.76);
  }
  return canvas.toBuffer("image/png");
}

// A strip of icons with the amount under each one (PNG buffer), or null if no listed item is in the catalogue.
export async function renderStrip(entries) {
  const cell = 96;
  const icons = [];
  for (const { name, amount } of entries) {
    const item = findItem(name);
    if (!item) continue;
    if (!item.file || !fs.existsSync(item.file)) {
      icons.push({ img: null, initial: item.name.charAt(0).toUpperCase(), amount });
      continue;
    }
    icons.push({ img: await loadImage(item.file), amount });
  }
  if (!icons.length) return null;
  const canvas = createCanvas(icons.length * cell, cell + 28);
  const ctx = canvas.getContext("2d");
  ctx.font = "bold 22px sans-serif";
  ctx.textAlign = "center";
  ctx.fillStyle = "#f0ebf2";
  icons.forEach(({ img, initial, amount }, i) => {
    if (!img) {
      // Neutral placeholder tile with the item's initial until a picture exists.
      const size = cell - 24;
      const x = i * cell + 12;
      ctx.fillStyle = "#4a4350";
      ctx.beginPath();
      ctx.roundRect(x, 12, size, size, 14);
      ctx.fill();
      ctx.fillStyle = "#f0ebf2";
      ctx.font = "bold 40px sans-serif";
      ctx.fillText(initial, i * cell + cell / 2, 12 + size / 2 + 14);
      ctx.font = "bold 22px sans-serif";
      ctx.fillText(`x${amount}`, i * cell + cell / 2, cell + 22);
      return;
    }
    const scale = Math.min((cell - 8) / img.width, (cell - 8) / img.height);
    const w = img.width * scale;
    const h = img.height * scale;
    ctx.drawImage(img, i * cell + (cell - w) / 2, (cell - h) / 2, w, h);
    ctx.fillText(`x${amount}`, i * cell + cell / 2, cell + 22);
  });
  return canvas.toBuffer("image/png");
}
