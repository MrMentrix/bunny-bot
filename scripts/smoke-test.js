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

process.exit(failed ? 1 : 0);
