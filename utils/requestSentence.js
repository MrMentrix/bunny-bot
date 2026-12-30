// Finds a request in a normal chat message ("can someone give me 6 fish fillets and 2 bacon"). Pure, no Discord calls.
// Every clause is a request, an offer or neither; items are only taken from requests and from messages that are nothing but a list.
import { CHAT_ITEMS, editDistance, normalise } from "./itemCatalog.js";
import { parseTags } from "./farmTags.js";
import { LONGEST, MAX_AMOUNT, MAX_ITEMS, exact, isItemWord, joinAndItems, resolve, stemAll, tokenise, typo } from "./requestList.js";

const MAX_LENGTH = 600;
const MAX_CHOICES = 5;

// --- what kind of clause is it? ---
const SOMEONE = "(?:any|some|every)(?:one|body)|who|yall|you|u";
const pattern = (...parts) => new RegExp(`\\b(?:${parts.join("|")})\\b`);

// Questions, thanks, things that are over: never a request.
const NOTHING = [
  /^(?:(?:hey|hi|hello|so|and|ok|okay|oh)\s+)*(?:how|what|whats|why|when|where)\b/,
  /\b(?:thanks|thank you|thank u|thank|thx|ty|tysm)\b.*\bfor\b/,
  pattern("(?:dont|do not|doesnt|didnt|not|never|no longer|nobody|noone)(?: \\w+)? (?:need|needs|needing|want|wants|looking)", "ate|eaten|finished|collected|delivered|earned|won|already", "tell me|what|how (?:much|many|long)|costs?|worth|price"),
  /\bdont (?:take|buy|send|give)\b/,
  /^wan(?:t|na)\b.*\?$/, // "want 5 bacon?"
];
// Offers that also start like a question ("anyone need 5 bacon?", "you can have 5 bacon", "in my shop").
const CLEAR_OFFER = pattern(
  `(?:${SOMEONE})(?: (?:else|here|still|also|really|might|does|do|would|that|who|to|can|could))* (?:needs?|needing|wants?|use|takes?|likes?|interested|looking)`,
  "(?:you|u|yall|anyone) can (?:have|take|get|buy|grab)(?! me| us)",
  "(?:in|from|at|to|visit|check|check out) my (?:\\w+ )?(?:shop|store|rss|stand)"
);
const ASKS_OTHERS = pattern(
  `(?:any|some)(?:one|body)(?: (?:else|here|please|pls|kindly|who|that|out|there|is|are))* (?:can|could|has|have|got|selling|with|willing|able|gives?|sells?|spare|put|send|help)`,
  "(?:can|could|would|will) (?:(?:any|some)(?:one|body)|you|u|yall)",
  "who (?:has|have|can|could|got)",
  "you (?:guys )?(?:have|got)"
);
const OFFER = [
  /^(?:just )?(?:got|put|sent|gave|sold|added)\b/,
  /(?<!\b(?:can|could|may|might|should|do) )\b(?:i|we) (?:(?:only|still|just|also|now|currently) )*(?:have|had|got|made|put|sold|sent|gave|bought|found|picked)\b(?! an? (?:\w+ )?(?:boat|truck|order|task|derby|event))/,
  pattern(
    "ive",
    "(?:i|we) (?:can|could|will|would|want to|wanna|gonna|am|like to|love to)(?: \\w+){0,2} (?:give|sell|spare|offer|donate|share|send|put|help|bring|make|do|swap)",
    "ill (?:\\w+ )?(?:give|sell|spare|offer|donate|share|send|put|help|bring|make|do|take|swap)",
    "im (?:\\w+ )?(?:giving|selling|offering|making|putting|sending)",
    "to (?:give|sell|donate|offer|share)(?! me| us)",
    "(?:want|like|love|happy|glad) to help",
    "for (?:sale|free)|on sale|selling|giving away|give away|up for grabs|trade|trading|swap|swapping",
    "here (?:is|are|you)|heres|in the shop|(?:take|buy|grab) (?:my|some|these|them)|please (?:take|buy)|come (?:buy|get|grab)"
  ),
];
const REQUEST = pattern(
  "needs?|needing|want|wants|wanted|wanna|looking (?:for|to)|look for|search(?:ing)?(?: for)?|seeking|lf|iso|in search",
  "please|pls|plz|plse|request|requesting|asking for|could use|would (?:like|love)|id (?:like|love)|appreciate|short|missing|lacking|any chance|would be (?:great|nice|lovely|amazing|awesome|good|perfect)",
  "(?:give|send|sell|bring|lend) (?:me|us)|(?:can|could|may) (?:i|we)|help(?: \\w+){0,2} with|help|desperate|buy|buying"
);
export function clauseKind(clause) {
  if (NOTHING.some((p) => p.test(clause)) || CLEAR_OFFER.test(clause)) return "no";
  if (ASKS_OTHERS.test(clause)) return "request";
  if (OFFER.some((p) => p.test(clause))) return "no";
  return REQUEST.test(clause) ? "request" : "none";
}

