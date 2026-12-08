// Greets new members in the welcome channel.
import { EmbedBuilder } from "discord.js";
import { PANEL_COLOR } from "../config/theme.js";
import { farmNameRow } from "../commands/farmname.js";

const WELCOME_CHANNEL_ID = "1544178009697685654";
const INFO_CHANNEL_ID = "1579413063281672252";
const TICKETS_CHANNEL_ID = "1546101586659385344";
const RULES_CHANNEL_ID = "1544218002000580648";

export function buildWelcome(userId) {
  const text = [
    `Hey <@${userId}>, welcome to **Bunny Bakers**!`,
    "We're home to five Hay Day neighbourhoods, from ultra competitive to beginner-friendly, so there's something baking for everyone.",
    "",
    `Have a read about us in <#${INFO_CHANNEL_ID}>, then open a ticket in <#${TICKETS_CHANNEL_ID}> to join the batch, or just hop in as a guest for a taste.`,
    "",
    `Our <#${RULES_CHANNEL_ID}> vary between hoods, but all share two core ingredients:`,
    "320 point tasks only",
    "14 hour delayed derby start",
    "",
    "Hope to be baking with you soon!",
    "",
    "Tap below to set your farm name and level 🚜",
  ].join("\n");
  return {
    embeds: [new EmbedBuilder().setDescription(text).setColor(PANEL_COLOR)],
    components: [farmNameRow()],
    allowedMentions: { parse: [], users: [userId] },
  };
}

export async function handleMemberJoin(member) {
  if (member.user.bot) return;
  try {
    const channel = await member.client.channels.fetch(WELCOME_CHANNEL_ID);
    if (channel.guildId !== member.guild.id) return;
    await channel.send(buildWelcome(member.id));
  } catch (error) {
    console.error("Failed to send the welcome message:", error.message);
  }
}
