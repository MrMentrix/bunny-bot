// Reminds the bump channel when the server can be bumped on DISBOARD again (2 hours after the last bump).
// No pings. If nobody bumps, the reminder comes back once a day; an older reminder is always removed first.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { EmbedBuilder } from "discord.js";
import { PANEL_COLOR } from "../config/theme.js";

const DISBOARD_ID = "302050872383242240";
const COOLDOWN = 2 * 60 * 60 * 1000;
const REPEAT = 24 * 60 * 60 * 1000;
const filePath = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data", "bumpReminder.json");

const read = () => (fs.existsSync(filePath) ? JSON.parse(fs.readFileSync(filePath, "utf8")) : {});
const write = (state) => fs.writeFileSync(filePath, JSON.stringify(state));

export const isBump = (message) =>
  message.author?.id === DISBOARD_ID && /bump done/i.test([message.content, ...(message.embeds ?? []).map((e) => e.description)].filter(Boolean).join("\n"));

// State after a bump: next reminder two hours later (an older bump changes nothing).
export function afterBump(state, bumpedAt) {
  return bumpedAt > (state.lastBump ?? 0) ? { ...state, lastBump: bumpedAt, dueAt: bumpedAt + COOLDOWN } : state;
}

export const buildReminder = () => ({
  embeds: [
    new EmbedBuilder()
      .setTitle("Time to bump! 🐰")
      .setDescription("Type `/bump` and send it. That puts us back at the top of the list, so new farmers can find us 🩷")
      .setColor(PANEL_COLOR),
  ],
  allowedMentions: { parse: [] },
});

const bumpChannel = (client) => client.channels.cache.find((c) => c.isTextBased?.() && !c.isThread?.() && /bump/i.test(c.name ?? ""));

const removeOld = async (channel, state) => {
  if (state.messageId) await channel.messages.delete(state.messageId).catch(() => null);
};

// DISBOARD may fill in its answer later, so this handles new and edited messages.
export async function handleBumpMessage(message) {
  try {
    if (message.author?.id !== DISBOARD_ID || !isBump(message)) return;
    const state = read();
    const next = afterBump(state, message.createdTimestamp);
    if (next === state) return;
    write({ ...next, messageId: null });
    const channel = bumpChannel(message.client);
    if (channel) await removeOld(channel, state);
    console.log("Bump noticed, next reminder in 2 hours.");
  } catch (error) {
    console.error("Bump reminder: could not note the bump:", error.message);
  }
}

async function tick(client) {
  let state = read();
  if (Date.now() < (state.dueAt ?? 0)) return;
  const channel = bumpChannel(client);
  if (!channel) return;
  // A bump made while the bot was away.
  const recent = await channel.messages.fetch({ limit: 30 });
  for (const message of recent.values()) if (isBump(message)) state = afterBump(state, message.createdTimestamp);
  if (Date.now() < (state.dueAt ?? 0)) return write(state);
  write({ ...state, dueAt: Date.now() + REPEAT }); // first, so a failure never repeats every minute
  await removeOld(channel, state);
  const message = await channel.send(buildReminder());
  write({ ...read(), messageId: message.id });
  console.log("Sent the bump reminder.");
}

export function startBumpReminder(client) {
  setInterval(() => tick(client).catch((error) => console.error("Bump reminder failed:", error.message)), 60_000);
}
