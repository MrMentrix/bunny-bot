import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { itemKey } from "./derbyNames.js";
import { createCanvas, GlobalFonts, loadImage } from "@napi-rs/canvas";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, "..");

const FONT_DIR = "/usr/share/fonts/truetype/dejavu";
let fontsRegistered = false;

function ensureFonts() {
  if (fontsRegistered) return;
  GlobalFonts.registerFromPath(`${FONT_DIR}/DejaVuSans-Bold.ttf`, "DejaVu Sans Bold");
  GlobalFonts.registerFromPath(`${FONT_DIR}/DejaVuSans.ttf`, "DejaVu Sans");
  fontsRegistered = true;
}

const manifest = JSON.parse(fs.readFileSync(path.join(root, "assets", "manifest.json"), "utf8"));
const fileByName = new Map(manifest.map((m) => [itemKey(m.name), m.file]));
const iconCache = new Map();

async function getIcon(itemName) {
  if (iconCache.has(itemName)) return iconCache.get(itemName);
  const file = fileByName.get(itemKey(itemName));
  if (!file) return null;
  const img = await loadImage(path.join(root, file));
  iconCache.set(itemName, img);
  return img;
}

const BRAND = "#f25ff7";
const BG = "#1e1a21";
const HEADER_BG = "#18141a";
const ROW_A = "#28232b";
const ROW_B = "#231f26";
const TEXT = "#f0ebf2";
const SUBTEXT = "#beb4be";
const CLAIMED_BG = "#3a915c";
const OPEN_BG = "#463e4a";
const BORDER = "#463c48";

const ROW_H = 56;
const COL_MACHINE = 130;
const COL_ICON = 60;
const COL_ITEM = 250;
const COL_LEVEL = 70;
const COL_TIME = 120;
const COL_QTY = 80;
const COL_STATUS = 180;
const COL_TOTAL = 130; // only on boards whose items have "totalTime" (Mystery)
const PAD = 20;
const HEADER_H = 34;
const COL_W = COL_MACHINE + COL_ICON + COL_ITEM + COL_LEVEL + COL_TIME + COL_QTY + COL_STATUS;

function roundRectPath(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// Splits a machine name into lines that fit the machine column.
function wrap(ctx, text, maxWidth) {
  const lines = [];
  let line = "";
  for (const word of text.split(" ")) {
    const next = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(next).width > maxWidth) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

// One column of up to 20 rows: machine | item | level | production time of ONE item | max quantity | status.
async function drawColumn(ctx, originX, items, reservedCounts, progress = [], showTotal = false) {
  const colW = COL_W + (showTotal ? COL_TOTAL : 0);
  ctx.fillStyle = HEADER_BG;
  ctx.fillRect(originX, PAD, colW, HEADER_H);
  ctx.fillStyle = SUBTEXT;
  ctx.font = '14px "DejaVu Sans"';
  let hx = originX;
  for (const [label, width] of [
    ["Machine", COL_MACHINE + COL_ICON],
    ["Item", COL_ITEM],
    ["Lvl", COL_LEVEL],
    ["Time", COL_TIME],
    ["Qty", COL_QTY],
    ...(showTotal ? [["Total", COL_TOTAL]] : []),
    ["Status", COL_STATUS],
  ]) {
    ctx.fillText(label, hx + 8, PAD + 22);
    hx += width;
  }

  const top = PAD + HEADER_H;
  let y = top;
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    ctx.fillStyle = i % 2 === 0 ? ROW_A : ROW_B;
    ctx.fillRect(originX, y, colW, ROW_H);

    let x = originX + COL_MACHINE;
    const icon = await getIcon(item.item);
    if (icon) {
      const size = 40;
      ctx.drawImage(icon, x + (COL_ICON - size) / 2, y + (ROW_H - size) / 2, size, size);
    }
    x += COL_ICON;

    ctx.fillStyle = TEXT;
    ctx.font = '17px "DejaVu Sans"';
    ctx.fillText(item.item, x, y + ROW_H / 2 + 6);
    x += COL_ITEM;

    ctx.fillStyle = SUBTEXT;
    ctx.fillText(String(item.level ?? ""), x + 8, y + ROW_H / 2 + 6);
    x += COL_LEVEL;

    ctx.fillText(item.prodTime ?? item.time, x, y + ROW_H / 2 + 6);
    x += COL_TIME;

    ctx.fillStyle = BRAND;
    ctx.fillText(String(item.maxQuantity), x, y + ROW_H / 2 + 6);
    x += COL_QTY;

    if (showTotal) {
      ctx.fillStyle = TEXT;
      ctx.fillText(item.totalTime ?? "", x, y + ROW_H / 2 + 6);
      x += COL_TOTAL;
    }

    const count = reservedCounts[i] ?? 0;
    const btnW = COL_STATUS - 30;
    const btnH = 36;
    const bx = x + 10;
    const by = y + (ROW_H - btnH) / 2;
    roundRectPath(ctx, bx, by, btnW, btnH, 10);
    if (count > 0) {
      ctx.fillStyle = CLAIMED_BG;
      ctx.fill();
      ctx.fillStyle = TEXT;
    } else {
      ctx.fillStyle = OPEN_BG;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = BRAND;
      ctx.stroke();
      ctx.fillStyle = SUBTEXT;
    }
    const { done = 0, going = 0 } = progress[i] ?? {};
    const note = done ? ` · ${done} done` : going ? ` · ${going} going` : "";
    const label = count > 0 ? (note ? `×${count}${note}` : `Reserved ×${count}`) : "Unreserved";
    ctx.font = '14px "DejaVu Sans"';
    const tw = ctx.measureText(label).width;
    ctx.fillText(label, bx + (btnW - tw) / 2, by + btnH / 2 + 5);

    y += ROW_H;
    ctx.strokeStyle = BORDER;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(originX + COL_MACHINE, y);
    ctx.lineTo(originX + colW, y);
    ctx.stroke();
  }

  // The machine of each run of items, written once and centred over its rows, with a line between machines.
  ctx.font = '15px "DejaVu Sans Bold"';
  for (let start = 0; start < items.length; ) {
    let end = start;
    while (end < items.length && items[end].building === items[start].building) end++;
    const runTop = top + start * ROW_H;
    const runH = (end - start) * ROW_H;
    ctx.fillStyle = HEADER_BG;
    ctx.fillRect(originX, runTop, COL_MACHINE, runH);
    const lines = wrap(ctx, items[start].building ?? "", COL_MACHINE - 16);
    ctx.fillStyle = TEXT;
    lines.forEach((line, n) => {
      const w = ctx.measureText(line).width;
      ctx.fillText(line, originX + (COL_MACHINE - w) / 2, runTop + runH / 2 + (n - (lines.length - 1) / 2) * 20 + 5);
    });
    ctx.strokeStyle = BRAND;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(originX, runTop + runH);
    ctx.lineTo(originX + colW, runTop + runH);
    ctx.stroke();
    start = end;
  }
}

export async function renderDerbyChunk(chunk, reservedCounts, progress = []) {
  ensureFonts();
  const showTotal = chunk.some((item) => item.totalTime);
  const width = PAD * 2 + COL_W + (showTotal ? COL_TOTAL : 0);
  const height = PAD + HEADER_H + ROW_H * chunk.length + PAD;

  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = BG;
  ctx.fillRect(0, 0, width, height);
  await drawColumn(ctx, PAD, chunk, reservedCounts, progress, showTotal);
  return canvas.encode("png");
}
