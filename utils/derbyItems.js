import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, "..");

export const CHUNK_SIZE = 20;

// Crop tasks are not on the reservation boards.
export const CROPS = new Set([
  "Bell pepper", "Broccoli", "Carrot", "Chili pepper", "Corn", "Cotton", "Cucumber", "Eggplant", "Ginger", "Grapes",
  "Indigo", "Lettuce", "Mint", "Mushroom", "Onion", "Peony", "Pineapple", "Potato", "Pumpkin", "Rice", "Sesame",
  "Soybean", "Strawberry", "Sugarcane", "Sunflower", "Tea leaf", "Tomato", "Watermelon", "Wheat",
]);

let cachedItems = null;

export function loadDerbyItems() {
  if (!cachedItems) {
    cachedItems = JSON.parse(fs.readFileSync(path.join(root, "assets", "derby-max-tasks.json"), "utf8")).filter(
      (entry) => !CROPS.has(entry.item)
    );
  }
  return cachedItems;
}

export function loadDerbyChunks() {
  const items = loadDerbyItems();
  const chunks = [];
  for (let i = 0; i < items.length; i += CHUNK_SIZE) {
    chunks.push(items.slice(i, i + CHUNK_SIZE));
  }
  return chunks;
}
