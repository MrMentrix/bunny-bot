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

const { threadNameFor, workshopThreadName } = await import(pathToFileURL(path.join(root, "utils/threadsOnly.js")).href);
const fakeMsg = { member: { displayName: "Anna" }, author: { username: "anna" }, content: "x".repeat(300) };
if (workshopThreadName("Can we\nadd this https://x.y/z") !== "Can we add this" || workshopThreadName("") !== "New idea" || workshopThreadName("x".repeat(99)).length !== 60) { failed++; console.error("FAIL workshopThreadName"); }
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

// --- Request chat: requests in normal sentences, cards, the list and posting again ---
{
  const { readRequest, tagIn } = await load("utils/requestSentence.js");
  const chat = await load("utils/requestChat.js");
  const read = (text) => {
    const r = readRequest(text);
    return r ? [...r.items.map((i) => `${i.amount} ${i.name}`), ...r.unclear.map((u) => `? ${u.amount} ${u.text}`), ...r.left.map((n) => `left ${n}`)].join(", ") : "";
  };
  const SENTENCES = {
    "I need 3 cookies please": "3 Cookie",
    "I need 3 cookies and 10 iron bars please": "3 Cookie, 10 Iron bar",
    "can someone give me 6 fish fillets and 2 bacon": "6 Fish fillet, 2 Bacon",
    "10x iron bar": "10 Iron bar",
    "iron bar x10": "10 Iron bar",
    "hey i'm looking for 5 blueberry muffins for my boat": "5 Blueberry muffin",
    "does anyone have 4 blubery mufins?": "4 Blueberry muffin",
    "i need 3 iorn bars": "3 Iron bar",
    "Can I have a cheesecake please": "1 Cheesecake",
    "could anyone spare two eggs, 3 milk and some bread?": "2 Egg, 3 Milk, 1 Bread",
    "I have 2 farms and I need 5 bacon": "5 Bacon",
    "I'm level 46 and need 3 apple pies": "3 Apple pie",
    "I only have 2 bacon but need 5 more bacon": "5 Bacon",
    "hi can i please have 6 brown sugar, i have 20 eggs to trade": "6 Brown sugar",
    "need bacon x5 bread x3": "5 Bacon, 3 Bread",
    "i need 5 bacon by 5pm": "5 Bacon",
    "I need 10 eggs to make 3 cakes": "10 Egg",
    "I need 10 eggs for 3 cakes": "10 Egg",
    "anyone got 5 bacon for sale?": "5 Bacon",
    "I need 5 bacon if anyone wants to help, thanks!": "5 Bacon",
    "I need:\n3 cookies\n10 iron bars for my boat": "3 Cookie, 10 Iron bar",
    "I need 5 bacon, send to #ABC123XY please": "5 Bacon",
    "5 bacon would be great": "5 Bacon",
    "any chance of 3 cherry pies?": "? 3 cherry pies",
    "I need 5000 wheat": "999 Wheat",
    "I need 1 bacon 2 bread 3 milk 4 eggs 5 corn 6 wheat": "1 Bacon, 2 Bread, 3 Milk, 4 Egg, 5 Corn, left Wheat",
    "I want 5 cakes": "? 5 cakes",
    "I need 2 bacon and 3 strawberry pie": "2 Bacon, ? 3 strawberry pie",
  };
  for (const [text, wanted] of Object.entries(SENTENCES)) check(read(text) === wanted, `request ${JSON.stringify(text)}: ${read(text)}`);
  const CHAT = [
    "come to my shop at 5", "I have 2 farms", "thanks 3 times", "in my shop!", "I'm level 46", "see you in 10 minutes", "I have 5 bacon for sale", "I can give you 3 cookies",
    "I put 5 bacon in my shop", "does anyone need 5 bacon?", "who wants 10 eggs?", "want 5 bacon?", "thanks for the 3 cookies", "I don't need 5 bacon anymore", "I need a break", "I need a hand",
    "can someone help me in 5 minutes", "I need 5 people for the derby", "I need cookies", "I need a few eggs please", "how many coins do I need for 5 bacon?", "I need to make 5 cookies for my boat",
    "selling 5 bacon", "I'll put 10 iron bars in the shop", "please take 5 bacon from my shop", "if anyone needs 5 bacon I can help", "5 cookies are ready", "need 5 planks", "my tag is #ABC123XY",
    "I just got 5 bacon, thank you", "5 cakes", "please don't take 5 bacon", "can you see my 3 cookies?", "just sent 3 cookies your way, please check", "<@123456789> can you help <#123456789>", "", "I need",
  ];
  for (const text of CHAT) check(read(text) === "", `no request ${JSON.stringify(text)}: ${read(text)}`);
  check(readRequest("I want 5 cakes").unclear[0].candidates.length === 5, "request choices");
  check(readRequest("5 bacon please #abc123xy").tag === "#ABC123XY" && !tagIn("I love #bunnies and <#123456789>") && !tagIn("we are #12345"), "tag in a message");

  const longItems = ITEMS.filter((i) => i.name.length > 20).slice(0, 5).map(({ name }) => ({ name, amount: 999 }));
  const req = (extra = {}) => ({ userId: "1", name: "Anna", tag: null, items: longItems, left: [], status: "open", at: 1000, cardId: "5", postedAt: 1000, bumps: 0, picture: true, helpers: [], ...extra });
  const labels = (card) => card.components.flatMap((r) => r.toJSON().components.map((c) => c.label)).join("|");
  const text = (card) => card.embeds[0].data.description;
  const crowd = Array.from({ length: 60 }, (_, i) => ({ id: String(i), name: "*".repeat(40) }));
  const big = chat.buildCard("9".repeat(20), req({ name: "_".repeat(40), helpers: crowd, left: Array(20).fill("x".repeat(40)) }));
  checkView(big, "request chat card");
  check(labels(big) === "It's in my shop!|Got it, thanks!|Add my farm tag" && text(big).includes("and 45 more"), "request chat card buttons");
  check(labels(chat.buildCard("9", req(), "#ABC123")) === "It's in my shop!|Got it, thanks!" && text(chat.buildCard("9", req(), "#ABC123")).includes("**Farm tag:** `#ABC123`"), "request chat card with a tag");
  check(text(chat.buildCard("9", req({ tag: "#ALT123" }), "#ABC123")).includes("**Send to:** `#ALT123`"), "tag in the message goes first");
  const doneCard = chat.buildCard("9", req({ status: "done", helpers: crowd.slice(0, 1).map((h) => ({ ...h, name: "Tom" })) }));
  check(!doneCard.components.length && doneCard.embeds[0].data.title === "✅ Anna got everything" && text(doneCard).includes("**Thanks to:** Tom"), "finished request chat card");
  check(chat.cleanName("Bunny <@1> | 46 | 12") === "Bunny 1" && chat.cleanName("@") === "Someone", "request chat names");
  const ask = chat.buildAsk("9".repeat(20), { unclear: readRequest("I want 5 cakes").unclear });
  const menu = ask.components[0].toJSON().components[0];
  check(menu.options.length === 6 && menu.custom_id.length <= 100 && ask.content.includes("did you mean"), "request chat question");
  const url = `https://discord.com/channels/${"9".repeat(20)}/${"9".repeat(20)}`;
  const listOf = (list) => chat.buildList(list, url).embeds[0].toJSON().description;
  const many = listOf(Array.from({ length: 70 }, (_, i) => req({ at: i, name: "_".repeat(40), cardId: "9".repeat(20), helpers: crowd.slice(0, 2) })));
  check(many.length <= 4096 && Number(many.match(/and (\d+) more$/)[1]) + many.split("\n").length - 1 === 70, `request list limits ${many.length}`);
  const short = listOf([...Array(24)].map((_, i) => req({ at: 100 - i, name: `N${i}`, items: [{ name: "Egg", amount: 1 }] }))).split("\n");
  check(short.length === 21 && short[0].startsWith("• [N23](") && short[20] === "and 4 more", "request list order");
  check(listOf([]) === "Nothing right now, everyone is happy! 🐰", "empty request list");
  const HOUR = 3600000;
  const bumpAt = (extra, newer = 5, now = 1000 + 3 * HOUR) => chat.shouldBump(req(extra), newer, now);
  check(bumpAt({}) && bumpAt({ bumps: 1 }) && bumpAt({}, null), "request is posted again");
  check(!bumpAt({}, 4) && !bumpAt({}, 5, 3 * HOUR) && !bumpAt({ bumps: 2 }) && !bumpAt({ helpers: crowd }) && !bumpAt({ status: "done" }) && !bumpAt({ cardId: null }), "request is not posted again");
  chat.buildIntro().embeds[0].toJSON();
}

