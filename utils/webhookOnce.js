// One-off webhook posts. Put the picture in data/ and the post in data/webhook-once.json:
// ("at": time in ms, the post is sent then.)
// [{ "id", "channel": "regex on the channel name", "role": "regex on the role to tag", "webhook": "regex on the style webhook",
//    "text", "file": "name in data/" }] ("role", "member" (regex) + "replace" (regex of an own earlier post to delete first; with "deleteOnly": true nothing is posted afterwards), "memberSearch" (start of the name, for the lookup), tagged where {member} stands in the text and "file" are optional). Each id is sent once (tracked in data/webhook-once.done.json).
import fs from "node:fs";
import { ChannelType, PermissionFlagsBits } from "discord.js";
import path from "node:path";
import { cropFreebie } from "./freebieCrop.js";
import { fileURLToPath } from "node:url";
import { saveGiveaway } from "./giveawayStore.js";
import { openPendingClaims } from "./giveawayScheduler.js";

const dataDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data");
const specPath = path.join(dataDir, "webhook-once.json");
const donePath = path.join(dataDir, "webhook-once.done.json");
const STAFF_CATEGORY_ID = "1548676088341856396";

const scheduled = new Set();

export async function sendWebhookOnce(guild) {
  if (!fs.existsSync(specPath)) return;
  const specs = JSON.parse(fs.readFileSync(specPath, "utf8"));
  const done = fs.existsSync(donePath) ? JSON.parse(fs.readFileSync(donePath, "utf8")) : [];
  for (const spec of specs.filter((s) => !done.includes(s.id))) {
    // "at": time in ms; the post waits until then (the timer is set again after every start).
    if (spec.at && Date.now() < spec.at) {
      if (!scheduled.has(spec.id)) {
        scheduled.add(spec.id);
        setTimeout(() => sendWebhookOnce(guild).catch((error) => console.error("Scheduled webhook post failed:", error.message)), spec.at - Date.now());
        console.log(`Webhook post ${spec.id} is scheduled for ${new Date(spec.at).toISOString()}.`);
      }
      continue;
    }
    const file = spec.file ? path.join(dataDir, spec.file) : null;
    // "thread": id of a thread; the bot posts "text" and "file" there itself, no pings. With "crop": true the picture is cut to the freebie card first.
    if (spec.thread) {
      const thread = await guild.channels.fetch(spec.thread);
      let attachment = fs.readFileSync(file);
      if (spec.crop) attachment = (await cropFreebie(attachment)) ?? attachment;
      await thread.send({ content: spec.text, files: [{ attachment, name: "freebie.png" }], allowedMentions: { parse: [] } });
      done.push(spec.id);
      fs.writeFileSync(donePath, JSON.stringify(done));
      console.log(`Posted ${spec.id} in thread ${thread.name}.`);
      continue;
    }
    // "createChannel": {name, viewers: [user ids]}: makes a private text channel (only these members and the bot see it) if no channel with that name exists.
    if (spec.createChannel && !(await guild.channels.fetch()).some((c) => c?.name === spec.createChannel.name)) {
      await guild.channels.create({
        name: spec.createChannel.name,
        type: ChannelType.GuildText,
        permissionOverwrites: [
          { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
          { id: guild.client.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ManageWebhooks] },
          ...spec.createChannel.viewers.map((id) => ({ id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory] })),
        ],
        reason: "Private preview of posts",
      });
      console.log(`Created private channel ${spec.createChannel.name}.`);
    }
    const channels = (await guild.channels.fetch()).filter(
      (c) => c?.isTextBased() && c.parentId !== STAFF_CATEGORY_ID && new RegExp(spec.channel, "i").test(c.name)
    );
    // "member": regex on the display name or username of one member who is tagged in the text as {member}.
    const found = spec.member
      ? (await guild.members.search({ query: spec.memberSearch ?? spec.member, limit: 25 })).filter((m) => new RegExp(spec.member, "i").test(`${m.displayName} ${m.user.username}`))
      : null;
    if (spec.member && found.size !== 1) {
      console.error(`Webhook post ${spec.id} skipped: ${found.size} members match "${spec.member}": ${found.map((m) => m.displayName).join(", ")}.`);
      continue;
    }
    const person = found?.first();
    const role = spec.role ? (await guild.roles.fetch()).find((r) => new RegExp(spec.role, "i").test(r.name)) : null;
    if (channels.size !== 1 || (spec.role && !role) || (file && !fs.existsSync(file))) {
      console.error(`Webhook post ${spec.id} skipped: channels [${channels.map((c) => c.name).join(", ")}], role ${role?.name ?? "not found"}.`);
      continue;
    }
    const channel = channels.first();
    // "newHook": {name, avatar (file in data/)}: creates a webhook with that name and picture in the channel if none exists there yet.
    if (spec.newHook && !(await guild.fetchWebhooks()).some((hook) => hook.channelId === channel.id && hook.name === spec.newHook.name)) {
      await channel.createWebhook({ name: spec.newHook.name, avatar: path.join(dataDir, spec.newHook.avatar), reason: "Rules posts" });
      console.log(`Created webhook ${spec.newHook.name} in ${channel.name}.`);
    }
    // "newHook.update": true: an existing webhook of that name in the channel gets the picture (and is used from then on).
    if (spec.newHook?.update) {
      const existing = (await guild.fetchWebhooks()).find((hook) => hook.channelId === channel.id && hook.name === spec.newHook.name);
      if (existing) await existing.edit({ avatar: path.join(dataDir, spec.newHook.avatar), reason: "New picture" });
    }
    // "deleteFromWebhook": name of a webhook; its recent posts (last 50 messages) in the channel are deleted first.
    if (spec.deleteFromWebhook) {
      const hooksHere = (await guild.fetchWebhooks()).filter((hook) => hook.channelId === channel.id && hook.name === spec.deleteFromWebhook);
      const recent = await channel.messages.fetch({ limit: 50 });
      for (const old of recent.filter((m) => m.webhookId && hooksHere.has(m.webhookId)).values()) await old.delete();
    }
    const hooks = await guild.fetchWebhooks();
    const style =
      hooks.find((hook) => hook.channelId === channel.id && new RegExp(spec.webhook, "i").test(hook.name)) ??
      hooks.find((hook) => new RegExp(spec.webhook, "i").test(hook.name));
    const own =
      hooks.find((hook) => hook.channelId === channel.id && hook.owner?.id === guild.client.user.id) ??
      (await channel.createWebhook({ name: "Bunny Notices" }));
    // "replace": regex; deletes this webhook's own recent post that matches it, so the new post takes its place.
    if (spec.replace) {
      const recent = await channel.messages.fetch({ limit: 30 });
      for (const old of recent.filter((m) => m.webhookId === own.id && new RegExp(spec.replace, "i").test(m.content)).values()) {
        await old.delete();
      }
    }
    // "deleteIds": ids of messages in the channel that are deleted first (the old post that the new ones replace).
    for (const id of spec.deleteIds ?? []) await channel.messages.delete(id).catch((error) => console.error(`Could not delete ${id}:`, error.message));
    if (spec.deleteOnly) {
      done.push(spec.id);
      fs.writeFileSync(donePath, JSON.stringify(done));
      console.log(`Deleted the matching post(s) of ${spec.id} in ${channel.name}.`);
      continue;
    }
    // "embeds": [{title, description}] with "color" (number): every embed is its own message, in this order.
    if (spec.embeds) {
      for (const embed of spec.embeds) {
        await own.send({ embeds: [{ ...embed, color: spec.color }], username: style?.name ?? "Bunny", avatarURL: style?.avatarURL({ size: 256 }) ?? undefined, allowedMentions: { parse: [] } });
      }
      done.push(spec.id);
      fs.writeFileSync(donePath, JSON.stringify(done));
      console.log(`Posted ${spec.embeds.length} embeds of ${spec.id} in ${channel.name} as ${style?.name ?? "Bunny"}.`);
      continue;
    }
    const sent = await own.send({
      content: (role ? `<@&${role.id}> ` : "") + spec.text.replace("{member}", person ? `<@${person.id}>` : ""),
      files: file ? [file] : [],
      username: style?.name ?? "Bunny",
      avatarURL: style?.avatarURL({ size: 256 }) ?? undefined,
      allowedMentions: { parse: [], roles: role ? [role.id] : [], users: [...(person && !spec.quiet ? [person.id] : []), ...(spec.users ?? [])] },
    });
    // "quiet": true: the {member} mention is shown but doesn't ping.
    // "claim": {winnerId, hostId, prize}: the post counts as the announcement of an ended giveaway and opens a claim thread.
    if (spec.claim) {
      saveGiveaway(sent.id, {
        guildId: guild.id, channelId: channel.id, hostId: spec.claim.hostId, prize: spec.claim.prize, anonymous: true,
        status: "ended", announced: true, endsAt: Date.now(), winnerCount: 1, winners: [spec.claim.winnerId], entries: [], roleIds: [],
        pendingClaims: [{ winnerId: spec.claim.winnerId, announcementId: sent.id }],
      });
      await openPendingClaims(guild.client, sent.id).catch((error) => console.error("Claim thread failed:", error.message));
    }
    done.push(spec.id);
    fs.writeFileSync(donePath, JSON.stringify(done));
    console.log(`Posted ${spec.id} in ${channel.name} as ${style?.name ?? "Bunny"}.`);
  }
}
