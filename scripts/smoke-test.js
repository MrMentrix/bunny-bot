// Smoke test: loads every module without logging in to Discord. Run: node scripts/smoke-test.js
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
let failed = 0;

for (const dir of ["config", "utils", "commands"]) {
  for (const file of fs.readdirSync(path.join(root, dir)).filter((f) => f.endsWith(".js"))) {
    try {
      const mod = await import(pathToFileURL(path.join(root, dir, file)).href);
      if (dir === "commands" && !(mod.data?.name && typeof mod.execute === "function")) {
        throw new Error("command needs data.name and execute()");
      }
      console.log(`ok   ${dir}/${file}`);
    } catch (error) {
      failed++;
      console.error(`FAIL ${dir}/${file}: ${error.message}`);
    }
  }
}

const { threadNameFor } = await import(pathToFileURL(path.join(root, "utils/threadsOnly.js")).href);
const fakeMsg = { member: { displayName: "Anna" }, author: { username: "anna" }, content: "x".repeat(300) };
if (threadNameFor(fakeMsg).length > 100) { failed++; console.error("FAIL threadNameFor too long"); }

const { requestTitle, withState } = await import(pathToFileURL(path.join(root, "utils/requestForum.js")).href);
const long = Array.from({ length: 5 }, (_, i) => ({ name: "Very long item name number " + i, amount: 999 }));
if (requestTitle([{ name: "Apple", amount: 1 }, { name: "Bread", amount: 2 }]) !== "Apple x1, Bread x2") { failed++; console.error("FAIL requestTitle"); }
if (requestTitle(long).length > 100) { failed++; console.error("FAIL requestTitle too long"); }
const avail = [{ id: "1", name: "Open" }, { id: "2", name: "Helping" }, { id: "3", name: "Done" }, { id: "9", name: "Other" }];
if (withState(["1", "9"], avail, "Helping").join() !== "9,2" || withState([], avail, "Open").join() !== "1") { failed++; console.error("FAIL withState"); }

const { isCompletedTitle, guidePayload } = await import(pathToFileURL(path.join(root, "utils/requestForum.js")).href);
if (!isCompletedTitle("✅ Completed") || isCompletedTitle("Apple request") || isCompletedTitle(undefined)) { failed++; console.error("FAIL isCompletedTitle"); }
guidePayload(null).embeds[0].toJSON();
const { shouldClose } = await import(pathToFileURL(path.join(root, "utils/requestForum.js")).href);
const at = 1798106643000, post = { id: "1", archived: false, appliedTags: ["3"], lastMessageId: String((BigInt(at) - 1420070400000n) << 22n) };
if (!shouldClose(post, "3", at + 600000) || shouldClose(post, "3", at + 1000) || shouldClose({ ...post, appliedTags: ["1"] }, "3", at + 600000) || shouldClose({ ...post, archived: true }, "3", at + 600000)) { failed++; console.error("FAIL shouldClose"); }
const { renderForumStrip } = await import(pathToFileURL(path.join(root, "utils/itemCatalog.js")).href);
const { loadImage } = await import("@napi-rs/canvas");
for (const n of [1, 2, 3, 4, 5]) {
  const img = await loadImage(await renderForumStrip(["Steamed Mussels", "Apple", "Bread", "Bacon", "Wheat"].slice(0, n).map((name) => ({ name, amount: 999 }))));
  if (img.width !== 100 + (n % 2 ? n : n + 1) * 300 || img.height !== 200) { failed++; console.error("FAIL renderForumStrip"); }
}
if ((await renderForumStrip([{ name: "No such item", amount: 1 }])) !== null) { failed++; console.error("FAIL renderForumStrip empty"); }

const { afterBump, isBump, buildReminder } = await import(pathToFileURL(path.join(root, "utils/bumpReminder.js")).href);
const bump = { author: { id: "302050872383242240" }, content: "", embeds: [{ description: "Bump done! :thumbsup:" }] };
if (!isBump(bump) || isBump({ ...bump, author: { id: "1" } }) || isBump({ ...bump, embeds: [{ description: "Please wait another 60 minutes" }] })) { failed++; console.error("FAIL isBump"); }
if (afterBump({ lastBump: 5 }, 9).dueAt !== 9 + 7200000 || afterBump({ lastBump: 9, dueAt: 1 }, 5).dueAt !== 1) { failed++; console.error("FAIL afterBump"); }
buildReminder().embeds[0].toJSON();

