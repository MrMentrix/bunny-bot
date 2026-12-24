// The private forum with the logs of closed tickets: one post per ticket, one tag per ticket type. Created once, next to the old application log.
import { ChannelType, PermissionFlagsBits, PermissionsBitField } from "discord.js";
import { TICKET_TYPES } from "../config/ticketTypes.js";
import { getGuildConfig, setGuildValue } from "./configStore.js";

const FORUM_NAME = "🪵∣│ticket-logs";
const SETTING = "ticket-log-forum";
const BOT_ACCESS = [
  PermissionFlagsBits.ViewChannel,
  PermissionFlagsBits.ReadMessageHistory,
  PermissionFlagsBits.SendMessages,
  PermissionFlagsBits.SendMessagesInThreads,
  PermissionFlagsBits.CreatePublicThreads,
  PermissionFlagsBits.ManageThreads,
  PermissionFlagsBits.ManageWebhooks,
  PermissionFlagsBits.EmbedLinks,
  PermissionFlagsBits.AttachFiles,
];

export const LOG_TAGS = Object.values(TICKET_TYPES).map(({ tag, emoji }) => ({ name: tag, emoji: { name: emoji } }));

// The overwrites of `channel` for a new private channel: never visible to everyone, `botAccess` for the bot, `denied` for all others.
export function copyOverwrites(channel, botAccess, denied = []) {
  const everyone = channel.guild.roles.everyone.id;
  const me = channel.client.user.id;
  const copies = [...channel.permissionOverwrites.cache.values()].map(({ id, type, allow, deny }) => ({ id, type, allow: allow.bitfield, deny: deny.bitfield }));
  if (!copies.some((o) => o.id === everyone)) copies.push({ id: everyone, type: 0, allow: 0n, deny: 0n });
  if (!copies.some((o) => o.id === me)) copies.push({ id: me, type: 1, allow: 0n, deny: 0n });
  for (const copy of copies) {
    const allowed = PermissionsBitField.resolve(copy.id === me ? botAccess : []);
    const blocked = PermissionsBitField.resolve(copy.id === me ? [] : copy.id === everyone ? [...denied, PermissionFlagsBits.ViewChannel] : denied);
    copy.allow = (copy.allow | allowed) & ~blocked;
    copy.deny = (copy.deny | blocked) & ~allowed;
  }
  return copies;
}

export function getLogForum(guild) {
  const forum = guild.channels.cache.get(getGuildConfig(guild.id)[SETTING]);
  return forum?.type === ChannelType.GuildForum ? forum : null;
}

export async function setupLogForum(guild) {
  const channels = await guild.channels.fetch();
  const config = getGuildConfig(guild.id);
  let forum = [channels.get(config[SETTING]), channels.find((c) => c?.name === FORUM_NAME)].find((c) => c?.type === ChannelType.GuildForum);
  if (!forum) {
    const model = channels.get(config["application-ticket-log"]);
    if (!model) return;
    forum = await guild.channels.create({
      name: FORUM_NAME,
      type: ChannelType.GuildForum,
      parent: model.parentId,
      availableTags: LOG_TAGS,
      permissionOverwrites: copyOverwrites(model, BOT_ACCESS),
      reason: "Logs of closed tickets",
    });
    console.log(`Created the ticket log forum ${forum.id}.`);
  }
  if (config[SETTING] !== forum.id) setGuildValue(guild.id, SETTING, forum.id);
  const missing = LOG_TAGS.filter((tag) => !forum.availableTags.some((t) => t.name === tag.name));
  if (missing.length) await forum.setAvailableTags([...forum.availableTags, ...missing], "Ticket types");
}
