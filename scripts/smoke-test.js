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

const { demoStyleOf, isCompletedTitle, demoId } = await import(pathToFileURL(path.join(root, "utils/requestDemo.js")).href);
if (demoStyleOf("chat") !== "chat" || demoStyleOf("forum") !== "forum" || demoStyleOf(true) !== "forum" || demoStyleOf(false) !== null || demoStyleOf(undefined) !== null) { failed++; console.error("FAIL demoStyleOf"); }
if (!isCompletedTitle("✅ Completed") || isCompletedTitle("Apple request") || isCompletedTitle(undefined)) { failed++; console.error("FAIL isCompletedTitle"); }
if (demoId("demopick", "1", "2") !== "request:demopick:1:2" || demoId("demopick", "1") !== "request:demopick:1") { failed++; console.error("FAIL demoId"); }

const { afterBump, isBump, buildReminder } = await import(pathToFileURL(path.join(root, "utils/bumpReminder.js")).href);
const bump = { author: { id: "302050872383242240" }, content: "", embeds: [{ description: "Bump done! :thumbsup:" }] };
if (!isBump(bump) || isBump({ ...bump, author: { id: "1" } }) || isBump({ ...bump, embeds: [{ description: "Please wait another 60 minutes" }] })) { failed++; console.error("FAIL isBump"); }
if (afterBump({ lastBump: 5 }, 9).dueAt !== 9 + 7200000 || afterBump({ lastBump: 9, dueAt: 1 }, 5).dueAt !== 1) { failed++; console.error("FAIL afterBump"); }
buildReminder().embeds[0].toJSON();

process.exit(failed ? 1 : 0);