{
  const wc = await import(pathToFileURL(path.join(root, "utils/wordChain.js")).href);
  const check = (ok, name) => { if (!ok) { failed++; console.error("FAIL word chain:", name); } };
  const s = wc.newState();
  const go = (userId, word) => wc.play(s, { word, userId, id: `${userId}-${word}` });
  check(wc.wordIn(" Lush! ") === "lush" && wc.wordIn("don't") === "dont" && wc.wordIn("Café") === "cafe", "wordIn");
  check(["two words", "<:a:123>", "https://x.y/z", "😂", "a", "72", ""].every((t) => wc.wordIn(t) === null), "chat is ignored");
  check(go("1", "lush").ok && go("2", "honey").farm && go("1", "yearn").ok && s.points["2"] === 2 && s.letter === "n", "good words");
  check(go("1", "net").reason === "twice" && !s.words.length && s.letter === "n" && s.shame["1"] === 1, "twice in a row");
  check(go("1", "net").ok && go("2", "apple").reason === "letter", "wrong letter");
  check(go("1", "tent").ok && go("2", "test").ok && go("1", "tent").reason === "used", "used word");
  check(go("1", "tent").ok && go("2", "tractor").ok, "again after a break");
  const bad = go("1", "rzzk");
  check(bad.unknown && bad.length === 2, "unknown word");
  const card = wc.buildBreak(s, { ...bad, userId: "1", id: "9".repeat(20), word: "z".repeat(45) });
  for (const reason of ["used", "unknown", "twice", "letter"]) {
    const text = wc.buildBreak(s, { reason, length: 1, userId: "1", id: "1", word: "yellow" }).embeds[0].data.description;
    check(text.includes("<@1>") && text.includes("Start again with a word beginning with") && !text.includes("undefined"), `shame ${reason}`);
  }
  check(wc.editNotice({ userId: "1", word: "sauce", letter: "e" }).includes("**Sauce**"), "edit shame");
  check(card.components[0].toJSON().components[0].custom_id.length <= 100, "button id");
  check(wc.accept(s, "rzzk", "1-rzzk") && s.words.length === 3 && s.letter === "k" && s.lastUser === "1" && s.extra.includes("rzzk"), "staff brings the chain back");
  check(!wc.accept(s, "qqqq", "old") && s.words.length === 3, "old button only adds the word");
  s.high = 3;
  check(go("2", "kite").record && !go("1", "eternal").record && s.high === 5, "high score once per chain");
  check(["enamoured", "sauce", "egypt", "yokels", "colour", "color"].every((w) => wc.play({ ...wc.newState(), letter: w[0] }, { word: w, userId: "1", id: "1" }).ok), "dictionary");
  wc.buildScores(s).embeds[0].toJSON(); wc.buildScores(wc.newState()).embeds[0].toJSON(); wc.buildIntro(s).embeds[0].toJSON();
}

