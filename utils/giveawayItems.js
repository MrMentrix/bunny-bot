// Finds the items a giveaway prize is about ("20 assorted sugar", "types of pies", "50 shovels"), for the picture.
// Resolves to up to 6 picture files, or null when the prize names nothing known.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const own = (name) => path.join("assets", "giveaway", "items", `${name}.png`);
const MAX = 6;

const singular = (word) =>
  /(ss|us|is)$/.test(word) || word.length < 4 ? word
  : /(berr|cand|cherr|pastr|jell|smooth|cook|brown)ies$/.test(word) ? word.replace(/ies$/, /(smooth|cook|brown)ies$/.test(word) ? "ie" : "y")
  : /axes$/.test(word) ? word.slice(0, -1)
  : /(ch|sh|x|ss|to)es$/.test(word) ? word.slice(0, -2)
  : word.replace(/s$/, "");
const plain = (text) => String(text ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().split(" ").map(singular).join(" ");

const ITEMS = JSON.parse(fs.readFileSync(path.join(root, "assets", "manifest.json"), "utf8"))
  .map(({ name, file }) => ({ key: plain(name), file: file.replace("hayday-icons", "hayday-icons-original") }))
  .sort((a, b) => b.key.length - a.key.length);
const byKey = new Map(ITEMS.map((item) => [item.key, item.file]));

const TOOLS = ["dynamite", "tnt", "shovel", "pickaxe"];
// Words that stand for several items or for something that is not in the item list. Longer phrases first.
const WORDS = [
  ["mining tool", TOOLS.map(own)], ["mine tool", TOOLS.map(own)], ["farm tool", ["saw", "axe"].map(own)],
  ["tool", ["axe", "shovel", "pickaxe", "saw", "dynamite", "tnt"].map(own)],
  ["bem", ["bolt", "tape", "plank"].map(own)], ["sem", ["nail", "screw", "panel"].map(own)], ["lem", ["deed", "mallet", "stake"].map(own)],
  ["duct tape", [own("tape")]], ["wood panel", [own("panel")]], ["wooden panel", [own("panel")]], ["land deed", [own("deed")]], ["marker stake", [own("stake")]], ["mussel meat", [own("mussel")]], ["mussel", [own("mussel")]],
  ...["bolt", "plank", "nail", "screw", "deed", "mallet", "stake", "dynamite", "tnt", "shovel", "pickaxe", "saw", "axe", "coin", "diamond"].map((name) => [name, [own(name)]]),
];
const SUGAR = ["white sugar", "brown sugar", "syrup"].map((key) => byKey.get(key)).filter(Boolean);

// Every item whose name ends with the word ("pie": apple pie, bacon pie, ...), spread over the list.
function family(word) {
  const files = ITEMS.filter((item) => item.key === word || item.key.endsWith(` ${word}`)).map((item) => item.file).sort();
  if (files.length < 2) return null;
  return files.length <= MAX ? files : Array.from({ length: MAX }, (_, i) => files[Math.floor((i * files.length) / MAX)]);
}

export function itemsFor(prize) {
  let text = ` ${plain(prize)} `;
  const groups = [];
  const take = (phrase, files) => {
    if (!files || !text.includes(` ${phrase} `)) return;
    text = text.replace(` ${phrase} `, " | ");
    groups.push(files);
  };
  // "types of bread" means all kinds, "20 bread" means the item Bread.
  for (const [, two, one] of [...text.matchAll(/ (?:assorted|mixed|random|different|various|any|type of|kind of) (?=(\w+ \w+)?)(\w+)/g)]) {
    if (one === "sugar") take(one, SUGAR);
    else if (two && family(two)) take(two, family(two));
    else take(one, family(one));
  }
  for (const phrase of ["ice cream", "essential oil"]) take(phrase, ITEMS.some((i) => i.key !== phrase && text.includes(` ${i.key} `) && i.key.endsWith(phrase)) ? null : family(phrase));
  for (const [phrase, files] of WORDS) take(phrase, files);
  for (const { key, file } of ITEMS) take(key, [file]);
  take("sugar", SUGAR);
  const words = text.split(" ").filter((word) => /^[a-z]{3,}$/.test(word));
  for (const word of words) take(word, family(word));
  // One item of every group first, so each part of the prize is visible.
  const files = [];
  for (let i = 0; i < MAX; i++) for (const group of groups) if (group[i] && !files.includes(group[i])) files.push(group[i]);
  return files.length ? files.slice(0, MAX).map((file) => path.join(root, file)) : null;
}
