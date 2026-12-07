import { ChannelType } from "discord.js";
import { getGuildConfig } from "./configStore.js";

// Channels where every message automatically gets its own thread ("threads only" behaviour).
// Override per guild with the config key "threads-only-channel"; the default is the giveaway-claim channel.
const DEFAULT_THREADS_ONLY_CHANNEL_IDS = ["1549587512379310080"];

function isThreadsOnlyChannel(message) {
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
      name: threadNameFor(message),
      autoArchiveDuration: 1440,
      reason: "Threads-only channel: one thread per message",
    });
  } catch (error) {
    console.error("Failed to create thread in threads-only channel:", error.message);
  }
}
