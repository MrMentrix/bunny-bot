// Registration channels are read-only for members; questions go into a "Questions" thread under the post.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PermissionFlagsBits as P } from "discord.js";
import { HOODS } from "../config/derby.js";
import { findChannel } from "./derbyRegistration.js";

const markerPath = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data", "registrationLock.json");

// Members: read + buttons + write in threads only. Staff roles (Manage Messages) and the bot keep full posting rights.
export async function lockRegistrationChannel(guild, channel) {
  await channel.permissionOverwrites.edit(guild.roles.everyone, {
    SendMessages: false,
    CreatePublicThreads: false,
    CreatePrivateThreads: false,
    SendMessagesInThreads: true,
  });
  const keep = { SendMessages: true, CreatePublicThreads: true, SendMessagesInThreads: true };
  await channel.permissionOverwrites.edit(guild.members.me, keep);
  for (const role of guild.roles.cache.values()) {
    if (role.id !== guild.roles.everyone.id && !role.managed && role.permissions.has(P.ManageMessages)) {
      await channel.permissionOverwrites.edit(role, keep);
    }
  }
}

// Once per hood at startup (marker file), so later manual permission changes by staff stay.
export async function lockRegistrationsOnce(guild) {
  const done = fs.existsSync(markerPath) ? JSON.parse(fs.readFileSync(markerPath, "utf8")) : [];
  for (const hood of HOODS.filter((h) => !done.includes(h.key))) {
    const channel = findChannel(guild, hood.registrationChannel);
    if (!channel) continue;
    await lockRegistrationChannel(guild, channel);
    done.push(hood.key);
    fs.writeFileSync(markerPath, JSON.stringify(done));
    console.log(`Locked the ${hood.name} registration channel (questions go in a thread).`);
  }
}

// A "Questions" thread under the registration post.
export async function openQuestionsThread(channel, messageId) {
  const message = await channel.messages.fetch(messageId);
  await message.startThread({ name: "Questions", reason: "Questions about the derby registration" });
}