// "I have 2 farms and I need 5 bacon, thanks" -> three clauses.
const ACTIONS_ON_ITEMS = "get|buy|have|borrow|ask|request|order|find|trade|swap|give|sell|donate|offer|share|spare|send|receive|collect|help|me|us|my|the|a|any\\w+|some\\w+";
export function clausesOf(text) {
  return String(text)
    .normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/['’‘`´]/g, "")
    .replace(/\?+/g, "?\n").replace(/[!;]+|(?<!\d)\.+(?=\s|$)|(?<=\d)\.+(?=\s*$)/gm, "\n")
    .replace(/[^\S\n]+/g, " ")
    .replace(/,? (?:and )?(?=(?:but|because|cause|cuz|bc|so|if|thanks?|thx|ty|tysm)\b)/g, "\n")
    .replace(/ ?, ?(?=(?:and )?(?:i|im|ill|ive|id|my|we|you|u|can|could|will|need|want|looking|any(?:one|body)|some(?:one|body)|does|do|have|come|also|who)\b)/g, "\n")
    .replace(/ and (?=(?:also |then |now )?(?:i|im|ill|ive|we|need|want|can|could|have|looking|my|you)\b)/g, "\n")
    .replace(new RegExp(` (?=to (?!(?:${ACTIONS_ON_ITEMS})\\b))`, "g"), "\n") // "5 eggs to make 3 cakes": the cakes are not needed
    .split("\n").map((c) => c.trim()).filter(Boolean);
}

// --- items and amounts in one clause ---
// A number next to one of these words counts something else, or things the catalogue does not have.
const wordSet = (text) => new Set(text.split(" "));
const NOT_ITEMS = wordSet(
  "min mins minute minutes hour hours hr hrs h sec secs second seconds day days week weeks month months year years am pm oclock time times " +
    "farm farms level levels lvl lvls people person persons member members player players friend friends neighbor neighbors neighbour neighbours helper helpers " +
    "point points task tasks coin coins diamond diamonds dollar dollars xp boat boats truck trucks train trains crate crates box boxes order orders ticket tickets slot slots spot spots " +
    "derby derbies account accounts percent k st nd rd th thing things item items question questions voucher vouchers place places star stars message messages " +
    "plank planks nail nails screw screws bolt bolts brick bricks tape tapes panel panels tnt dynamite saw saws axe axes shovel shovels pickaxe pickaxes deed deeds mallet mallets permit permits bem bems sem sems win wins"
);
const BEFORE_OTHER = wordSet("level levels lvl lv at in by until till before after since under over age aged number no nr season derby from every my your his her their");
// Words that end an item name ("5 bacon by tonight").
const ENDS = wordSet("by in on at to with from is are was were be as if or it this that these those today tonight tomorrow now asap so right when who per up out off");
const LINKING = wordSet("more extra another spare additional fresh new big whole full x");
const NOT_IN_LIST = wordSet("you have get give me my also may could can us we i");

// Items that only exist here: same comparison as for the catalogue, one wrong letter allowed.
const OWN = CHAT_ITEMS.map((i) => ({ name: i.name, words: normalise(i.name).split(" ") })).map((i) => ({ ...i, key: stemAll(i.words).join("") }));
const own = (words) => OWN.find((i) => i.words.length === words.length && editDistance(stemAll(words).join(""), i.key) <= 1)?.name;
const exactName = (words) => exact(words) ?? own(words) ?? null;

// "iorn bar": two neighbouring letters swapped.
function swapped(words) {
  for (const [i, w] of words.entries()) {
    for (let k = 0; w.length >= 4 && k < w.length - 1; k++) {
      const name = exactName(words.with(i, w.slice(0, k) + w[k + 1] + w[k] + w.slice(k + 2)));
      if (name) return name;
    }
  }
  return null;
}
const closeName = (words) => typo(words) ?? swapped(words);

// The item at the start of the words: { name, length }, { text, candidates, length } or null.
function itemAt(words) {
  const max = Math.min(LONGEST, words.length);
  for (let n = max; n >= 1; n--) {
    const part = words.slice(0, n);
    const name = exactName(part) ?? (part.at(-1).length >= 3 ? closeName(part) : null);
    if (!name) continue;
    if (n === words.length) return { name, length: n };
    // "bacon pi" is a Bacon pie, "strawberry pie" is not a Strawberry.
    const longer = resolve(words.slice(0, n + 1));
    if (longer.names?.length === 1) return { name: longer.names[0], length: n + 1 };
    if (isItemWord(words[n])) {
      const candidates = longer.candidates ?? [...new Set([name, ...(resolve([words[n]]).candidates ?? [])])];
      return { text: words.slice(0, n + 1).join(" "), candidates, length: n + 1 };
    }
    return { name, length: n };
  }
  for (let n = max; n >= 1; n--) {
    const part = words.slice(0, n);
    if (part.join("").length < 3) continue;
    const { names, candidates = [] } = resolve(part);
    if (names?.length === 1 && part.join("").length >= 4) return { name: names[0], length: n };
    const stems = stemAll(part);
    const all = [...new Set([...OWN.filter((i) => stems.every((s) => i.words.some((w) => w.startsWith(s)))).map((i) => i.name), ...(names ?? []), ...candidates])];
    if (all.length) return { text: part.join(" "), candidates: all, length: n };
  }
  return null;
}

// Clause -> list of { n, side } | { name } | { text, candidates } | { sep } | { filler } | { other }.
function elementsOf(clause) {
  const tokens = joinAndItems(tokenise(clause, { keepFiller: true }).map((t) => (LINKING.has(t.word) ? { ...t, filler: true } : t)));
  const out = [];
  let skipping = false; // after "for": what the items are for
  const wordsFrom = (i) => {
    const words = [];
    while (tokens[i]?.word && !tokens[i].filler && !NOT_ITEMS.has(tokens[i].word) && !ENDS.has(tokens[i].word)) words.push(tokens[i++].word);
    return words;
  };
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.sep) skipping = false;
    if (skipping) continue;
    const last = out.findLast((e) => !e.filler);
    if (t.sep) out.push({ sep: true });
    else if (t.item) out.push({ name: t.item });
    else if (t.n !== undefined) {
      const other = !t.n || NOT_ITEMS.has(tokens[i + 1]?.word) || BEFORE_OTHER.has(tokens[i - 1]?.word);
      out.push(other ? { other: true } : { n: t.n, side: t.side });
    } else if (t.word === "a" || t.word === "an") {
      const words = wordsFrom(i + 1);
      const isItem = tokens[i + 1]?.item || Array.from({ length: Math.min(LONGEST, words.length) }, (_, k) => words.slice(0, k + 1)).some(exactName);
      out.push(isItem ? { n: 1, side: null, article: true } : { filler: t.word });
    } else if (t.filler) {
      if (t.word === "for" && out.some((e) => e.name || e.candidates)) {
        skipping = true;
        out.push({ other: true });
      } else out.push({ filler: t.word });
    } else {
      const words = wordsFrom(i);
      let hit = null;
      if (words.length && last?.n !== undefined) hit = itemAt(words);
      else if (words.length) {
        for (let n = Math.min(LONGEST, words.length); n >= 1 && !hit; n--) if (exactName(words.slice(0, n))) hit = { name: exactName(words.slice(0, n)), length: n };
        // "iorn bar x10": a small typo is fine when the number follows directly.
        if (!hit && tokens[i + words.length]?.n !== undefined && closeName(words)) hit = { name: closeName(words), length: words.length };
      }
      if (hit) i += hit.length - 1;
      out.push(hit ?? { other: true });
    }
  }
  return out;
}

