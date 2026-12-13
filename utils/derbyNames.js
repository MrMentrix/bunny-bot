// Item names are matched case-insensitively; a few board names differ from the icon/emoji names.
const ALIASES = new Map([
  ["butter popcorn", "buttered popcorn"],
  ["colorful omelet", "colourful omelet"],
  ["macaroons", "macaroon"],
]);

export function itemKey(name) {
  const key = String(name).trim().toLowerCase();
  return ALIASES.get(key) ?? key;
}

export function itemSlug(name) {
  return itemKey(name).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}
