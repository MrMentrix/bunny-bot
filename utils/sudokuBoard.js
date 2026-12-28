// Draws the sudoku board with Hay Day items.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createCanvas, GlobalFonts, loadImage } from "@napi-rs/canvas";
import { SIZE } from "./sudokuPuzzle.js";

const assets = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "assets");
GlobalFonts.registerFromPath(path.join(assets, "fonts", "Shrikhand.ttf"), "Shrikhand");
export const ITEMS = [
  { name: "Bread", file: "bread.png", emoji: "🍞" },
  { name: "Carrot", file: "carrot.png", emoji: "🥕" },
  { name: "Strawberry", file: "strawberry.png", emoji: "🍓" },
  { name: "Cookie", file: "cookie.png", emoji: "🍪" },
  { name: "Corn", file: "corn.png", emoji: "🌽" },
  { name: "Sunflower", file: "sunflower.png", emoji: "🌻" },
];
let icons = null;
const loadIcons = () => (icons ??= Promise.all(ITEMS.map((i) => loadImage(path.join(assets, "hayday-icons", i.file)))));

const S = 84;
const LEFT = 58;
const TOP = 118;
const W = LEFT + S * SIZE + 34;
const H = TOP + S * SIZE + 34;
const INK = "#5b2a45";

// clues and board: 36 numbers; clues have a darker square, so everybody sees what can't be changed. selected: index or null.
export async function drawBoard({ clues, board = clues, selected = null, title = "Hay Day Sudoku" }) {
  const pictures = await loadIcons();
  const c = createCanvas(W, H);
  const x = c.getContext("2d");
  x.fillStyle = "#1a1a1e";
  x.fillRect(0, 0, W, H);
  x.fillStyle = "#fea5d1";
  x.beginPath();
  x.roundRect(0, 0, W, H, 28);
  x.fill();
  x.fillStyle = "#1a1a1e";
  x.textAlign = "center";
  x.font = '36px "Shrikhand"';
  x.fillText(title, W / 2, 56);
  x.font = '24px "Shrikhand"';
  x.fillStyle = INK;
  for (let i = 0; i < SIZE; i++) {
    x.fillText("ABCDEF"[i], LEFT + i * S + S / 2, TOP - 16);
    x.fillText(String(i + 1), LEFT / 2 - 2, TOP + i * S + S / 2 + 9);
  }
  x.fillStyle = "#fffaf2";
  x.beginPath();
  x.roundRect(LEFT - 7, TOP - 7, S * SIZE + 14, S * SIZE + 14, 12);
  x.fill();
  for (let i = 0; i < SIZE * SIZE; i++) {
    const left = LEFT + (i % SIZE) * S;
    const top = TOP + Math.floor(i / SIZE) * S;
    if (clues[i]) {
      x.fillStyle = "#ffd3e5";
      x.fillRect(left, top, S, S);
    }
    if (i === selected) {
      x.fillStyle = "#fff0a8";
      x.fillRect(left, top, S, S);
    }
    if (board[i]) x.drawImage(pictures[board[i] - 1], left + 12, top + 12, S - 24, S - 24);
  }
  const line = (thick, ...p) => {
    x.strokeStyle = thick ? INK : "#e3b6cb";
    x.lineWidth = thick ? 5 : 2;
    x.beginPath();
    x.moveTo(p[0], p[1]);
    x.lineTo(p[2], p[3]);
    x.stroke();
  };
  for (const thick of [false, true])
    for (let i = 0; i <= SIZE; i++) {
      if ((i % 3 === 0) === thick) line(thick, LEFT + i * S, TOP, LEFT + i * S, TOP + SIZE * S);
      if ((i % 2 === 0) === thick) line(thick, LEFT, TOP + i * S, LEFT + SIZE * S, TOP + i * S);
    }
  if (selected !== null) {
    x.strokeStyle = "#e0a400";
    x.lineWidth = 6;
    x.strokeRect(LEFT + (selected % SIZE) * S + 3, TOP + Math.floor(selected / SIZE) * S + 3, S - 6, S - 6);
  }
  return c.encode("png");
}