const log = await import(pathToFileURL(path.join(root, "utils/ticketLog.js")).href);
if (log.openFor(60000) !== "1 minute" || log.openFor(7200000) !== "2 hours" || log.openFor(3 * 864e5) !== "3 days") { failed++; console.error("FAIL openFor"); }
log.buildLogCard({ typeKey: "application", typeLabel: "Join", creatorId: "1", closedById: "2", openedAt: 0 }).toJSON();
const { TICKET_TYPES } = await import(pathToFileURL(path.join(root, "config/ticketTypes.js")).href);
for (const key of Object.keys(TICKET_TYPES)) if (!fs.existsSync(log.cardFiles(key)[0]?.attachment ?? "")) { failed++; console.error("FAIL ticket log picture", key); }
const guide = (await import(pathToFileURL(path.join(root, "utils/staffGuide.js")).href)).buildEmbeds();
if (guide.length > 10 || guide.reduce((n, e) => n + e.data.title.length + e.data.description.length, 0) > 6000) { failed++; console.error("FAIL staff guide is too long for one message"); }
if (log.countWritten([{ author: { bot: true } }, { author: {}, webhookId: "1" }, { author: {} }]) !== 1) { failed++; console.error("FAIL countWritten"); }
const levels = await import(pathToFileURL(path.join(root, "utils/levels.js")).href);
const { RANKS } = await import(pathToFileURL(path.join(root, "config/ranks.js")).href);
for (let l = 0; l < 60; l++) if (levels.levelOf(levels.xpAt(l)) !== l || (l && levels.levelOf(levels.xpAt(l) - 1) !== l - 1)) { failed++; console.error("FAIL levelOf", l); }
if (levels.xpAt(1) !== 100 || levels.xpAt(2) !== 255 || levels.rankOf(0) || levels.rankOf(24).name !== "Cinnamon Roll" || levels.nextRank(50) || JSON.stringify(levels.highestLevels(["<@1>, you just hopped to level 4!", "<@1>, you just hopped to level 24!", "hi"])) !== '{"1":24}') { failed++; console.error("FAIL chat ranks"); }
if (levels.roleName(RANKS[1]) !== "Cookie · Level 3-4" || levels.roleName(RANKS.at(-1)) !== "Master Baker · Level 50+") { failed++; console.error("FAIL roleName"); }
for (const r of RANKS) { if (!fs.existsSync(levels.bunnyFile(r).attachment)) { failed++; console.error("FAIL rank picture", r.name); } }
const receipt = await import(pathToFileURL(path.join(root, "utils/levelReceipt.js")).href);
const gif = (await levels.levelMessage({ id: "1", displayName: "Bunny 🐰 | 46 | 12", displayAvatarURL: () => "/none.png" }, 12)).files[0].attachment;
if (gif.subarray(0, 6).toString() !== "GIF89a" || gif.length > 2_000_000 || receipt.receiptName("🌸") !== "a bunny" || receipt.receiptName("Bunny 🐰 | 46 | 12") !== "Bunny") { failed++; console.error("FAIL level receipt"); }
if (new Set(Array.from({ length: 99 }, (_, l) => receipt.levelColors(l + 1).main)).size !== 10 || receipt.levelColors(9).main === receipt.levelColors(10).main || !receipt.levelColors(250).main) { failed++; console.error("FAIL level colors"); }
const inv = await import(pathToFileURL(path.join(root, "utils/hoodInvites.js")).href);
const invite = inv.buildInvite("7", "Wood | 77");
const answered = inv.buildList({ 1: { name: "A", channelId: "1", answer: "yes" }, 2: { name: "B", channelId: "2", answer: null } }).embeds[0].data.description;
if (!invite.embeds[0].data.description.startsWith("Hey Wood! 🧈") || invite.components[0].components.length !== 3 || !answered.includes("I'm in!** (1)") || !answered.includes("No answer yet** (1)")) { failed++; console.error("FAIL invitation"); }
const rankCmd = await import(pathToFileURL(path.join(root, "commands/rank.js")).href);
rankCmd.buildList().toJSON(); rankCmd.buildTop().toJSON(); rankCmd.buildRank({ id: "0", displayAvatarURL: () => "https://x.y/a.png" }, "Test").embeds[0].toJSON();
const welcome = (await import(pathToFileURL(path.join(root, "utils/welcome.js")).href)).buildWelcome("1");
welcome.embeds[0].toJSON();
if (!fs.existsSync(welcome.files[0].attachment)) { failed++; console.error("FAIL welcome picture"); }
const said = (id, content, at, extra = {}) => ({ author: { id, username: `u${id}`, displayAvatarURL: () => "https://x.y/a.png" }, content, createdTimestamp: at, embeds: [], attachments: new Map(), stickers: new Map(), ...extra });
const posts = log.toPosts([said("1", "hi", 0), said("1", "there", 5000), said("2", "x".repeat(4000), 6000), said("2", "", 7000, { embeds: [{ data: { title: "Answers" } }], attachments: new Map([["1", { url: "u", name: "a.png" }]]) })]);
if (posts.length !== 5 || !posts[0].content.endsWith("hi\nthere") || posts.some((p) => p.content.length > 2000) || posts[4].embeds[0].title !== "Answers" || posts[4].files[0].name !== "a.png") { failed++; console.error("FAIL ticket log posts"); }

