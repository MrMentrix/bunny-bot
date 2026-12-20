// Builds assets/derby-mystery-tasks.json: the Mystery Derby reservation board.
// Source: the founder's picture "Mystery Derby Production Tasks (maximum quantities)" (puzzles312). Its quantities equal the normal maximum
// quantities, so the board is the matching part of assets/derby-max-tasks.json. Each task is worth 400 points; "totalTime" is the time of the whole task.
// Usage: node scripts/build-mystery-items.js
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const MYSTERY = {
  "Banana Bread": 27, "Blackberry Muffin": 20, "Cookie": 25, "Frutti di Mare Pizza": 29, "Potato Bread": 16, "Raspberry Muffin": 25, "Goat Cheese": 17,
  "Syrup": 17, "Butter Popcorn": 25, "Chili Popcorn": 13, "Honey Popcorn": 17, "Bacon and Eggs": 22, "Baked Potato": 17, "Banana Pancakes": 15,
  "Fish and Chips": 12, "Grilled Onion": 24, "Hamburger": 13, "Lobster Skewer": 19, "Roasted Tomatoes": 17, "Carrot Pie": 25, "Feta Pie": 14,
  "Pumpkin Pie": 13, "Blue Woolly Hat": 25, "Sweater": 13, "Cotton Shirt": 20, "Carrot Cake": 17, "Red Berry Cake": 18, "Apple Juice": 13,
  "Tomato Juice": 17, "Vanilla Ice Cream": 13, "Hot Chocolate": 30, "Raspberry Candle": 12, "Strawberry Candle": 11, "Toffee": 16, "Lemon Curd": 26,
  "Olive Oil": 17, "Sushi Roll": 12, "Goat Cheese Toast": 16, "Honey Toast": 25, "Green Smoothie": 15, "Mixed Smoothie": 22, "Yogurt Smoothie": 14,
  "Hot Dog": 27, "Tofu Dog": 14, "Quesadilla": 20, "Taco": 13, "Honey Tea": 22, "Milk Tea": 23, "Orange Tea": 19,
};
const all = JSON.parse(fs.readFileSync(path.join(root, "assets", "derby-max-tasks.json"), "utf8"));
const byName = new Map(all.map((i) => [i.item, i]));
const problems = Object.entries(MYSTERY).filter(([name, qty]) => byName.get(name)?.maxQuantity !== qty).map(([name, qty]) => `${name}: picture ${qty}, board ${byName.get(name)?.maxQuantity}`);
if (problems.length) throw new Error(`Doesn't match the normal board: ${problems.join("; ")}`);
const out = all.filter((i) => i.item in MYSTERY).map(({ time, ...item }) => ({ ...item, totalTime: time, points: 400 }));
fs.writeFileSync(path.join(root, "assets", "derby-mystery-tasks.json"), JSON.stringify(out, null, 2) + "\n");
console.log(`${out.length} items.`);