const isItem = (e) => Boolean(e?.name || e?.candidates);

// Gives every item its amount; items without a number only count as 1 when they are part of a list ("3 cookies and bacon").
function pair(elements) {
  const parts = [[]];
  for (const e of elements) {
    if (e.sep) parts.push([]);
    else if (!e.filler) parts.at(-1).push(e);
  }
  for (const part of parts) {
    const known = part.filter((e) => !e.other);
    const namesFirst = isItem(known[0]) && known.at(-1).n !== undefined;
    const numbersFirst = known[0]?.n !== undefined;
    part.forEach((e, i) => {
      if (!isItem(e)) return;
      const before = part[i - 1];
      const after = part[i + 1];
      const follows = after?.n !== undefined && !after.article && elements[elements.indexOf(e) + 1] === after;
      if (before?.n !== undefined && !before.used && !namesFirst) Object.assign(e, { amount: before.n }), (before.used = true);
      else if (follows && !numbersFirst && (namesFirst || after.side === "after" || !isItem(part[i + 2]))) Object.assign(e, { amount: after.n }), (after.used = true);
    });
  }
  const alone = (part) => part.length === 1 && part[0].name && !part[0].amount;
  const counted = (e) => e?.amount;
  for (let i = 1; i < parts.length; i++) if (alone(parts[i]) && counted(parts[i - 1].at(-1))) parts[i][0].amount = 1;
  for (let i = parts.length - 2; i >= 0; i--) if (alone(parts[i]) && counted(parts[i + 1].find(isItem))) parts[i][0].amount = 1;
  return parts.flat().filter((e) => isItem(e) && e.amount);
}

