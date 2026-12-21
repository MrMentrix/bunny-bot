// One-off channel changes. data/channel-once.json: [{ "id", "channel": "channel id", "parent": "category id (optional)", "name": "new name (optional)" }].
// Each id runs once (data/channel-once.done.json). Permissions of the channel are kept (no sync with the category).
import fs from "node:fs";
import path from "node:path";
import { getAllTickets } from "./ticketStore.js";
import { fileURLToPath } from "node:url";

const dataDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data");
const specPath = path.join(dataDir, "channel-once.json");
const donePath = path.join(dataDir, "channel-once.done.json");

// Letters in a fancy font (e.g. math italic) -> plain letters, so names can be matched.
const plain = (name) => name.normalize("NFKD").replace(/[^\p{L}\p{N} ]/gu, "").toLowerCase();

// Writes `text` in the same letter font as `model` (a name of an existing channel or category) and keeps its decoration.
function inStyleOf(model, text) {
  const chars = [...model];
  const first = chars.findIndex((c) => /^[A-Za-z]$/.test(c.normalize("NFKD")[0] ?? "") || /\p{L}/u.test(c));
  let last = first;
  while (last + 1 < chars.length && /\p{L}/u.test(chars[last + 1])) last++;
  const letter = chars[first];
  const base = letter.normalize("NFKD")[0]; // plain letter of the model's first character
  const upper = base === base.toUpperCase();
  const offset = letter.codePointAt(0) - (base.toUpperCase().charCodeAt(0) - 65) - (upper ? 0 : 0);
  const styled = [...text.toUpperCase()].map((c) => (/[A-Z]/.test(c) ? String.fromCodePoint(offset + c.charCodeAt(0) - 65) : c)).join("");
  return chars.slice(0, first).join("") + styled + chars.slice(last + 1).join("");
}

export async function changeChannelsOnce(guild) {
  if (!fs.existsSync(specPath)) return;
  const specs = JSON.parse(fs.readFileSync(specPath, "utf8"));
  const done = fs.existsSync(donePath) ? JSON.parse(fs.readFileSync(donePath, "utf8")) : [];
  for (const spec of specs.filter((s) => !done.includes(s.id))) {
    const all = await guild.channels.fetch();
    // "find": plain-letter name of a category, instead of an id. "styleFrom": plain name of a channel whose category name is the model.
    const channel = spec.find
      ? all.find((c) => c?.type === 4 && plain(c.name).includes(spec.find))
      : await guild.channels.fetch(spec.channel).catch(() => null);
    if (spec.styleFrom) {
      const sample = all.find((c) => c?.parentId && c.name.toLowerCase().includes(spec.styleFrom));
      const model = sample && all.get(sample.parentId)?.name;
      if (model && spec.text) spec.name = inStyleOf(model, spec.text);
      console.log(`Channel change ${spec.id}: model "${model}" -> "${spec.name}".`);
    }
    // "lockTicketThreads": true: nobody can start threads in the existing ticket channels any more.
    if (spec.lockTicketThreads) {
      for (const channelId of Object.keys(getAllTickets())) {
        const ticketChannel = await guild.channels.fetch(channelId).catch(() => null);
        if (!ticketChannel) continue;
        await ticketChannel.permissionOverwrites.edit(guild.roles.everyone, { CreatePublicThreads: false, CreatePrivateThreads: false });
        console.log(`No threads in ticket ${ticketChannel.name}.`);
      }
      done.push(spec.id);
      fs.writeFileSync(donePath, JSON.stringify(done));
      continue;
    }
    // "readOnlyCategory": id of a category: every channel in it (and the category) becomes read-only for @everyone.
    if (spec.readOnlyCategory) {
      const deny = { SendMessages: false, CreatePublicThreads: false, CreatePrivateThreads: false, SendMessagesInThreads: false };
      const category = await guild.channels.fetch(spec.readOnlyCategory);
      await category.permissionOverwrites.edit(guild.roles.everyone, deny);
      for (const child of all.filter((c) => c?.parentId === category.id).values()) {
        await child.permissionOverwrites.edit(guild.roles.everyone, deny);
        console.log(`Read-only for everyone: ${child.name}.`);
      }
      done.push(spec.id);
      fs.writeFileSync(donePath, JSON.stringify(done));
      continue;
    }
    if (!channel) {
      console.error(`Channel change ${spec.id} skipped: channel ${spec.channel} not found.`);
      continue;
    }
    // "newCategory": {name, after: "category id"}: a new category right below that one, the channel moves into it.
    if (spec.newCategory) {
      const after = await guild.channels.fetch(spec.newCategory.after);
      const category = await guild.channels.create({ name: spec.newCategory.name, type: 4, position: after.position + 1, reason: "Server Guide" });
      spec.parent = category.id;
      console.log(`Created category ${category.name} (${category.id}).`);
    }
    if (spec.parent) await channel.setParent(spec.parent, { lockPermissions: false });
    // "readOnly": true: @everyone can still see the channel but can't write or start threads in it (needed for Server Guide resources).
    if (spec.readOnly) await channel.permissionOverwrites.edit(guild.roles.everyone, { SendMessages: false, CreatePublicThreads: false, CreatePrivateThreads: false, SendMessagesInThreads: false });
    if (spec.name) await channel.setName(spec.name);
    // "prefix": puts this in front of the current name, replacing a leading 🎁/🔂/✅ (for claim threads).
    if (spec.prefix) await channel.setName(`${spec.prefix} ${channel.name.replace(/^(🎁|🔂|✅)\s*/u, "")}`.slice(0, 100));
    done.push(spec.id);
    fs.writeFileSync(donePath, JSON.stringify(done));
    console.log(`Channel change ${spec.id} done: ${channel.name} (parent ${channel.parentId}).`);
  }
}