const store = await import(pathToFileURL(path.join(root, "utils/contestStore.js")).href);
const contest = await import(pathToFileURL(path.join(root, "commands/contest.js")).href);
const st = store.openContest(store.emptyContest(), { entryChannelId: "1", logChannelId: "2" }).state;
const { entry } = store.addEntry(st, { userId: "7", files: ["a.png", "b.png", "c.png"] });
const labels = () => contest.reviewCard(entry).components.flatMap((r) => r.toJSON().components.map((b) => `${b.label}${b.disabled ? "-" : ""}`)).join("|");
if (labels() !== "Approve photo 1|Approve photo 2|Approve photo 3|Upload cropped picture|Reject" || contest.reviewCard(entry).embeds.length !== 4) { failed++; console.error("FAIL contest review card"); }
store.approvePhoto(st, 1, 1);
if (entry.file !== "b.png" || entry.status !== "approved" || !labels().includes("Approve photo 2-")) { failed++; console.error("FAIL approvePhoto"); }
if (!store.approvePhoto(st, 1, 9).error) { failed++; console.error("FAIL approvePhoto range"); }
if (store.useCrop(st, 1, "d.png").oldCrop !== null || store.useCrop(st, 1, "e.png").oldCrop !== "d.png" || entry.file !== "e.png" || store.allFilesOf(entry).join() !== "e.png,a.png,b.png,c.png") { failed++; console.error("FAIL useCrop"); }
if (store.photosOf({ file: "old.png" }).join() !== "old.png") { failed++; console.error("FAIL photosOf"); }
contest.reviewCard({ no: 1, userId: "7", file: "old.png", at: 1 }).embeds[0].toJSON();
if (!contest.reviewCard({ no: 1, userId: "7", name: "Moni | 110", file: "old.png", at: 1 }).embeds[0].data.description.includes("Moni")) { failed++; console.error("FAIL contest review card name"); }
const DAY = 86400000;
if (store.parseCountdown("4d 3h 6m") !== 4 * DAY + 3 * 3600000 + 6 * 60000 || store.parseCountdown("4 days, 3 hours and 6 minutes") !== store.parseCountdown("4d3h6m") || store.parseCountdown("soon") !== null || store.parseCountdown("0m") !== null) { failed++; console.error("FAIL parseCountdown"); }
const early = store.openContest(store.emptyContest(), { opensAt: Date.now() + DAY }).state;
if (!store.notYetOpen(early) || store.notYetOpen(early, Date.now() + 2 * DAY) || !store.addEntry(early, { userId: "7", files: ["a.png"] }).error || !store.startVoting(early, "1").error || store.notYetOpen(st)) { failed++; console.error("FAIL notYetOpen"); }
contest.announcement({ opensAt: Date.now() + DAY, closesAt: Date.now() + 2 * DAY }).embeds[0].toJSON();
const over = store.openContest(store.emptyContest(), { closesAt: Date.now() + DAY }).state;
if (store.entriesOver(over) || !store.entriesOver(over, Date.now() + 2 * DAY) || store.addEntry(over, { userId: "7", files: ["a.png"] }).error || !store.addEntry(over, { userId: "8", files: ["a.png"], at: Date.now() + 2 * DAY }).error || store.approvePhoto(over, 1).error) { failed++; console.error("FAIL entriesOver"); }
contest.entryModal().toJSON();
contest.replaceModal("1").toJSON();

// --- /request: "Type my list" and the pictures in the menus ---
const load = (file) => import(pathToFileURL(path.join(root, file)).href);
const check = (ok, what) => { if (!ok) { failed++; console.error(`FAIL ${what}`); } };
const { parseList } = await load("utils/requestList.js");
const { ITEMS } = await load("utils/itemCatalog.js");
const emojis = await load("utils/itemEmojis.js");
const request = await load("commands/request.js");

