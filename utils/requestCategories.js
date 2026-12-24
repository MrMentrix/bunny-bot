// Groups the item catalogue by the building that makes it, for the /request pickers.
// Discord select menus hold at most 25 options, so bigger groups are split into numbered pages.
import { ITEMS } from "./itemCatalog.js";
import { GROUPS } from "./requestGroups.js";


export const MAX_OPTIONS = 25;

// [{ id, label, items: [name], icon }] covering every catalogue item exactly once; leftovers land in "Other".
// icon: the item whose picture stands for the category (the first one listed in requestGroups.js).
export function buildCategories(catalogNames = ITEMS.map((i) => i.name)) {
  const known = new Set(catalogNames);
  const used = new Set();
  const groups = GROUPS.map(([label, names]) => [label, names.split("|").filter((n) => known.has(n) && !used.has(n) && used.add(n))]);
  const rest = catalogNames.filter((n) => !used.has(n));
  if (rest.length) groups.push(["Other", rest]);
  const byName = (a, b) => a.localeCompare(b, "en", { sensitivity: "base" });
  groups.sort((a, b) => byName(a[0], b[0]));
  const out = [];
  for (const [label, rawNames] of groups) {
    const names = [...rawNames].sort(byName);
    if (!names.length) continue;
    const pages = Math.ceil(names.length / MAX_OPTIONS);
    const size = Math.ceil(names.length / pages);
    for (let p = 0; p < pages; p++) {
      const items = names.slice(p * size, (p + 1) * size);
      // "Crops A-G" and "Crops H-Z" say more than "Crops (1/2)".
      const range = `${p ? items[0][0] : "A"}-${p === pages - 1 ? "Z" : items.at(-1)[0]}`.toUpperCase();
      out.push({ id: out.length, label: pages > 1 ? `${label} ${range}` : label, group: label, items, icon: p ? items[0] : rawNames[0] });
    }
  }
  return out;
}

export const CATEGORIES = buildCategories();

// Everything that does not come out of a machine.
// (Feed Mill and Smelter belong to the animals and the mine; that also leaves room for a heading in the machine menus.)
const FARM = new Set(["Crops", "Animal Products", "Fruit, Trees & Bushes", "Mine", "Feed Mill", "Smelter", "Other"]);
const PER_MENU = MAX_OPTIONS - 1; // the first option is the heading

// Key of a machine's picture in the emoji map (utils/itemEmojis.js).
export const machineKey = (label) => `machine:${label}`;

// First the farm things (crops first), then all machines from A to Z. icon: the picture shown on the closed menu.
export function buildMenus(categories = CATEGORIES) {
  const farm = categories.filter((c) => FARM.has(c.group)).sort((a, b) => (b.group === "Crops") - (a.group === "Crops"));
  const machines = categories.filter((c) => !FARM.has(c.group));
  const menus = [{ index: 0, categories: farm, label: "Farm: crops, animals, fruit, mine", icon: "Wheat" }];
  const count = Math.ceil(machines.length / PER_MENU);
  const size = Math.ceil(machines.length / count);
  for (let m = 0; m < count; m++) {
    const part = machines.slice(m * size, (m + 1) * size);
    const from = m ? part[0].label[0] : "A";
    const to = m === count - 1 ? "Z" : part.at(-1).label[0];
    menus.push({ index: m + 1, categories: part, label: `Machines ${from}-${to}`, icon: machineKey(m ? "Milkshake Bar" : "Bakery") });
  }
  return menus;
}

export const MENUS = buildMenus();
export const categoryOfItem = (name) => CATEGORIES.find((c) => c.items.includes(name)) ?? null;