// Nothing but items and numbers, with a real number ("10x iron bar", "3 cookies, 2 bacon").
const isPureList = (elements) =>
  elements.some((e) => e.n !== undefined && !e.article) && elements.every((e) => !e.other && !e.candidates && !NOT_IN_LIST.has(e.filler));

// "#ABC123XY" in a message; words such as "#bunnies" are not tags.
export function tagIn(text) {
  for (const [, tag] of String(text).replace(/<[^>]*>|https?:\S+/g, " ").matchAll(/(?<![\w#&])#([a-z0-9]{5,12})(?![\w-])/gi)) {
    if (/[a-z]/i.test(tag) && (/\d/.test(tag) || tag === tag.toUpperCase())) return parseTags(tag)[0];
  }
  return null;
}

// -> { items: [{ name, amount }], unclear: [{ text, amount, candidates }], left: [names], tag } or null if it is no request.
// left: items over the limit of different items per request.
export function readRequest(text) {
  const clean = String(text ?? "").slice(0, MAX_LENGTH).replace(/<[^>\n]*>|https?:\S+/g, " ").replace(/(?<![\w#&])#[a-z0-9]{3,12}(?![\w-])/gi, " ");
  const items = new Map();
  const unclear = [];
  const left = new Set();
  const lines = clean.split(/[\r\n]+/);
  let asked = false; // "I need:" and then one item per line
  for (const line of lines) {
    for (const [k, clause] of clausesOf(line).entries()) {
      const kind = clauseKind(clause);
      if (kind === "no") {
        asked = false;
        continue;
      }
      const elements = elementsOf(clause);
      const found = pair(elements); // also marks which numbers were used
      const listLine = asked && k === 0 && isItem(elements.find((e) => !e.filler && e.n === undefined)) && elements.some((e) => e.n !== undefined);
      if (kind === "request") asked = true;
      else if (!isPureList(elements) && !listLine) continue;
      for (const { name, amount, text: typed, candidates } of found) {
        const wanted = Math.min(MAX_AMOUNT, amount);
        if (!name) unclear.push({ text: typed.slice(0, 40), amount: wanted, candidates: candidates.slice(0, MAX_CHOICES) });
        else if (items.has(name) || items.size < MAX_ITEMS) items.set(name, Math.min(MAX_AMOUNT, (items.get(name) ?? 0) + wanted));
        else left.add(name);
      }
    }
  }
  if (!items.size && !unclear.length) return null;
  const room = MAX_ITEMS - items.size;
  for (const { text: typed } of unclear.slice(room)) left.add(typed);
  return { items: [...items].map(([name, amount]) => ({ name, amount })), unclear: unclear.slice(0, room), left: [...left], tag: tagIn(text) };
}
