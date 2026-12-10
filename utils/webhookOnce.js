// One-off webhook posts. Put the picture in data/ and the post in data/webhook-once.json:
// [{ "id", "channel": "regex on the channel name", "role": "regex on the role to tag", "webhook": "regex on the style webhook",
//    "text", "file": "name in data/" }] ("role" and "file" are optional). Each id is sent once (tracked in data/webhook-once.done.json).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dataDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data");
const specPath = path.join(dataDir, "webhook-once.json");
const donePath = path.join(dataDir, "webhook-once.done.json");
const STAFF_CATEGORY_ID = "1548676088341856396";

export async function sendWebhookOnce(guild) {
  if (!fs.existsSync(specPath)) return;
  const specs = JSON.parse(fs.readFileSync(specPath, "utf8"));
  const done = fs.existsSync(donePath) ? JSON.parse(fs.readFileSync(donePath, "utf8")) : [];
  for (const spec of specs.filter((s) => !done.includes(s.id))) {
    const file = spec.file ? path.join(dataDir, spec.file) : null;
    const channels = (await guild.channels.fetch()).filter(
      (c) => c?.isTextBased() && c.parentId !== STAFF_CATEGORY_ID && new RegExp(spec.channel, "i").test(c.name)
    );
    const role = spec.role ? (await guild.roles.fetch()).find((r) => new RegExp(spec.role, "i").test(r.name)) : null;
    if (channels.size !== 1 || (spec.role && !role) || (file && !fs.existsSync(file))) {
      console.error(`Webhook post ${spec.id} skipped: channels [${channels.map((c) => c.name).join(", ")}], role ${role?.name ?? "not found"}.`);
      continue;
    }
    const channel = channels.first();
    const hooks = await guild.fetchWebhooks();
    const style = hooks.find((hook) => new RegExp(spec.webhook, "i").test(hook.name));
    const own =
      hooks.find((hook) => hook.channelId === channel.id && hook.owner?.id === guild.client.user.id) ??
      (await channel.createWebhook({ name: "Bunny Notices" }));
    await own.send({
      content: role ? `<@&${role.id}> ${spec.text}` : spec.text,
      files: file ? [file] : [],
      username: style?.name ?? "Bunny",
      avatarURL: style?.avatarURL({ size: 256 }) ?? undefined,
      allowedMentions: { parse: [], roles: role ? [role.id] : [] },
    });
    done.push(spec.id);
    fs.writeFileSync(donePath, JSON.stringify(done));
    console.log(`Posted ${spec.id} in ${channel.name} as ${style?.name ?? "Bunny"}.`);
  }
}
