// Chill derby: reminds CreamBunnies at the daily task reset (00:00 UTC), under the Strongman webhook's name and picture.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const CHANNEL_ID = "1544214273163796561"; // creambunnies-derby
export const FIRST = Date.UTC(2026, 11, 9);
export const LAST = Date.UTC(2026, 11, 14); // last reset of the derby that started 8 December
const DAY = 86_400_000;
const GRACE = 3_600_000; // still send if the bot was down at midnight
const filePath = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data", "taskReset.json");

const ROLE_ID = "1544223386924753006"; // CreamBunnies
const MESSAGE = "<@&1544223386924753006>\n**Daily task reset!** 🐇\nYour 5 daily derby tasks have reset. Hop to it!";

const lastSent = () => (fs.existsSync(filePath) ? JSON.parse(fs.readFileSync(filePath, "utf8")).last : 0);

// The next reset still to be sent, or null once the derby is over.
export function nextReset(now, sent = 0) {
  for (let at = FIRST; at <= LAST; at += DAY) {
    if (at > sent && now < at + GRACE) return at;
  }
  return null;
}

async function send(client) {
  const channel = await client.channels.fetch(CHANNEL_ID);
  const hooks = await channel.guild.fetchWebhooks();
  const style = hooks.find((hook) => /strong\s*man/i.test(hook.name));
  const own =
    hooks.find((hook) => hook.channelId === CHANNEL_ID && hook.owner?.id === client.user.id) ??
    (await channel.createWebhook({ name: "Bunny Notices" }));
  await own.send({
    content: MESSAGE,
    username: style?.name ?? "Strongman",
    avatarURL: style?.avatarURL({ size: 256 }) ?? undefined,
    allowedMentions: { parse: [], roles: [ROLE_ID] },
  });
}

export function startTaskReset(client) {
  const at = nextReset(Date.now(), lastSent());
  if (at === null) return;
  setTimeout(async () => {
    try {
      await send(client);
      console.log("Sent the daily task reset reminder.");
    } catch (error) {
      console.error("Failed to send the task reset reminder:", error.message);
    }
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify({ last: at }));
    startTaskReset(client);
  }, Math.max(at - Date.now(), 0));
}
