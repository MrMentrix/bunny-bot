import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, "..");

export const CHUNK_SIZE = 20;

const FILES = { normal: "derby-max-tasks.json", power: "derby-power-tasks.json", mystery: "derby-mystery-tasks.json" };
const cachedItems = {};

// mode: "normal" (all tasks), "power" (the Power Derby tasks with their smaller amounts) or "mystery" (the Mystery Derby tasks).
export function loadDerbyItems(mode = "normal") {
  const key = mode in FILES ? mode : "normal";
  cachedItems[key] ??= JSON.parse(fs.readFileSync(path.join(root, "assets", FILES[key]), "utf8"));
  return cachedItems[key];
}

export function loadDerbyChunks(mode = "normal") {
  const items = loadDerbyItems(mode);
  // The power and mystery boards are split evenly, so the last picture isn't left with a single item.
  const size = mode === "power" || mode === "mystery" ? Math.ceil(items.length / Math.ceil(items.length / CHUNK_SIZE)) : CHUNK_SIZE;
  const chunks = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}
