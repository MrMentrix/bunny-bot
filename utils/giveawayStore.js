import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.join(__dirname, "..", "data");
const filePath = path.join(dataDir, "giveaways.json");

// Only a missing file counts as empty. Anything else throws, so a broken file is never overwritten.
function readAll() {
  let text;
  try {
    text = fs.readFileSync(filePath, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return {};
    throw error;
  }
  const data = JSON.parse(text);
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error(`${filePath} has an unexpected format`);
  return data;
}

// Write to a temporary file first, then rename: the real file is always complete.
function writeAll(data) {
  fs.mkdirSync(dataDir, { recursive: true });
  const tmpPath = `${filePath}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2));
  fs.renameSync(tmpPath, filePath);
}

export function getAllGiveaways() {
  return readAll();
}

export function getGiveaway(messageId) {
  return readAll()[messageId] ?? null;
}

export function saveGiveaway(messageId, giveaway) {
  const all = readAll();
  all[messageId] = giveaway;
  writeAll(all);
}

// One change at a time per giveaway.
const queues = new Map();
export function withLock(messageId, task) {
  const result = (queues.get(messageId) ?? Promise.resolve()).then(task);
  const tail = result.catch(() => {}).then(() => {
    if (queues.get(messageId) === tail) queues.delete(messageId);
  });
  queues.set(messageId, tail);
  return result;
}
