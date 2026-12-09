// One-off: posts the daily freebie screenshot (data/freebie-once.png) in the freebies channel as Tilly, tagging the freebies role.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dataDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data");
const image = path.join(dataDir, "freebie-once.png");
const marker = path.join(dataDir, "freebie-once.done");
const STAFF_CATEGORY_ID = "1548676088341856396";

export async function sendFreebieOnce(guild) {
  if (fs.existsSync(marker) || !fs.existsSync(image)) return;
  const channels = await guild.channels.fetch();
  const channel = channels.find((c) => c?.isTextBased() && c.parentId !== STAFF_CATEGORY_ID && /freebie/i.test(c.name));
  const roles = await guild.roles.fetch();
  const role = roles.find((r) => /freebies/i.test(r.name));
  if (!channel || !role) {
    console.error(`Freebie post skipped: channel ${channel?.name ?? "not found"}, role ${role?.name ?? "not found"}.`);
    return;
  }
  const hooks = await guild.fetchWebhooks();
  const style = hooks.find((hook) => /tilly/i.test(hook.name));
  const own =
    hooks.find((hook) => hook.channelId === channel.id && hook.owner?.id === guild.client.user.id) ??
    (await channel.createWebhook({ name: "Bunny Notices" }));
  await own.send({
    content: `<@&${role.id}> The free daily gift is up: **1 Mallet**!`,
    files: [image],
    username: style?.name ?? "Tilly",
    avatarURL: style?.avatarURL({ size: 256 }) ?? undefined,
    allowedMentions: { parse: [], roles: [role.id] },
  });
  fs.writeFileSync(marker, new Date().toISOString());
  console.log(`Posted the freebie in ${channel.name} as ${style?.name ?? "Tilly"}.`);
}
