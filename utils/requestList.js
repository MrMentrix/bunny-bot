// "Type my list": turns free text such as "5 bacon, 3 blueberry muffin, 10 goat milk" into catalogue items. Pure, no Discord calls.
import { ITEMS, editDistance, findAlias, findClosest, findMatches, normalise, squash } from "./itemCatalog.js";

export const MAX_AMOUNT = 999;
export const MAX_ITEMS = 5; // different items per request
const MAX_CANDIDATES = 25;
const FILLER = new Set(
  ("please pls plz plse i im id we need needs want wants would like love could can may get have give looking for some any a an the of my me us you " +
    "hi hello hey thanks thank thx ty also or just about around pieces piece pcs pc units farm farms request requesting").split(" ")
);
const NUMBER_WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, dozen: 12 };
const SPELLINGS = {
  doughnut: "donut", yoghurt: "yogurt", chilli: "chili", chilly: "chili", omelette: "omelet", colour: "color", colourful: "colorful",
  woolly: "wooly", woollen: "wooly", smoothy: "smoothie", mussle: "mussel",
};

// Same form for singular and plural. Not always a real word ("cookies" and "cookie" -> "cooky"), only used to compare.
function stem(word) {
  let w = word;
  if (w.endsWith("leaves")) w = `${w.slice(0, -3)}f`;
  else if (/(?:ch|sh|x|ss|o)es$/.test(w)) w = w.slice(0, -2);
  else if (w.length > 3 && /[^s]s$/.test(w)) w = w.slice(0, -1);
  w = w.replace(/ie$/, "y").replace(/che$/, "ch").replace(/she$/, "sh");
  return SPELLINGS[w] ?? w;
}
export const stemAll = (words) => words.map((w) => stem(SPELLINGS[w] ?? w));
const plain = (text) => normalise(String(text).replace(/['’‘`´]/g, ""));

const CATALOGUE = ITEMS.map((item) => {
  const words = plain(item.name).split(" ");
  const key = stemAll(words).join("");
  return { name: item.name, words, key, squashed: squash(key) };
});
const byText = new Map(CATALOGUE.map((c) => [c.words.join(" "), c.name]));
const byKey = new Map(CATALOGUE.map((c) => [c.key, c.name]));
const bySquashed = new Map(CATALOGUE.map((c) => [c.squashed, c.name]));
const VOCABULARY = new Set(CATALOGUE.flatMap((c) => c.words));
export const isItemWord = (word) => VOCABULARY.has(known(word));
export const LONGEST = Math.max(...CATALOGUE.map((c) => c.words.length)) + 1; // one more for "pop corn"

// Items with "and" in the name: words before and after it.
const AND_ITEMS = CATALOGUE.filter((c) => c.words.includes("and")).flatMap((c) => {
  const at = c.words.indexOf("and");
  const entry = { name: c.name, before: c.words.slice(0, at), after: c.words.slice(at + 1) };
  // "peanut butter and jelly" is enough for the sandwich.
  return entry.after.length > 1 ? [entry, { ...entry, after: entry.after.slice(0, -1), short: true }] : [entry];
});

export function exact(words) {
  const text = plain(words.join(" "));
  if (!text) return null;
  const key = stemAll(text.split(" ")).join("");
  return byText.get(text) ?? byKey.get(key) ?? bySquashed.get(squash(key)) ?? null;
}

// Letters that may be wrong in one word.
const slack = (word) => (word.length >= 7 ? 2 : word.length >= 4 ? 1 : 0);

// The one item whose whole name is a small typo away; null if there is none or more than one.
export function typo(words) {
  const text = words.join("");
  if (text.length < 4) return null;
  const key = stemAll(words).join("");
  const near = [];
  for (const c of CATALOGUE) {
    if (c.words[0][0] !== text[0] && words.length === 1 && text.length <= 5) continue; // "goat" is not a typo of Oats
    const distance = Math.min(editDistance(text, c.words.join("")), editDistance(key, c.key), editDistance(squash(key), c.squashed));
    // Two wrong letters only if every word still looks like its counterpart ("strawberry pie" is not Strawberry).
    const alike = words.length === c.words.length && words.every((w, i) => editDistance(stem(w), stem(c.words[i])) <= slack(w));
    if (distance <= 1 || (distance === 2 && alike)) near.push({ name: c.name, distance });
  }
  near.sort((x, y) => x.distance - y.distance);
  return near.length && near[1]?.distance !== near[0].distance ? near[0].name : null;
}

// The form of a typed word that occurs in the catalogue ("muffins" -> "muffin").
function known(word) {
  const w = SPELLINGS[word] ?? word;
  const forms = [w, w.replace(/s$/, ""), w.replace(/es$/, ""), w.replace(/ies$/, "y"), w.replace(/y$/, "ies"), stem(w)];
  return forms.find((f) => VOCABULARY.has(f)) ?? w.replace(/([^s])s$/, "$1");
}

// Cuts words into exact item names only ("bacon bread milk"); null if a word is left over.
function split(words) {
  const best = Array(words.length + 1).fill(null);
  best[words.length] = [];
  for (let i = words.length - 1; i >= 0; i--) {
    for (let n = 1; n <= LONGEST && i + n <= words.length; n++) {
      const rest = best[i + n];
      if (!rest || (best[i] && best[i].length <= rest.length + 1)) continue;
      const name = exact(words.slice(i, i + n));
      if (name) best[i] = [name, ...rest];
    }
  }
  return best[0];
}

// -> { names: [...] } (clear), { candidates: [...] } (unclear) or {} (nothing fits). `list`: amounts on both sides, so several items.
export function resolve(words, list = false) {
  const name = exact(words);
  if (name) return { names: [name] };
  const query = words.map(known).join(" ");
  const alias = findAlias(words.join(" ")) ?? findAlias(query);
  const matches = findMatches(query).map((i) => i.name);
  if (alias) return { candidates: [...new Set([alias.name, ...matches])].slice(0, MAX_CANDIDATES), alias: alias.name };
  const parts = split(words);
  if (parts && (list || parts.length > 2)) return { names: parts };
  const near = typo(words);
  if (near && (!matches.length || matches.includes(near))) return { names: [near] };
  if (near) return { candidates: [near, ...matches].slice(0, MAX_CANDIDATES) };
  if (query.length >= 3 && matches.length) {
    // One item left and every typed word starts one of its words ("duck" -> Duck feather).
    const nameWords = plain(matches[0]).split(" ");
    if (matches.length === 1 && query.split(" ").every((w) => nameWords.some((n) => n.startsWith(w)))) return { names: matches };
    return { candidates: matches.slice(0, MAX_CANDIDATES) };
  }
  if (parts) return { candidates: parts }; // two names in a row could also be one unknown item ("chocolate milk")
  const closest = query.length >= 3 ? findClosest(query, MAX_CANDIDATES).map((i) => i.name) : [];
  return closest.length ? { candidates: closest } : {};
}

// --- text -> tokens: { word } | { n, side: "before" | "after" | null } | { sep: "and" | "hard" }
// keepFiller: small words stay in the list as { word, filler: true } (for whole sentences, see requestSentence.js).
export function tokenise(text, { keepFiller = false } = {}) {
  let t = String(text ?? "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/['’‘`´]/g, "");
  // "1. bacon / 2. bread": numbers that only count the lines are not amounts.
  const lines = t.split(/[\r\n]+/).map((l) => l.trim()).filter(Boolean);
  if (lines.length > 1 && lines.every((l, i) => l.match(/^(\d+)[.)]\s*\S/)?.[1] === String(i + 1))) t = lines.map((l) => l.replace(/^\d+[.)]\s*/, "")).join("\n");
  t = t.replace(/icecream/g, "ice cream");
  t = t.replace(/(?<!\d)(\d{1,3}),(\d{3})(?!\d)/g, "$1$2"); // 1,000
  const tokens = [];
  const pattern = /(?<![\p{L}\p{N}])[x×*]\s*(\d+)(?!\d|\s*[x×*])|(\d+)\s*[x×*]|(\d+)|([\p{L}]+)|([,;/|\r\n!?]|(?<!\d)\.(?=\s|$))|([&+])/gu;
  for (const [, after, before, number, word, hard, and] of t.matchAll(pattern)) {
    if (after ?? before ?? number) tokens.push({ n: Number(after ?? before ?? number), side: after ? "after" : before ? "before" : null });
    else if (hard) tokens.push({ sep: "hard" });
    else if (and || ["and", "n", "plus"].includes(word)) tokens.push({ sep: "and" });
    else if (NUMBER_WORDS[word]) tokens.push({ n: NUMBER_WORDS[word], side: null });
    else if (!FILLER.has(word)) tokens.push({ word });
    else if (keepFiller) tokens.push({ word, filler: true });
  }
  return tokens;
}

// Turns "<words> and <words>" that is one item into a single { item } token.
export function joinAndItems(tokens) {
  const isWord = (t) => t?.word && !t.filler;
  const same = (list, words) => list.length === words.length && list.every((t, i) => t.word && (stem(t.word) === stem(words[i]) || (words[i].length >= 4 && editDistance(t.word, words[i]) <= 1)));
  const out = [...tokens];
  for (let i = 0; i < out.length; i++) {
    if (out[i].sep !== "and") continue;
    let from = i;
    while (isWord(out[from - 1])) from--;
    let to = i + 1;
    while (isWord(out[to])) to++;
    const wordsOf = (list) => list.map((t) => t.word);
    for (const { name, before, after, short } of AND_ITEMS) {
      const start = i - before.length;
      const end = i + 1 + after.length;
      if (start < from || end > to || (short && end !== to)) continue;
      if (!same(out.slice(start, i), before) || !same(out.slice(i + 1, end), after)) continue;
      // "bacon and egg sandwich" is Bacon + Egg sandwich, "canned fish and chips" starts with Canned fish.
      if ((end < to && exact(wordsOf(out.slice(i + 1, to)))) || (start > from && exact(wordsOf(out.slice(from, i))))) continue;
      out.splice(start, end - start, { item: name });
      i = start;
      break;
    }
  }
  return out;
}

// Splits at separators. A part that is only a number ("bacon, 5") joins the neighbour it belongs to.
function segments(tokens) {
  const parts = [[]];
  for (const t of tokens) t.sep ? parts.push([]) : parts.at(-1).push(t);
  const filled = parts.filter((p) => p.length);
  const numberFirst = filled[0]?.[0].n !== undefined;
  const out = [];
  let waiting = [];
  for (const part of filled) {
    const onlyNumber = part.every((t) => t.n !== undefined);
    if (onlyNumber && numberFirst) waiting = part;
    else if (onlyNumber && out.length) out.at(-1).push(...part);
    else {
      out.push([...waiting, ...part]);
      waiting = [];
    }
  }
  return out;
}

// One segment -> phrases with the amount before and/or after them.
function phrases(tokens) {
  const parts = [];
  for (const t of tokens) {
    const last = parts.at(-1);
    if (t.n !== undefined) parts.push(t);
    else if (t.item) parts.push({ item: t.item });
    else if (last?.words) last.words.push(t.word);
    else parts.push({ words: [t.word] });
  }
  const isNumber = (p) => p?.n !== undefined;
  // "bacon 5 bread 3": the amounts follow the names. "5 bacon 3 bread" and "bacon 5 bread": they come first.
  const namesFirst = !isNumber(parts[0]) && isNumber(parts.at(-1));
  parts.forEach((p, i) => {
    if (!isNumber(p)) return;
    const prev = parts[i - 1];
    const next = parts[i + 1];
    const hasPrev = prev && !isNumber(prev);
    const hasNext = next && !isNumber(next);
    const wantsPrev = namesFirst || (p.side === "after" && parts[0].side !== "after");
    if (hasPrev && (wantsPrev || !hasNext)) prev.post ??= p.n;
    else if (hasNext) next.pre = p.n;
  });
  return parts.filter((p) => !isNumber(p));
}

// -> { items: [{ name, amount }], unclear: [{ text, amount, candidates, alias? }], unknown: [text], adjusted: [text] }
// adjusted: entries whose amount was outside 1 to 999. The texts only contain letters, digits and spaces.
export function parseList(text) {
  const items = new Map();
  const result = { unclear: [], unknown: [], adjusted: [] };
  const amountOf = (value, label) => {
    const amount = Math.min(MAX_AMOUNT, Math.max(1, value ?? 1));
    if (value !== undefined && amount !== value) result.adjusted.push(label);
    return amount;
  };
  const add = (name, value) => items.set(name, Math.min(MAX_AMOUNT, (items.get(name) ?? 0) + amountOf(value, name)));
  for (const segment of segments(joinAndItems(tokenise(text)))) {
    for (const { item, words, pre, post } of phrases(segment)) {
      const both = pre !== undefined && post !== undefined;
      const found = item ? { names: [item] } : resolve(words, both);
      const label = item ?? words.join(" ").slice(0, 40).trim();
      if (found.names) {
        const { names } = found;
        if (names.length === 1) add(names[0], pre ?? post);
        else names.forEach((name, i) => add(name, i === 0 ? pre : i === names.length - 1 ? post : undefined));
      } else if (found.candidates) {
        result.unclear.push({ text: label, amount: amountOf(pre ?? post, label), candidates: found.candidates, ...(found.alias ? { alias: found.alias } : {}) });
      } else result.unknown.push(label);
    }
  }
  return { items: [...items].map(([name, amount]) => ({ name, amount })), ...result };
}
