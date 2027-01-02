import { ChannelType } from "discord.js";
import { getGuildConfig } from "./configStore.js";

// Channels where every message automatically gets its own thread ("threads only" behaviour).
// Override per guild with the config key "threads-only-channel"; the default is the giveaway-claim channel.
const DEFAULT_THREADS_ONLY_CHANNEL_IDS = ["1549587512379310080"];

// The workshop: a message opens a thread named after its text. Off until the texts that open a thread are read, not only those inside.
const WORKSHOP_CHANNEL_ID = "1546650810090262581";
const WORKSHOP_THREADS = false;
const isWorkshop = (message) => WORKSHOP_THREADS && message.channelId === WORKSHOP_CHANNEL_ID;
export const workshopThreadName = (content) => String(content ?? "").replace(/<[^>]*>|https?:\/\/\S+/g, " ").replace(/\s+/g, " ").trim().slice(0, 60) || "New idea";

function isThreadsOnlyChannel(message) {
  if (isWorkshop(message)) return true;
  const configured = getGuildConfig(message.guildId)["threads-only-channel"];
  const ids = configured ? [configured] : DEFAULT_THREADS_ONLY_CHANNEL_IDS;
  return ids.includes(message.channelId);
}

export function threadNameFor(message) {
  const who = message.member?.displayName ?? message.author.username;
  const text = (message.content ?? "").replace(/\s+/g, " ").trim();
  const name = text ? `${who}: ${text}` : `${who}'s claim`;
  return name.slice(0, 100);
}

export async function handleThreadsOnlyMessage(message) {
  if (!message.guildId || message.author?.bot || message.system) return;
  if (message.channel.type !== ChannelType.GuildText) return; // threads/forums/etc. are ignored
  if (!isThreadsOnlyChannel(message)) return;

  try {
    await message.startThread({
      name: isWorkshop(message) ? workshopThreadName(message.content) : threadNameFor(message),
      autoArchiveDuration: isWorkshop(message) ? 10080 : 1440,
      reason: "Threads-only channel: one thread per message",
    });
  } catch (error) {
    console.error("Failed to create thread in threads-only channel:", error.message);
  }
}
