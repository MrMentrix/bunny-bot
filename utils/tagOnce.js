// Adds farm tags on the founder's behalf. Put [{ "username", "tag" }] in data/tag-once.json; the file is removed when done.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseTags, saveTags } from "./farmTags.js";

const specPath = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data", "tag-once.json");

export async function addTagsOnce(guild) {
  if (!fs.existsSync(specPath)) return;
  for (const { username, tag } of JSON.parse(fs.readFileSync(specPath, "utf8"))) {
    const found = await guild.members.fetch({ query: username, limit: 10 });
    const member = found.find((m) => m.user.username === username);
    const tags = parseTags(tag);
    if (!member || !tags) {
      console.error(`Farm tag for ${username} not added: ${member ? "invalid tag" : "member not found"}.`);
      continue;
    }
    saveTags(member.id, tags, { replace: false });
    console.log(`Added ${tags.join(", ")} for ${username} (${member.displayName}).`);
  }
  fs.rmSync(specPath);
}