// Every item name resolves to exactly itself.
for (const { name } of ITEMS) {
  for (const text of [`7 ${name}`, `${name} x7`, `${name} 7`, `7x ${name.toUpperCase()}`]) {
    const r = parseList(text);
    check(r.items.length === 1 && r.items[0].name === name && r.items[0].amount === 7 && !r.unclear.length && !r.unknown.length, `parseList "${text}": ${JSON.stringify(r)}`);
  }
}
// text -> "amount name, ...", then "? amount text" for unclear and "! text" for unknown entries
const summary = (text) => {
  const r = parseList(text);
  return [...r.items.map((i) => `${i.amount} ${i.name}`), ...r.unclear.map((u) => `? ${u.amount} ${u.text}`), ...r.unknown.map((u) => `! ${u}`)].join(", ");
};
const LISTS = {
  "5 bacon, 3 blueberry muffin, 10 goat milk": "5 Bacon, 3 Blueberry muffin, 10 Goat milk",
  "5 bacon 3 bread 10 goat milk": "5 Bacon, 3 Bread, 10 Goat milk",
  "bacon 5 bread 3": "5 Bacon, 3 Bread",
  "bacon x 5 bread x 3": "5 Bacon, 3 Bread",
  "x5 bacon x3 bread": "5 Bacon, 3 Bread",
  "5x bacon; bread x2\n10 x goat milk": "5 Bacon, 2 Bread, 10 Goat milk",
  "5 bacon and eggs and 3 bread": "5 Bacon and eggs, 3 Bread",
  "bread and bacon & eggs": "1 Bread, 1 Bacon and eggs",
  "2 fish and chips + 1 milk": "2 Fish and chips, 1 Milk",
  "bacon and egg sandwich": "1 Bacon, 1 Egg sandwich",
  "bacon and 5 eggs": "1 Bacon, 5 Egg",
  "3 peanut butter and jelly": "3 Peanut butter and jelly sandwich",
  "- 5  bacon\n• 3 BLUEBERRY   muffins": "5 Bacon, 3 Blueberry muffin",
  "1. bacon\n2. bread": "1 Bacon, 1 Bread",
  "5\nbacon\n3\nbread": "5 Bacon, 3 Bread",
  "bacon, 5, bread, 3": "5 Bacon, 3 Bread",
  "please i need some eggs and strawberries": "1 Egg, 1 Strawberry",
  "bacon bread milk": "1 Bacon, 1 Bread, 1 Milk",
  "blubery muffin": "1 Blueberry muffin",
  "tomatos, tea leaves, cookies": "1 Tomato, 1 Tea leaf, 1 Cookie",
  "2 caffe latte, shepherd’s pie x2": "2 Caffè latte, 2 Shepherd's pie",
  "5 bacon, 3 bacon": "8 Bacon",
  "bacon": "1 Bacon",
  "0 bacon, 5000 bread": "1 Bacon, 999 Bread",
  "4 cake": "? 4 cake",
  "5 goat": "? 5 goat",
  "3 lavender": "? 3 lavender",
  "chocolate milk": "? 1 chocolate milk",
  "strawberry pie": "! strawberry pie",
  "2 qwertz, bacon": "1 Bacon, ! qwertz",
  "": "",
  "5": "",
  "please and , ; ": "",
};
for (const [text, wanted] of Object.entries(LISTS)) check(summary(text) === wanted, `parseList ${JSON.stringify(text)}: ${summary(text)}`);
check(parseList("lavender").unclear[0].candidates[0] === "Indigo" && parseList("0 bacon").adjusted.join() === "Bacon", "parseList alias/adjusted");
check(!/[@<>*_`~|[\]()#:]/.test(JSON.stringify(parseList("<@123> @everyone **x** `y` [a](http://b.c) ~~z~~").unknown).slice(1, -1)), "parseList keeps markdown or mentions");

// Emoji names are valid and unique, also next to the derby emojis.
const emojiNames = ITEMS.map((i) => emojis.emojiNameOf(i.name));
const derbyNames = JSON.parse(fs.readFileSync(path.join(root, "assets/emoji-map.json"), "utf8")).map((m) => m.emojiName);
check(emojiNames.every((n) => /^hd_[a-z0-9_]{1,29}$/.test(n)) && new Set([...emojiNames, ...derbyNames]).size === ITEMS.length + derbyNames.length, "emoji names");
check(ITEMS.every((i) => !i.file || fs.statSync(i.file).size < 256 * 1024), "emoji file size");

// Discord's limits, checked on the JSON that is sent.
function checkView(view, what) {
  const embed = view.embeds[0].toJSON();
  const rows = view.components.map((r) => r.toJSON());
  const parts = rows.flatMap((r) => r.components);
  const ids = parts.map((c) => c.custom_id);
  check(embed.title.length <= 256 && embed.description.length <= 4096 && (embed.footer?.text.length ?? 0) <= 2048, `${what}: embed`);
  check(rows.length >= 1 && rows.length <= 5 && rows.every((r) => r.components.length >= 1 && r.components.length <= 5), `${what}: rows`);
  check(new Set(ids).size === ids.length && ids.every((id) => id.length <= 100), `${what}: ids`);
  for (const c of parts) {
    if (c.type === 2) { check(c.label.length <= 80, `${what}: button`); continue; }
    check(c.options.length >= 1 && c.options.length <= 25 && c.placeholder.length <= 150 && new Set(c.options.map((o) => o.value)).size === c.options.length, `${what}: menu`);
    for (const o of c.options) check(o.label.length >= 1 && o.label.length <= 100 && o.value.length <= 100 && (o.description === undefined || (o.description.length >= 1 && o.description.length <= 100)) && (o.emoji === undefined || /^\d+$/.test(o.emoji.id)), `${what}: option ${o.value}`);
  }
  return parts;
}
const newBasket = (items = []) => ({ ...request.getBasket(`smoke-${Math.random()}`, true), items: new Map(items) });
const some = [["Bacon", 5], ["Peanut butter and jelly sandwich", 999], ["Steamed Mussels", 3]];
const { CATEGORIES } = await load("utils/requestCategories.js");
function checkAllScreens(what) {
  const seen = [];
  const view = (basket, name) => { const parts = checkView(request.buildPicker(basket), `${what} ${name}`); seen.push(...parts.flatMap((c) => c.options ?? [])); return parts; };
  view(newBasket(), "start");
  const main = view(Object.assign(newBasket(some), { note: "n".repeat(100) }), "start with items");
  const labelsOf = main.filter((c) => c.label).map((c) => c.label).join("|");
  check(labelsOf.startsWith("Type my list|Search by name|All items A-Z|Post request|Note|Change or remove|Clear"), `${what}: buttons ${labelsOf}`);
  for (const c of CATEGORIES) view(Object.assign(newBasket(some), { mode: "items", catId: c.id }), `category ${c.label}`);
  for (const { letter } of [{ letter: null }, ...request.BROWSE]) view(Object.assign(newBasket(some), { mode: "browse", letter }), `browse ${letter}`);
  if (request.BROWSE.length > 25 || request.BROWSE.some((e) => e.menus.length > 3) || request.BROWSE.flatMap((e) => e.menus.flat()).length !== ITEMS.length) { failed++; console.error("FAIL buildBrowse"); }
  for (const query of ["cake", "a", "lavender", "blubery", "zzzz"]) view(Object.assign(newBasket(some), { mode: "search", query }), `search ${query}`);
  view(Object.assign(newBasket(some), { mode: "remove" }), "remove");
  view(Object.assign(newBasket(some), { mode: "edit", editing: "Bacon" }), "edit");
  view(Object.assign(newBasket(some), { mode: "qty", pending: "Bread" }), "qty");
  for (const text of ["3 cake", "lavender", "chocolate milk", "a".repeat(500), "zq, ".repeat(125), "cake 3, ".repeat(60)]) {
    const basket = newBasket(some);
    request.applyList(basket, text);
    view(basket, `list ${text.slice(0, 20)}`);
  }
  return seen;
}
emojis.clearItemEmojis();
check(checkAllScreens("without emojis").every((o) => !o.emoji), "emojis without a map");
ITEMS.filter((i) => i.file).forEach((i, n) => emojis.setItemEmoji(i.name, { id: String(1000 + n), name: emojis.emojiNameOf(i.name) }));
emojis.MACHINES.forEach((m, n) => emojis.setItemEmoji(m.name, { id: String(5000 + n), name: emojis.emojiNameOf(m.name) }));
const noPicture = new Set(ITEMS.filter((i) => !i.file).map((i) => i.name));
check(checkAllScreens("with emojis").every((o) => Boolean(o.emoji) !== noPicture.has(o.value)), "emojis in the menus");
emojis.clearItemEmojis();
request.buildListModal().toJSON();

// Typed list -> basket: typed amounts replace old ones, unclear entries one after another, at most five items.
const contents = (b) => [...b.items].map(([n, a]) => `${a} ${n}`).join(", ");
const typed = newBasket([["Bacon", 2], ["Milk", 1]]);
request.applyList(typed, "7 bacon, 4 cheesecake, 3 cake, 2 lavender, nonsense, bread, wheat");
check(typed.mode === "unclear" && contents(typed) === "7 Bacon, 1 Milk, 4 Cheesecake, 1 Bread, 1 Wheat", `applyList ${contents(typed)}`);
const step = typed.list?.step;
request.answerUnclear(typed, step, "Cheesecake");
request.answerUnclear(typed, step, null); // a second click on the old screen
check(typed.mode === "cat" && typed.items.get("Cheesecake") === 7 && typed.notice.full.join() === "lavender" && typed.notice.unknown.join() === "nonsense", `answerUnclear ${contents(typed)} ${JSON.stringify(typed.notice)}`);
check(request.buildPicker(typed).embeds[0].data.description.includes("I couldn't find: nonsense"), "notice");
const two = newBasket();
request.applyList(two, "3 cake, 2 lavender");
const first = two.list.step;
request.answerUnclear(two, first, null);
request.answerUnclear(two, first, null);
check(two.mode === "unclear" && two.list.unclear.length === 1, "old Skip button");
request.answerUnclear(two, two.list.step, "Indigo");
check(two.mode === "cat" && contents(two) === "2 Indigo", "skip and pick");

// The handlers, with a fake Discord: list -> pick -> main screen; a refused message is sent again without pictures.
{
  const sent = [];
  const base = { user: { id: "smoke-user" }, client: { application: { emojis: { fetch: async () => new Map() } } } };
  const act = (extra) => ({ ...base, update: async (v) => sent.push(v), reply: async (v) => sent.push(v), showModal: async (m) => sent.push(m), deferUpdate: async () => {}, ...extra });
  await request.openPicker(act({}));
  await request.handleButton(act({ customId: "request:list" }));
  check(sent.at(-1).toJSON().custom_id === "request:listform", "list button");
  await request.handleModalSubmit(act({ customId: "request:listform", fields: { getTextInputValue: () => "5 bacon, 3 cake, xyzzy" } }));
  const pickId = sent.at(-1).components[0].toJSON().components[0].custom_id;
  await request.handleSelect(act({ customId: pickId, values: ["Carrot cake"] }));
  check(contents(request.getBasket("smoke-user")) === "5 Bacon, 3 Carrot cake" && sent.at(-1).embeds[0].data.description.includes("I couldn't find: xyzzy"), "list handlers");
  emojis.setItemEmoji("Bacon", { id: "1", name: "hd_bacon" });
  let refused = 0;
  const update = async (v) => {
    if (JSON.stringify(v.components.map((r) => r.toJSON())).includes("hd_bacon")) { refused++; throw Object.assign(new Error("Invalid Form Body"), { code: 50035 }); }
    sent.push(v);
  };
  const log = console.error;
  console.error = () => {};
  await request.handleButton(act({ customId: "request:rmitem", update }));
  console.error = log;
  check(refused === 1 && sent.at(-1).embeds[0].data.title.includes("Remove item") && !sent.at(-1).embeds[0].data.description.includes("couldn't find"), "retry without pictures");
}

// The sync: reuses what exists, creates the rest once, survives errors.
{
  const store = new Map([["55", { id: "55", name: emojis.emojiNameOf("Apple") }]]);
  let calls = 0;
  const api = { fetch: async () => new Map(store), create: async ({ name }) => { if (++calls === 3) throw new Error("test"); const e = { id: String(100 + calls), name }; store.set(e.id, e); return e; } };
  const client = { application: { emojis: api } };
  const { log, error } = console;
  console.log = console.error = () => {};
  await emojis.syncItemEmojis(client, 0);
  const firstRun = calls;
  await emojis.syncItemEmojis(client, 0);
  await emojis.syncItemEmojis(client, 0);
  Object.assign(console, { log, error });
  const pictures = [...ITEMS.filter((i) => i.file), ...emojis.MACHINES];
  check(firstRun === pictures.length - 1 && calls === firstRun + 1 && new Set([...store.values()].map((e) => e.name)).size === pictures.length, "emoji sync");
  check(emojis.itemEmoji("Apple").id === "55" && pictures.every((i) => emojis.itemEmoji(i.name)) && !emojis.itemEmoji("Steamed Mussels"), "emoji map");
}

{
  const s = store.openContest(store.emptyContest(), {}).state;
  for (const u of ["a", "b", "c"]) store.addEntry(s, { userId: u, files: [`${u}.png`] }), store.approvePhoto(s, Object.keys(s.entries).length);
  store.startVoting(s, "1");
  store.castVote(s, "x", 1), store.castVote(s, "y", 2);
  const tie = store.closeVoting(s);
  check(tie.revote?.join() === "1,2" && s.phase === "voting" && !Object.keys(s.votes).length, "contest tie starts a revote");
  check(store.castVote(s, "x", 3).error && store.castVote(s, "a", 1).error && !store.castVote(s, "a", 2).error, "contest revote votes");
  const end = store.closeVoting(s);
  const mixed = { entries: Object.fromEntries(Array.from({ length: 10 }, (_, k) => [k + 1, { no: k + 1, status: "approved", file: "a.png" }])) };
  store.mixGallery(mixed, () => 0);
  const order = store.galleryList(mixed);
  check(order.map((e) => e.shownNo).join() === "1,2,3,4,5,6,7,8,9,10" && order.some((e) => e.no !== e.shownNo) && new Set(order.map((e) => e.no)).size === 10, "contest gallery is mixed");
  check(!end.revote && s.phase === "closed" && end.result.winners.length === 1 && end.result.winners[0].no === 2, "contest revote ends");
}
{
  const text = (farm) => request.buildCard("1", "", [{ name: "Bacon", amount: 5 }], farm).embeds[0].data.description;
  check(text({ tag: "#AAA", name: null, main: true }).includes("**Farm tag:** `#AAA`") && !text(null).includes("tag"), "card with the main farm");
  check(text({ tag: "#BBB", name: "Bunny5", main: false }).includes("**Send to:** Bunny5 `#BBB` (alt farm)"), "card with another farm");
  request.buildFarmModal().toJSON();
  const kept = newBasket([["Bacon", 5]]);
  request.applyList(kept, "3 cake");
  const [back] = request.unpackBaskets(JSON.parse(JSON.stringify(request.packBaskets(new Map([["x", kept]])))));
  check(back.items.get("Bacon") === 5 && JSON.stringify(request.buildPicker(back).embeds) === JSON.stringify(request.buildPicker(kept).embeds), "open requests survive a restart");
  request.answerUnclear?.(back, String(back.list.step), back.list.unclear[0].candidates[0]);
  check(back.items.size === 2, "a typed list goes on after a restart");
  check(!request.unpackBaskets([{ ...kept, items: [], expires: 1 }]).length, "old requests are dropped");
}
const cats = await load("utils/requestCategories.js");
if (cats.MENUS.length > 3 || cats.MENUS.some((m) => m.categories.length > 24) || cats.MENUS.flatMap((m) => m.categories).length !== cats.CATEGORIES.length) { failed++; console.error("FAIL category menus"); }
if (cats.categoryOfItem("Clay")?.group !== "Crops") { failed++; console.error("FAIL clay is a crop"); }
if (emojis.MACHINES.length !== 50) { failed++; console.error("FAIL machine pictures"); }

// --- sudoku ---
{
  const p = await load("utils/sudokuPuzzle.js");
  const g = await load("utils/sudokuGame.js");
  const { drawBoard } = await load("utils/sudokuBoard.js");
  const first = p.puzzleFor("2027-01-05");
  const again = p.puzzleFor("2027-01-05");
  check(first.clues.join() === again.clues.join() && first.clues.join() !== p.puzzleFor("2027-01-06").clues.join(), "sudoku: same for everyone, new every day");
  check(p.countSolutions(first.clues) === 1 && first.clues.every((v, k) => !v || v === first.solution[k]) && first.clues.filter(Boolean).length <= 11, "sudoku: one solution");
  const rows = g.boardRows({ clues: first.clues, board: first.clues, selected: null }).map((r) => r.toJSON());
  check(rows.length === 4 && rows.slice(0, 2).every((r) => r.components[0].options.length > 0 && r.components[0].options.length <= 25), "sudoku: controls");
  const results = { "2027-01-04": { a: { name: "A", ms: 5000 }, b: { name: "B", ms: 4000 } }, "2027-01-05": { a: { name: "A", ms: 61000 } } };
  const [lead, second] = g.weekScores(results, g.mondayOf("2027-01-07"));
  check(lead.userId === "a" && lead.points === 7 && second.points === 4 && g.streakOf(results, "a", "2027-01-06") === 2 && g.streakOf(results, "b", "2027-01-06") === 0, "sudoku: scores and streaks");
  check(g.duration(61000) === "1m 1s" && g.nextEmpty([...Array(35).fill(1), 0], 35) === 35, "sudoku: helpers");
  g.buildPost("2027-01-11", results).embeds[0].toJSON();
  check(g.buildPost("2027-01-11", results).embeds[0].data.fields.some((f) => f.value.startsWith("A with 7")), "sudoku: winner of the week");
  check((await drawBoard({ clues: first.clues, selected: 3 })).length > 5000, "sudoku: picture");
}

// --- tickets: old logs, board, history, buttons ---
{
  const { parseTranscript, typeOfLabel, isOldLog } = await load("utils/ticketImport.js");
  const old = parseTranscript("[2026-12-01T10:00:00.000Z] anna: hi\nsecond: line\n\nend\n[2026-12-01T10:01:00.000Z] Bunny#1234: \n[2026-12-01T10:02:00.000Z] Bunny#1234: Closing ticket and saving transcript...");
  check(old.length === 2 && old[0].text === "hi\nsecond: line\n\nend" && old[0].username === "anna" && old[0].at === Date.UTC(2026, 11, 1, 10) && old[1].username === "Bunny#1234" && old[1].text === "", "parseTranscript");
  check(!parseTranscript("(no messages)").length && !parseTranscript("").length, "parseTranscript empty");
  check(typeOfLabel("Join Bunny Bakers") === "application" && typeOfLabel("Join as a Guest") === "guest" && typeOfLabel("Report") === "support-services", "typeOfLabel");
  const card = (title, id = "9") => ({ author: { id }, embeds: [{ title }] });
  check(isOldLog(card("Ticket closed: anna"), "9") && !isOldLog(card("Ticket closed: anna (EXAMPLE)"), "9") && !isOldLog(card("Ticket closed: anna"), "8") && !isOldLog({ author: { id: "9" }, embeds: [] }, "9"), "isOldLog");
  check(log.logTitle("x".repeat(200), "guest").length <= 100 && log.logTitle("Anna", "support-services") === "Anna · Support", "logTitle");
  check(log.buildLogCard({ typeKey: "guest", typeLabel: "Guest", creatorName: "a_b", closedByName: "c", openedAt: 0 }).data.description.includes("**Closed by:** c"), "log card without accounts");
  const { LOG_TAGS } = await load("utils/ticketForum.js");
  check(LOG_TAGS.length === 7 && LOG_TAGS.every((t) => t.name && t.name.length <= 20 && t.emoji.name), "log tags");

  const { boardEntry, buildBoard } = await load("utils/ticketBoard.js");
  const ticket = { type: "guest", creatorId: "1", createdAt: 1000 };
  check(boardEntry("5", ticket, null).waitingFor === "staff" && boardEntry("5", ticket, null).since === 1000, "board: nobody wrote");
  check(boardEntry("5", ticket, { authorId: "1", at: 7 }).waitingFor === "staff" && boardEntry("5", ticket, { authorId: "2", at: 7 }).waitingFor === "member", "board: who is next");
  const board = (list) => buildBoard(list).toJSON().description;
  const three = board([boardEntry("51", ticket, { authorId: "1", at: 9000 }), boardEntry("52", ticket, null), boardEntry("53", ticket, { authorId: "2", at: 1 })]);
  check(three.indexOf("<#52>") < three.indexOf("<#51>") && three.indexOf("<#51>") < three.indexOf("🟡") && three.indexOf("🟡") < three.indexOf("<#53>"), "board order");
  const id = "1234567890123456789";
  const many = (n, authorId) => Array.from({ length: n }, () => boardEntry(id, { ...ticket, type: "violation", creatorId: id, createdAt: 1798106643000 }, { authorId, at: 1798106643000 }));
  for (const [a, b] of [[200, 0], [0, 200], [200, 200], [3, 200]]) {
    const text = board([...many(a, id), ...many(b, "2")]);
    check(text.length <= 4096 && /and \d+ more/.test(text), `board limit ${a}/${b}`);
  }
  check(board([]).includes("No open tickets"), "empty board");

  const { buildHistory, historyOf } = await load("utils/ticketHistory.js");
  const user = { id, username: "Anna_1", displayAvatarURL: () => "https://x.y/a.png" };
  const record = { guildId: "1", creatorId: id, type: "guest", label: "Guest", closedAt: 5, closedById: id, logUrl: `https://discord.com/channels/${id}/${id}` };
  const mine = historyOf("1", user, [record, { ...record, creatorId: null, creatorName: "anna_1", closedAt: 9 }, { ...record, creatorId: "2", creatorName: "anna_1" }, { ...record, guildId: "2" }]);
  check(mine.length === 2 && mine[0].closedAt === 9, "historyOf");
  const history = (parts) => buildHistory({ user, name: "Anna", open: [], closed: [], warnings: [], ...parts }).toJSON().description;
  check(history({}).includes("No tickets and no warnings"), "empty history");
  const warned = { kind: "derby", reason: "r ".repeat(500), at: 5, byName: "Tom", removed: null };
  const full = history({ open: Array(50).fill([id, ticket]), closed: Array(200).fill(record), warnings: Array(80).fill(warned).map((w, i) => ({ ...w, removed: i % 2 ? { at: 9 } : null })) });
  check(full.length <= 4096 && full.match(/and \d+ more/g).length === 4 && full.includes("Active warnings") && full.includes("Past warnings"), `history limits ${full.length}`);

  const buttons = await load("utils/ticketButtons.js");
  const { ButtonBuilder } = await import("discord.js");
  const parts = (row) => row.toJSON().components;
  const extra = new ButtonBuilder().setCustomId("derby:unwarn:1").setLabel("Remove warning").setStyle(2);
  const [close, other] = parts(buttons.ticketRow(extra));
  check(close.custom_id === "ticket:close" && other.custom_id === "derby:unwarn:1", "ticket row");
  const oldButton = { ...close, custom_id: "ticket:claim" };
  const rowOf = (...list) => ({ components: list.map((c) => ({ customId: c.custom_id, toJSON: () => c })) });
  const cleaned = buttons.withoutOldButton([rowOf(close, oldButton, other), rowOf(oldButton)]);
  check(cleaned.length === 1 && parts(cleaned[0]).map((c) => c.custom_id).join() === "ticket:close,derby:unwarn:1", "old ticket button is removed");
}

process.exit(failed ? 1 : 0);
