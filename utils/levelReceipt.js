// The level up card: a little till prints a receipt with the member's name and new level (animated). A new color every ten levels.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createCanvas, GifEncoder, GlobalFonts, loadImage } from "@napi-rs/canvas";
import { splitNickname } from "./farmName.js";

const fonts = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "assets", "fonts");
GlobalFonts.registerFromPath(path.join(fonts, "Shrikhand.ttf"), "Shrikhand");
GlobalFonts.registerFromPath(path.join(fonts, "CourierPrime.ttf"), "Courier Prime");

const W = 600;
const H = 310;
const TILL = 58; // lower edge of the till
const PAPER_W = 440;
const PAPER_H = 240;
const BG = "#1a1a1e";
const PAPER = "#ffffff";
const INK = "#33262d";
const SOFT = "#9a8d94";
const STEPS = 12;

// From level 100 the colours start again.
const COLORS = ["#8b5e3c", "#ff5d6c", "#ff9340", "#ffc928", "#6ccb45", "#2ec4a6", "#4cc3ff", "#5b7cfa", "#9b6bf2", "#f564b5"]; // brown (1 to 9), red, orange, yellow, green, teal, light blue, blue, purple, pink
const channels = (color) => color.match(/\w\w/g).map((v) => parseInt(v, 16));
const mix = (color, other, share) => `#${channels(color).map((v, i) => Math.round(v + (channels(other)[i] - v) * share).toString(16).padStart(2, "0")).join("")}`;
const brightness = (color) => { const [r, g, b] = channels(color).map((v) => (v / 255) ** 2.2); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
// main: till and ring around the picture, strong: writing on the paper, title: name on the till.
// A new colour every 10 levels, and within it a shade per level: light at x0, dark at x9.
export function levelColors(level) {
  const base = COLORS[Math.floor(level / 10) % COLORS.length];
  const step = (level % 10) / 9;
  const main = step < 0.5 ? mix(base, "#ffffff", 0.5 * (1 - step * 2)) : mix(base, "#140a12", 0.55 * (step * 2 - 1));
  let strong = mix(step < 0.5 ? mix(base, main, 0.25) : main, "#140a12", 0.15); // text on the white paper
  while (brightness(strong) > 0.3) strong = mix(strong, "#140a12", 0.1);
  return { main, strong, title: brightness(main) > 0.25 ? BG : "#ffffff" };
}

// "❣️ I'm GROOT ❣️ | 36" -> "I'm GROOT": without the farm levels and without signs the fonts don't have.
export function receiptName(displayName) {
  const { name } = splitNickname(displayName);
  return name.normalize("NFKC").replace(/[^\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\p{N}\p{P} ]/gu, "").replace(/\s+/g, " ").trim() || "a bunny";
}

function write(x, text, left, y, font, color, align = "left", maxWidth = Infinity) {
  x.font = font;
  x.fillStyle = color;
  x.textAlign = align;
  const width = x.measureText(text).width;
  if (width <= maxWidth) return x.fillText(text, left, y);
  const size = Number(font.match(/(\d+)px/)[1]);
  x.font = font.replace(/\d+px/, `${Math.max(16, Math.floor((size * maxWidth) / width))}px`);
  let short = text;
  while (short.length > 1 && x.measureText(short === text ? text : `${short}…`).width > maxWidth) short = [...short].slice(0, -1).join("");
  x.fillText(short === text ? text : `${short.trim()}…`, left, y);
}

function dashes(x, from, to, y) {
  x.save();
  x.setLineDash([8, 6]);
  x.strokeStyle = SOFT;
  x.lineWidth = 2;
  x.beginPath();
  x.moveTo(from, y);
  x.lineTo(to, y);
  x.stroke();
  x.restore();
}

function drawPaper(name, level, colors, avatar) {
  const c = createCanvas(PAPER_W, PAPER_H);
  const x = c.getContext("2d");
  const teeth = 22;
  x.fillStyle = PAPER;
  x.beginPath();
  x.moveTo(0, 0);
  x.lineTo(PAPER_W, 0);
  x.lineTo(PAPER_W, PAPER_H - 10);
  for (let i = teeth; i > 0; i--) {
    x.lineTo(((i - 0.5) * PAPER_W) / teeth, PAPER_H);
    x.lineTo(((i - 1) * PAPER_W) / teeth, PAPER_H - 10);
  }
  x.closePath();
  x.fill();

  const [cx, cy, r] = [76, 78, 48];
  x.fillStyle = colors.main;
  x.beginPath();
  x.arc(cx, cy, r + 5, 0, 7);
  x.fill();
  x.save();
  x.beginPath();
  x.arc(cx, cy, r, 0, 7);
  x.clip();
  x.fillStyle = "#f3eef1"; // behind pictures with see-through parts
  x.fillRect(cx - r, cy - r, 2 * r, 2 * r);
  if (avatar) x.drawImage(avatar, cx - r, cy - r, 2 * r, 2 * r);
  x.restore();

  write(x, "ORDER FOR", 150, 46, '20px "Courier Prime"', SOFT);
  write(x, name, 150, 82, '32px "Courier Prime"', INK, "left", PAPER_W - 170);
  write(x, "1x new level", 150, 114, '20px "Courier Prime"', SOFT);
  dashes(x, 20, PAPER_W - 20, 140);
  write(x, "TOTAL", 20, 182, '28px "Courier Prime"', INK);
  write(x, `Level ${level}`, PAPER_W - 22, 186, '48px "Shrikhand"', colors.strong, "right");
  // barcode, always the same for the same name and level
  let seed = [...`${name}${level}`].reduce((a, ch) => (a * 31 + ch.codePointAt(0)) % 9973, 7);
  x.fillStyle = INK;
  for (let p = 20; p < PAPER_W - 26; ) {
    seed = (seed * 73 + 41) % 9973;
    const bar = 2 + (seed % 4);
    x.fillRect(p, 202, bar, 20);
    p += bar + 2 + (seed % 3);
  }
  return c;
}

// shown: how much of the paper is out (0 to 1); fall: how far a torn off paper has dropped; shake: the till trembles while printing
function drawFrame(paper, colors, { shown = 1, fall = 0, shake = 0 }) {
  const c = createCanvas(W, H);
  const x = c.getContext("2d");
  x.fillStyle = BG;
  x.fillRect(0, 0, W, H);
  x.save();
  x.beginPath();
  x.rect(0, TILL - 6, W, H);
  x.clip();
  x.translate(W / 2, TILL - 6 + fall);
  x.rotate(fall * 0.0004);
  x.drawImage(paper, -PAPER_W / 2, -PAPER_H * (1 - shown));
  x.restore();
  x.fillStyle = colors.main;
  x.beginPath();
  x.roundRect(50, 6 + shake, W - 100, TILL - 6, 20);
  x.fill();
  x.fillStyle = BG;
  x.beginPath();
  x.roundRect(72, TILL - 14 + shake, W - 144, 9, 4.5);
  x.fill();
  write(x, "Bunny Bakers", W / 2, 37 + shake, '27px "Shrikhand"', colors.title, "center");
  return x.getImageData(0, 0, W, H).data;
}

// Starts with the finished receipt, so it can be read even where pictures don't move. Then it is torn off and a new one is printed.
export async function renderReceipt({ name, level, avatarUrl }) {
  const colors = levelColors(level);
  const avatar = avatarUrl ? await loadImage(avatarUrl).catch(() => null) : null;
  const paper = drawPaper(receiptName(name), level, colors, avatar);
  const gif = new GifEncoder(W, H, { repeat: 0, quality: 12 });
  const add = (state, delay) => gif.addFrame(new Uint8Array(drawFrame(paper, colors, state)), W, H, { delay });
  add({}, 1800);
  for (const fall of [12, 50, 130, 260]) add({ fall }, 60);
  add({ shown: 0 }, 350);
  for (let i = 1; i <= STEPS; i++) {
    add({ shown: (i - 0.5) / STEPS, shake: 1 }, 60);
    add({ shown: i / STEPS, shake: -1 }, 90);
  }
  add({}, 8000);
  return gif.finish();
}
