// One-off: adds channels to the Onboarding default channels (the Server Guide list) without touching anything else.
// data/onboarding-once.json: { "id", "add": ["channel id", ...] }. Runs once per id (data/onboarding-once.done.json).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dataDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data");
const specPath = path.join(dataDir, "onboarding-once.json");
const donePath = path.join(dataDir, "onboarding-once.done.json");

export async function addDefaultChannelsOnce(guild) {
  if (!fs.existsSync(specPath)) return;
  const spec = JSON.parse(fs.readFileSync(specPath, "utf8"));
  const done = fs.existsSync(donePath) ? JSON.parse(fs.readFileSync(donePath, "utf8")) : [];
  if (done.includes(spec.id)) return;
  const current = await guild.fetchOnboarding();
  const before = [...current.defaultChannels.keys()];
  const after = [...new Set([...before, ...spec.add])];
  await guild.editOnboarding({ defaultChannels: after, reason: "Tickets copy in the Server Guide" });
  done.push(spec.id);
  fs.writeFileSync(donePath, JSON.stringify(done));
  console.log(`Onboarding default channels: ${before.length} -> ${after.length}.`);
}
