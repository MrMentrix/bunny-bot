import { ChannelType, PermissionFlagsBits } from "discord.js";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Locked voice channels at the top of the server that show role / member counts.
const dataDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data");
const filePath = path.join(dataDir, "roleCounters.json");

// Discord allows only two channel renames per 10 minutes.
const UPDATE_INTERVAL_MS = 10 * 60 * 1000;

export const COUNTERS = [
  { key: "sugar", label: "SUGARBUNNIES", roleId: "1544221467271761970" },
  { key: "honey", label: "HONEYBUNNIES", roleId: "1544222283818737804" },
  { key: "fudge", label: "FUDGEBUNNIES", roleId: "1544222918345629758" },
  { key: "butter", label: "BUTTERBUNNIES", roleId: "1544223178467835944" },
  { key: "cream", label: "CREAMBUNNIES", roleId: "1544223386924753006" },
  { key: "online", label: "ONLINE" },
  { key: "members", label: "MEMBERS" },
];

// A-Z -> bold italic Unicode letters, the style used by the category names.
const boldItalic = (text) => text.replace(/[A-Z]/g, (c) => String.fromCodePoint(0x1d468 + c.charCodeAt(0) - 65));

export const counterName = (label, count) => `・ ${boldItalic(label)} ・: ${count}`;

function readStore() {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return {};
    throw error; // never create duplicate channels because of an unreadable file
  }
}

function writeStore(store) {
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(store, null, 2));
}

async function updateGuild(guild) {
  if (!COUNTERS.some((c) => c.roleId && guild.roles.cache.has(c.roleId))) return;

  await guild.members.fetch();
  const { approximatePresenceCount } = await guild.client.guilds.fetch({ guild: guild.id, withCounts: true, force: true });
  const channels = await guild.channels.fetch();
  const store = readStore();
  const ids = (store[guild.id] ??= {});

  for (const [position, counter] of COUNTERS.entries()) {
    let count;
    if (counter.roleId) count = guild.roles.cache.get(counter.roleId)?.members.size;
    else count = counter.key === "online" ? approximatePresenceCount : guild.memberCount;
    if (count === undefined || count === null) continue;

    const name = counterName(counter.label, count);
    const channel = channels.get(ids[counter.key]);

    if (!channel) {
      const created = await guild.channels.create({
        name,
        type: ChannelType.GuildVoice,
        position,
        // Same visibility as the previous counters.
        permissionOverwrites: [
          { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect] },
        ],
        reason: "Bunny role counter",
      });
      ids[counter.key] = created.id;
      writeStore(store);
    } else if (channel.name !== name) {
      // Not awaited: a rate-limited rename must not hold up the other counters.
      channel.setName(name, "Bunny role counter").catch((error) => {
        console.error(`Failed to rename counter ${counter.key}:`, error.message);
      });
    }
  }
}

export function startRoleCounters(client) {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    for (const guild of client.guilds.cache.values()) {
      try {
        await updateGuild(guild);
      } catch (error) {
        console.error(`Failed to update role counters in ${guild.id}:`, error.message);
      }
    }
    running = false;
  };
  tick();
  setInterval(tick, UPDATE_INTERVAL_MS);
}
