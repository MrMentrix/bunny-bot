// Builds assets/derby-power-tasks.json: the Power Derby reservation board.
// Only some of the tasks appear in a Power Derby (320-point production tasks), with about half the usual amounts.
// Source: the founder's picture "Power Derby 320 Point Production Tasks" (puzzles312). Usage: node scripts/build-power-items.js
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const POWER = {
  "Banana Bread": 14, "Blackberry Muffin": 11, "Cookie": 14, "Frutti di Mare Pizza": 16, "Potato Bread": 9, "Raspberry Muffin": 14, "Goat Cheese": 9,
  "Syrup": 9, "Butter Popcorn": 14, "Chili Popcorn": 7, "Honey Popcorn": 9, "Bacon and Eggs": 12, "Baked Potato": 9, "Banana Pancakes": 8,
  "Fish and Chips": 7, "Grilled Eggplant": 9, "Grilled Onion": 13, "Hamburger": 7, "Lobster Skewer": 10, "Roasted Tomatoes": 9, "Carrot Pie": 14,
  "Feta Pie": 7, "Pumpkin Pie": 7, "Blue Woolly Hat": 14, "Sweater": 7, "Cotton Shirt": 11, "Carrot Cake": 9, "Pineapple Cake": 7,
  "Red Berry Cake": 10, "Apple Juice": 7, "Pineapple Juice": 14, "Tomato Juice": 9, "Watermelon Juice": 14, "Sesame Ice Cream": 7, "Vanilla Ice Cream": 7,
  "Hot Chocolate": 16, "Raspberry Candle": 7, "Strawberry Candle": 6, "Bright Bouquet": 14, "Rustic Bouquet": 11, "Sesame Brittle": 14, "Toffee": 9,
  "Lemon Curd": 14, "Olive Dip": 6, "Olive Oil": 9, "Sushi Roll": 6, "Mushroom Salad": 13, "Goat Cheese Toast": 9, "Honey Toast": 14,
  "Black Sesame Smoothie": 10, "Cucumber Smoothie": 14, "Green Smoothie": 8, "Mixed Smoothie": 12, "Plum Smoothie": 7, "Hot Dog": 15, "Tofu Dog": 8,
  "Quesadilla": 11, "Taco": 7, "Honey Tea": 12, "Milk Tea": 13, "Orange Tea": 10,
};

// "1 d 21 h" / "3 h" / "45 min" <-> minutes
const toMinutes = (text) => [...text.matchAll(/(\d+)\s*(d|h|min)/g)].reduce((sum, [, n, unit]) => sum + Number(n) * { d: 1440, h: 60, min: 1 }[unit], 0);
function format(total) {
  const m = Math.round(total);
  const d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), min = m % 60;
  return [d && `${d} d`, h && `${h} h`, min && `${min} min`].filter(Boolean).join(" ") || "0 min";
}

const all = JSON.parse(fs.readFileSync(path.join(root, "assets", "derby-max-tasks.json"), "utf8"));
const known = new Set(all.map((i) => i.item));
const missing = Object.keys(POWER).filter((name) => !known.has(name));
if (missing.length) throw new Error(`Not on the board: ${missing.join(", ")}`);
const out = all
  .filter((i) => i.item in POWER)
  .map((i) => ({ ...i, maxQuantity: POWER[i.item], time: format((toMinutes(i.time) * POWER[i.item]) / i.maxQuantity) }));
fs.writeFileSync(path.join(root, "assets", "derby-power-tasks.json"), JSON.stringify(out, null, 2) + "\n");
console.log(`${out.length} items.`);
