// The derby header in every task-log channel after a derby ends, e.g. "Chill Bunny Derby | 8 – 14 December".
// It tells apart the task logs of each derby. Posted by the Greg webhook.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { TYPES, STAFF_CATEGORY_ID } from "../config/derby.js";
import { readState } from "./derbyStore.js";
import { DAY, nextStart } from "./derbyViews.js";

const FOUNDER_ID = "1229714525859872778";
const CHANNELS = /(sugar|honey|fudge|butter|cream)bunnies-task-log$/i;
const AFTER_END = 5 * 60 * 1000; // Monday 08:05 UTC, when no more logs can be posted
const WINDOW = 12 * 60 * 60 * 1000; // not sent any later than this by itself
const filePath = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data", "derbyHeaders.json");

const load = () => (fs.existsSync(filePath) ? JSON.parse(fs.readFileSync(filePath, "utf8")) : { sent: {}, asked: {} });
const save = (state) => fs.writeFileSync(filePath, JSON.stringify(state));
const month = (ms) => new Date(ms).toLocaleString("en-GB", { month: "long", timeZone: "UTC" });
const day = (ms) => new Date(ms).getUTCDate();

// The derby that started most recently (running or just ended).
export const latestStart = (now) => nextStart(now) - 7 * DAY;

export function headerText(type, start) {
  const end = start + 6 * DAY;
  const range = month(start) === month(end) ? `${day(start)} – ${day(end)} ${month(end)}` : `${day(start)} ${month(start)} – ${day(end)} ${month(end)}`;
  const name = type === "chill" ? "Chill Bunny" : TYPES[type];
  return `# ${name} Derby | ${range}`;
}

// Posts the header in all task-log channels and remembers it. Resolves to the channel names that failed.
export async function postHeaders(guild, type, start) {
  const hooks = await guild.fetchWebhooks();
  const style = hooks.find((hook) => /greg/i.test(hook.name));
  const channels = guild.channels.cache.filter((c) => c.isTextBased() && c.parentId !== STAFF_CATEGORY_ID && CHANNELS.test(c.name));
  const failed = [];
  for (const channel of channels.values()) {
    try {
      const own =
        hooks.find((h) => h.channelId === channel.id && h.owner?.id === guild.client.user.id) ??
        (await channel.createWebhook({ name: "Bunny Notices" }));
      await own.send({
        content: headerText(type, start),
        username: style?.name ?? "Greg",
        avatarURL: style?.avatarURL({ size: 256 }) ?? undefined,
        allowedMentions: { parse: [] },
      });
    } catch (error) {
      console.error(`Derby header failed in ${channel.name}:`, error.message);
      failed.push(channel.name);
    }
  }
  const state = load();
  state.sent[start] = true;
  save(state);
  return failed;
}

async function tick(client) {
  const now = Date.now();
  const start = latestStart(now);
  const end = start + 6 * DAY;
  const state = load();
  if (start === Date.UTC(2026, 11, 8, 8)) return; // posted by hand
  if (state.sent[start] || now < end + AFTER_END || now > end + WINDOW) return;
  const type = readState().types?.[start];
  for (const guild of client.guilds.cache.values()) {
    if (type) {
      const failed = await postHeaders(guild, type, start);
      console.log(`Posted the derby header${failed.length ? ` (failed: ${failed.join(", ")})` : ""}.`);
    } else if (!state.asked[start]) {
      state.asked[start] = true;
      save(state);
      const user = await client.users.fetch(FOUNDER_ID);
      await user.send("The derby has ended, but I don't know its type, so I haven't posted the header in the task logs. Please run `/tasklog header` and pick the type.");
    }
  }
}

export function startDerbyHeaders(client) {
  setInterval(() => tick(client).catch((error) => console.error("Derby header failed:", error.message)), 60_000);
}
