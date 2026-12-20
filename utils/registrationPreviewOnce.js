// One-off: posts a look-alike of a derby registration post (embed only, no buttons, nothing is saved) in a private channel.
// data/registration-preview.json: { "id", "channel": "channel name", "hood": "cream", "type": "mystery" }.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { HOODS } from "../config/derby.js";
import { buildRegistration } from "./derbyViews.js";

const dataDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data");
const specPath = path.join(dataDir, "registration-preview.json");
const donePath = path.join(dataDir, "registration-preview.done.json");

export async function previewRegistrationOnce(guild) {
  if (!fs.existsSync(specPath)) return;
  const spec = JSON.parse(fs.readFileSync(specPath, "utf8"));
  const done = fs.existsSync(donePath) ? JSON.parse(fs.readFileSync(donePath, "utf8")) : [];
  if (done.includes(spec.id)) return;
  fs.writeFileSync(donePath, JSON.stringify([...done, spec.id]));
  const channel = (await guild.channels.fetch()).find((c) => c?.isTextBased() && c.name === spec.channel);
  if (!channel) return console.error(`Registration preview skipped: channel ${spec.channel} not found.`);
  // The next derby starts on a Tuesday at 08:00 UTC.
  const now = new Date();
  const start = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + ((2 - now.getUTCDay() + 7) % 7 || 7), 8);
  const hood = HOODS.find((h) => h.key === spec.hood);
  const { embeds } = buildRegistration(hood, { start, answers: {}, verified: [] }, spec.type);
  await channel.send({ content: "**PREVIEW** (not live, no buttons)", embeds, allowedMentions: { parse: [] } });
  console.log(`Registration preview posted in ${channel.name}.`);
}
