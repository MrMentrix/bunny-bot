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

const { demoTitle, withState } = await import(pathToFileURL(path.join(root, "utils/requestDemo.js")).href);
const long = Array.from({ length: 5 }, (_, i) => ({ name: "Very long item name number " + i, amount: 999 }));
if (demoTitle([{ name: "Apple", amount: 1 }, { name: "Bread", amount: 2 }]) !== "Apple x1, Bread x2") { failed++; console.error("FAIL demoTitle"); }
if (demoTitle(long).length > 100) { failed++; console.error("FAIL demoTitle too long"); }
const avail = [{ id: "1", name: "Open" }, { id: "2", name: "Helping" }, { id: "3", name: "Done" }, { id: "9", name: "Other" }];
if (withState(["1", "9"], avail, "Helping").join() !== "9,2" || withState([], avail, "Open").join() !== "1") { failed++; console.error("FAIL withState"); }

const { isCompletedTitle, guidePayload } = await import(pathToFileURL(path.join(root, "utils/requestDemo.js")).href);
if (!isCompletedTitle("✅ Completed") || isCompletedTitle("Apple request") || isCompletedTitle(undefined)) { failed++; console.error("FAIL isCompletedTitle"); }
guidePayload(null).embeds[0].toJSON();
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
contest.entryModal().toJSON();
contest.replaceModal("1").toJSON();

process.exit(failed ? 1 : 0);
