// Greets new members in the welcome channel.
import { fileURLToPath } from "node:url";
import { EmbedBuilder } from "discord.js";
import { PANEL_COLOR } from "../config/theme.js";

const WELCOME_CHANNEL_ID = "1544178009697685654";
const INFO_CHANNEL_ID = "1579413063281672252";
const TICKETS_CHANNEL_ID = "1546101586659385344";
const picture = fileURLToPath(new URL("../assets/welcome.gif", import.meta.url)); // the bunny melts into "Welcome!"

export function buildWelcome(userId) {
  const text = [
    `**Want to join a neighbourhood or be our guest?** Open a ticket in <#${TICKETS_CHANNEL_ID}>.`,
    `**Just looking around?** Read about us in <#${INFO_CHANNEL_ID}>.`,
    "",
    "Hope to be baking with you soon!",
  ].join("\n");
  return {
    // outside the box, because only names out here send a notification
    content: `Hey <@${userId}>, something smells good in here... it must be you! 🐰`,
    embeds: [new EmbedBuilder().setDescription(text).setColor(PANEL_COLOR).setImage("attachment://welcome.gif")],
    files: [{ attachment: picture, name: "welcome.gif" }],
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
