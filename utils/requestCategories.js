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
      out.push({ id: out.length, label: pages > 1 ? `${label} (${p + 1}/${pages})` : label, items: names.slice(p * size, (p + 1) * size), icon: p ? names[p * size] : rawNames[0] });
    }
  }
  return out;
}

export const CATEGORIES = buildCategories();

const letterOf = (c) => c.label[0].toUpperCase();

// Splits the (alphabetical) categories into menus of at most 25, breaking where the first letter changes if possible.
export function buildMenus(categories = CATEGORIES) {
  const count = Math.ceil(categories.length / MAX_OPTIONS);
  const menus = [];
  let start = 0;
  for (let m = 0; m < count; m++) {
    const left = count - m;
    let end = left === 1 ? categories.length : start + Math.ceil((categories.length - start) / left);
    if (left > 1) {
      // Move the cut to the nearest letter change (within the 25 limit, leaving room for the remaining menus).
      const ok = (e) => e - start <= MAX_OPTIONS && e > start && categories.length - e <= (left - 1) * MAX_OPTIONS && letterOf(categories[e - 1]) !== letterOf(categories[e]);
      for (let d = 0; d <= 6; d++) {
        if (ok(end - d)) { end -= d; break; }
        if (ok(end + d)) { end += d; break; }
      }
    }
    const part = categories.slice(start, end);
    const a = letterOf(part[0]);
    const b = letterOf(part.at(-1));
    menus.push({ index: m, categories: part, label: a === b ? `Categories ${a}` : `Categories ${a}-${b}` });
    start = end;
  }
  return menus;
}

export const MENUS = buildMenus();
export const categoryOfItem = (name) => CATEGORIES.find((c) => c.items.includes(name)) ?? null;
