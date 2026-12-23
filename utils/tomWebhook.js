// Tom, the face of the request helper: the bot's own webhook "Tom" in the request channel (blond boy with a flat cap).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const TOM_NAME = "Tom";
const avatarFile = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data", "tom-avatar-full.png");

// Finds (or creates) the bot-owned webhook named Tom in the channel.
export async function getTomHook(channel) {
  const me = channel.client.user.id;
  const hooks = await channel.fetchWebhooks();
  const hook = hooks.find((h) => h.name === TOM_NAME && h.owner?.id === me);
  if (hook) return hook;
  return channel.createWebhook({ name: TOM_NAME, ...(fs.existsSync(avatarFile) ? { avatar: avatarFile } : {}), reason: "Request helper" });
}

export async function sendAsTom(channel, payload) {
  const hook = await getTomHook(channel);
  return { hook, message: await hook.send({ username: TOM_NAME, allowedMentions: { parse: [] }, ...payload }) };
}

// Edits a card: webhook-authored messages (Tom) through the webhook, older bot-authored ones with the normal edit.
export async function editAny(channel, message, payload) {
  if (message.webhookId) {
    const hook = await getTomHook(channel);
    if (hook.id === message.webhookId) return hook.editMessage(message.id, payload);
  }
  return message.edit(payload);
}

export async function deleteAny(channel, message) {
  if (message.webhookId) {
    const hook = await getTomHook(channel);
    if (hook.id === message.webhookId) return hook.deleteMessage(message.id);
  }
  return message.delete();
}
