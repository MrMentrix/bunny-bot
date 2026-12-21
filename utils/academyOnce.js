// One-off academy tips on the founder's behalf. data/academy-once.json: [{ id, title, text, topic, files: ["name in data/"] }].
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { findAcademy, postTip, tagIds, teacherWebhook } from "./academy.js";

const dataDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data");
const specPath = path.join(dataDir, "academy-once.json");
const donePath = path.join(dataDir, "academy-once.done.json");

export async function postAcademyOnce(guild) {
  if (!fs.existsSync(specPath)) return;
  const forum = findAcademy(guild);
  if (!forum) return;
  const done = fs.existsSync(donePath) ? JSON.parse(fs.readFileSync(donePath, "utf8")) : [];
  for (const spec of JSON.parse(fs.readFileSync(specPath, "utf8")).filter((s) => !done.includes(s.id))) {
    done.push(spec.id);
    fs.writeFileSync(donePath, JSON.stringify(done)); // first, so it is never posted twice
    const files = (spec.files ?? []).map((name) => path.join(dataDir, name));
    // "addTags": ["Easy"]: these tags are added to the existing tip with this title.
    if (spec.addTags) {
      const active = await forum.threads.fetchActive();
      const thread = active.threads.find((t) => t.name === spec.title);
      if (!thread) { console.error(`Academy retag ${spec.id} skipped: no tip "${spec.title}".`); continue; }
      await thread.setAppliedTags([...new Set([...thread.appliedTags, ...tagIds(forum, ...spec.addTags)])]);
      console.log(`Tagged the academy tip ${spec.id}.`);
      continue;
    }
    // "edit": true: the existing tip with this title gets the new text (its first post is edited through the Teacher webhook).
    if (spec.edit) {
      const active = await forum.threads.fetchActive();
      const thread = active.threads.find((t) => t.name === spec.title);
      if (!thread) { console.error(`Academy edit ${spec.id} skipped: no tip "${spec.title}".`); continue; }
      const { hook } = await teacherWebhook(guild, forum);
      await hook.editMessage(thread.id, { content: spec.text, threadId: thread.id });
      console.log(`Edited the academy tip ${spec.id}.`);
      continue;
    }
    await postTip(guild, forum, { title: spec.title, text: spec.text, topic: spec.topic, files });
    console.log(`Posted the academy tip ${spec.id}.`);
  }
}
