// Tells staff when someone leaves the server, in its own channel in the staff category.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ChannelType, EmbedBuilder, PermissionFlagsBits } from "discord.js";
import { PANEL_COLOR } from "../config/theme.js";

const STAFF_CATEGORY_ID = "1548676088341856396";
const CHANNEL_NAME = "👮🏼‍♀️∣│member-leaves";
const filePath = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data", "leaveLog.json");

const savedId = () => (fs.existsSync(filePath) ? JSON.parse(fs.readFileSync(filePath, "utf8")).channelId : null);

// Finds the channel, creating it with the staff category's permissions if needed.
export async function ensureLeaveChannel(guild) {
  const category = guild.channels.cache.get(STAFF_CATEGORY_ID);
  if (!category) return null;
  const existing =
    guild.channels.cache.get(savedId()) ??
    guild.channels.cache.find((c) => c.parentId === category.id && c.name.endsWith("member-leaves"));
  const channel =
    existing ?? (await guild.channels.create({ name: CHANNEL_NAME, type: ChannelType.GuildText, parent: category, reason: "Leave notifications" }));
  // Never visible to everyone, even if the category is.
  if (!existing && channel.permissionsFor(guild.roles.everyone).has(PermissionFlagsBits.ViewChannel)) {
    await channel.permissionOverwrites.edit(guild.roles.everyone, { ViewChannel: false });
  }
  if (!existing) console.log(`Created the leave channel ${channel.id}.`);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify({ channelId: channel.id }));
  return channel;
}

const when = (timestamp) => (timestamp ? `<t:${Math.floor(timestamp / 1000)}:D> (<t:${Math.floor(timestamp / 1000)}:R>)` : "unknown");

export function buildLeaveEmbed(member) {
  const roles = [...member.roles.cache.values()]
    .filter((role) => role.id !== member.guild.id)
    .sort((a, b) => b.position - a.position)
    .map((role) => `<@&${role.id}>`)
    .join(", ");
  return new EmbedBuilder()
    .setTitle("A member left 👋")
    .setDescription(
      [
        `**Name:** ${member.displayName}`,
        `**Username:** ${member.user.username}`,
        `**User:** <@${member.id}>`,
        `**ID:** ${member.id}`,
        `**Joined server:** ${when(member.joinedTimestamp)}`,
        `**Account created:** ${when(member.user.createdTimestamp)}`,
        `**Roles:** ${member.partial ? "unknown" : roles || "none"}`.slice(0, 3000),
      ].join("\n")
    )
    .setThumbnail(member.user.displayAvatarURL({ size: 256 }))
    .setColor(PANEL_COLOR)
    .setTimestamp();
}

export async function handleMemberLeave(member) {
  try {
    const channel = await ensureLeaveChannel(member.guild);
    await channel?.send({ embeds: [buildLeaveEmbed(member)], allowedMentions: { parse: [] } });
  } catch (error) {
    console.error("Failed to report a leaving member:", error.message);
  }
}
