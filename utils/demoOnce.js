// One-off demo of the derby registration for the founder only: Grand Master posts it in a private thread
// (parent: derby-checklist) that only she is added to. Triggered by data/demo-once.json, removed afterwards.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ChannelType } from "discord.js";
import { HOODS } from "../config/derby.js";
import { buildRegistration, nextStart } from "./derbyViews.js";
import { checklistChannel, grandMaster } from "./derbyRegistration.js";

const specPath = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data", "demo-once.json");
const FOUNDER_ID = "1229714525859872778";

export async function sendDemoOnce(client) {
  if (!fs.existsSync(specPath)) return;
  fs.unlinkSync(specPath); // first, so a failure never repeats it
  const guild = client.guilds.cache.first();
  const parent = await checklistChannel(guild);
  const thread = await parent.threads.create({
    name: "registration-demo",
    type: ChannelType.PrivateThread,
    invitable: false,
    reason: "Private registration demo",
  });
  await thread.members.add(FOUNDER_ID);
  const start = nextStart(Date.now());
  const { hook, as } = await grandMaster(guild, parent);
  const { embeds, components } = buildRegistration(HOODS[0], { start, answers: {}, verified: [] }, "chill");
  for (const row of components) for (const c of row.components) c.setDisabled(true);
  await hook.send({ ...as, threadId: thread.id, embeds, components, allowedMentions: { parse: [] } });
  await thread.send({ content: "Demo of the new registration post (buttons switched off, no ping). Only you are in this thread.", allowedMentions: { parse: [] } });
  console.log("Posted the registration demo thread.");
}