{
  const g = await import(pathToFileURL(path.join(root, "utils/giveawayScheduler.js")).href);
  const [sugar, , , butter, cream, guest] = g.ELIGIBLE_ROLE_IDS;
  const pic = await import(pathToFileURL(path.join(root, "utils/giveawayPicture.js")).href);
  for (const [color] of pic.COLORS) for (const kind of ["bem", "sem", "land", "mix"]) if (!fs.existsSync(pic.pictureFile(`${kind}-${color}.gif`).attachment)) { failed++; console.error("FAIL giveaway picture", kind, color); }
  const pics = [["1 BEM set", [guest, cream, butter], "bem-butter"], ["2 SEM sets", [cream], "sem-cream"], ["3 land deeds", [guest], "land-guest"], ["20 sugar", [sugar, guest], "mix-sugar"], ["1 BEM set and 1 SEM set", [cream], "mix-cream"]];
  for (const [prize, ids, name] of pics) if (pic.pictureFor(prize, ids) !== `${name}.gif`) { failed++; console.error("FAIL pictureFor", prize); }
  const { itemsFor } = await import(pathToFileURL(path.join(root, "utils/giveawayItems.js")).href);
  const names = (prize) => (itemsFor(prize) ?? []).map((file) => path.basename(file, ".png")).join();
  const prizes = [["20 assorted sugar", "white-sugar,brown-sugar,syrup"], ["50 shovels", "shovel"], ["20 axes", "axe"], ["20 bread", "bread"], ["Surprise", ""], ["30 blackberry muffins and cookies", "blackberry-muffin,cookie"], ["20 mussel meat", "mussel"]];
  for (const [prize, want] of prizes) if (names(prize) !== want) { failed++; console.error("FAIL giveaway items", prize, names(prize)); }
  for (const prize of ["pies", "types of cakes", "ice cream", "mining tools", "tools", "types of bread", "BEM, SEM and LEM", "coins, diamonds and saws"]) {
    const files = itemsFor(prize) ?? [];
    if (files.length < 3 || !files.every((file) => fs.existsSync(file))) { failed++; console.error("FAIL giveaway items", prize, files.length); }
  }
  if (pic.drawnItems("1 BEM set") || pic.drawnItems("Surprise") || !pic.drawnItems("1 BEM set and 5 pies")) { failed++; console.error("FAIL drawnItems"); }
  const drawn = (await pic.makePicture("20 apple pies", [cream])).file.attachment;
  if (!Buffer.isBuffer(drawn) || drawn.subarray(0, 6).toString() !== "GIF89a" || drawn.length > 5_000_000) { failed++; console.error("FAIL drawn giveaway picture"); }
  if (g.byRank([guest, cream, "1", butter, sugar]).join() !== [sugar, butter, cream, guest, "1"].join()) { failed++; console.error("FAIL giveaway role order"); }
}

process.exit(failed ? 1 : 0);
