// Staff responsibilities in the staff category. Edit DUTIES and the post updates on the next start.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ChannelType, EmbedBuilder, PermissionFlagsBits } from "discord.js";
import { PANEL_COLOR } from "../config/theme.js";

const STAFF_CATEGORY_ID = "1548676088341856396";
const CHANNEL_NAME = "👮🏼‍♀️∣│staff-duties";
const filePath = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data", "staffDuties.json");

export const DUTIES = [
  {
    title: "🎁 Daily Freebie Poster",
    lines: [
      "• Every 24 hours, check the free daily gift on the Hay Day website",
      "• Take a screenshot of it",
      "• Post the screenshot in the freebie channel",
      "• Tag the Hay Day Freebies role, so everyone who wants freebies sees it",
    ],
  },
  {
    title: "🎓 Bunny Academy Tutor",
    lines: [
      "• Answer members' questions in the Bunny Academy",
      "• Keep the guides there accurate and up to date",
      "• Help new players learn derby basics, especially for our lowest hood",
    ],
  },
];

export const buildEmbeds = () =>
  DUTIES.map(({ title, lines }) => new EmbedBuilder().setTitle(title).setDescription(lines.join("\n")).setColor(PANEL_COLOR));

export async function setupStaffDuties(guild) {
  const category = guild.channels.cache.get(STAFF_CATEGORY_ID);
  if (!category) return;
  const saved = fs.existsSync(filePath) ? JSON.parse(fs.readFileSync(filePath, "utf8")) : {};
  let channel =
    guild.channels.cache.get(saved.channelId) ??
    guild.channels.cache.find((c) => c.parentId === category.id && c.name.endsWith("staff-duties"));
  if (!channel) {
    channel = await guild.channels.create({ name: CHANNEL_NAME, type: ChannelType.GuildText, parent: category, reason: "Staff responsibilities" });
    if (channel.permissionsFor(guild.roles.everyone).has(PermissionFlagsBits.ViewChannel)) {
      await channel.permissionOverwrites.edit(guild.roles.everyone, { ViewChannel: false });
    }
    console.log(`Created the staff duties channel ${channel.id}.`);
  }
  const payload = { content: "**Staff responsibilities**", embeds: buildEmbeds(), allowedMentions: { parse: [] } };
  const old = saved.messageId ? await channel.messages.fetch(saved.messageId).catch(() => null) : null;
  const message = old ? await old.edit(payload) : await channel.send(payload);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify({ channelId: channel.id, messageId: message.id }));
}
