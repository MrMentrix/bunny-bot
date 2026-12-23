// Groups the item catalogue by the building that makes it, for the /request pickers.
// Discord select menus hold at most 25 options, so bigger groups are split into numbered pages.
import { ITEMS } from "./itemCatalog.js";
import { GROUPS } from "./requestGroups.js";


export const MAX_OPTIONS = 25;

// [{ id, label, items: [name] }] covering every catalogue item exactly once; leftovers land in "Other".
export function buildCategories(catalogNames = ITEMS.map((i) => i.name)) {
  const known = new Set(catalogNames);
  const used = new Set();
  const groups = GROUPS.map(([label, names]) => [label, names.split("|").filter((n) => known.has(n) && !used.has(n) && used.add(n))]);
  const rest = catalogNames.filter((n) => !used.has(n));
  if (rest.length) groups.push(["Other", rest]);
  const out = [];
  for (const [label, names] of groups) {
    if (!names.length) continue;
    const pages = Math.ceil(names.length / MAX_OPTIONS);
    const size = Math.ceil(names.length / pages);
    for (let p = 0; p < pages; p++) {
      out.push({ id: out.length, label: pages > 1 ? `${label} (${p + 1}/${pages})` : label, items: names.slice(p * size, (p + 1) * size) });
    }
  }
  return out;
}

export const CATEGORIES = buildCategories();
