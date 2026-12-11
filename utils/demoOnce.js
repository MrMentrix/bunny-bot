// One-off demo of the derby registration, sent only to the founder as a DM (buttons disabled).
// Triggered by data/demo-once.json; the file is removed afterwards.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { HOODS } from "../config/derby.js";
import { nextStart } from "./derbyViews.js";
import { buildRegistration } from "./derbyViews.js";
import { readState } from "./derbyStore.js";

const specPath = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data", "demo-once.json");
const FOUNDER_ID = "1229714525859872778";

export async function sendDemoOnce(client) {
  if (!fs.existsSync(specPath)) return;
  fs.unlinkSync(specPath); // first, so a failure never repeats it
  const start = nextStart(Date.now());
  const type = readState().types?.[start] ?? "chill";
  const { embeds, components } = buildRegistration(HOODS[0], { start, answers: {}, verified: [] }, type);
  for (const row of components) for (const c of row.components) c.setDisabled(true);
  const user = await client.users.fetch(FOUNDER_ID);
  await user.send({
    content: `**Demo of the registration post** (only you see this; the buttons are switched off). The real post tags the CreamBunnies role and is sent by Grand Master. The type shown is a sample.`,
    embeds,
    components,
  });
  console.log("Sent the registration demo.");
}
