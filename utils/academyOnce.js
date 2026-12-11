// One-off academy tips on the founder's behalf. data/academy-once.json: [{ id, title, text, topic, files: ["name in data/"] }].
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { findAcademy, postTip } from "./academy.js";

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
    await postTip(guild, forum, { title: spec.title, text: spec.text, topic: spec.topic, files });
    console.log(`Posted the academy tip ${spec.id}.`);
  }
}
