// One-off giveaway posted on the founder's behalf. Spec in data/giveaway-once.json:
// { "id", "channelId", "hostId", "prize", "message", "roleIds", "winnerCount", "hours" or "endsAt" (ms), "anonymous", "note", "noteRoleIds" }. Each id is posted once.
// note: a text below the tags that may ping noteRoleIds, who cannot enter yet.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { makePicture } from "./giveawayPicture.js";
import { buildGiveawayMessage, byRank } from "./giveawayScheduler.js";
import { getGiveaway, saveGiveaway } from "./giveawayStore.js";

const dataDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data");
const specPath = path.join(dataDir, "giveaway-once.json");
const donePath = path.join(dataDir, "giveaway-once.done.json");

export async function postGiveawayOnce(client) {
  if (!fs.existsSync(specPath)) return;
  const spec = JSON.parse(fs.readFileSync(specPath, "utf8"));
  const done = fs.existsSync(donePath) ? JSON.parse(fs.readFileSync(donePath, "utf8")) : [];
  if (done.includes(spec.id)) return;
  const channel = await client.channels.fetch(spec.channelId);
  // "edit": message id of an existing giveaway that gets a new text ("message", optional) and the picture; nobody is pinged.
  if (spec.edit) {
    const old = getGiveaway(spec.edit);
    if (!old) return console.error(`Giveaway ${spec.edit} not found, ${spec.id} skipped.`);
    const picture = await makePicture(old.prize, old.roleIds);
    const giveaway = getGiveaway(spec.edit); // read again: members may have entered while the picture was drawn
    giveaway.message = spec.message ?? giveaway.message;
    giveaway.picture = picture.name;
    saveGiveaway(spec.edit, giveaway);
    await (await channel.messages.fetch(spec.edit)).edit({ ...buildGiveawayMessage(client, giveaway, picture.file), attachments: [] });
    fs.writeFileSync(donePath, JSON.stringify([...done, spec.id]));
    return console.log(`Edited the giveaway ${spec.edit} (${spec.id}).`);
  }
  const picture = await makePicture(spec.prize, spec.roleIds);
  const giveaway = {
    guildId: channel.guildId,
    channelId: channel.id,
    hostId: spec.hostId,
    prize: spec.prize,
    message: spec.message,
    picture: picture.name,
    roleIds: spec.roleIds,
    winnerCount: spec.winnerCount,
    anonymous: spec.anonymous || undefined,
    endsAt: spec.endsAt ?? Date.now() + spec.hours * 3_600_000,
    status: "active",
    entries: [],
    winners: [],
  };
  // Marked first: a crash must never post (and ping) twice.
  fs.writeFileSync(donePath, JSON.stringify([...done, spec.id]));
  const message = await channel.send({
    ...buildGiveawayMessage(client, giveaway, picture.file),
    content: [byRank(spec.roleIds).map((id) => `<@&${id}>`).join(" "), spec.note].filter(Boolean).join("\n\n"),
    allowedMentions: { parse: [], roles: [...spec.roleIds, ...(spec.noteRoleIds ?? [])] },
  });
  saveGiveaway(message.id, giveaway);
  console.log(`Posted the giveaway ${spec.id} as ${message.id}.`);
}
