// Time zone self-roles: a drop-down built from the server's existing "UTC…" roles, one per person.
import {
  ActionRowBuilder,
  EmbedBuilder,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  StringSelectMenuBuilder,
} from "discord.js";
import { PANEL_COLOR } from "../config/theme.js";

const NONE = "none";
const PER_MENU = 24; // Discord allows 25 options, one is "remove"

// Standard-time examples per UTC offset in hours.
const CITIES = {
  "-12": "Baker Island", "-11": "Pago Pago", "-10": "Honolulu", "-9": "Anchorage", "-8": "Los Angeles", "-7": "Denver",
  "-6": "Chicago", "-5": "New York", "-4": "Halifax", "-3.5": "St. John's", "-3": "Buenos Aires", "-2": "South Georgia",
  "-1": "Azores", 0: "London", 1: "Berlin, Paris", 2: "Athens, Cairo", 3: "Istanbul, Riyadh", 3.5: "Tehran", 4: "Dubai",
  4.5: "Kabul", 5: "Karachi", 5.5: "India", 5.75: "Kathmandu", 6: "Dhaka", 6.5: "Yangon", 7: "Bangkok, Jakarta",
  8: "Singapore, Perth", 9: "Tokyo, Seoul", 9.5: "Adelaide", 10: "Sydney, Brisbane", 11: "Solomon Islands",
  12: "Auckland", 13: "Samoa", 14: "Kiritimati",
};

// Roles that grant moderation rights are never handed out here.
const RISKY = [
  "Administrator", "ManageGuild", "ManageRoles", "ManageChannels", "ManageMessages", "ManageWebhooks",
  "KickMembers", "BanMembers", "ModerateMembers", "MentionEveryone",
];

// "UTC+5:30" -> 5.5, "UTC" -> 0, anything without UTC/GMT -> null
export function parseOffset(name) {
  const match = /(?:UTC|GMT)\s*(?:([+\-−–±])\s*(\d{1,2})(?:[:.](\d{1,2}))?)?/i.exec(name);
  if (!match) return null;
  const [, sign, hours = "0", fraction = ""] = match;
  // "5:30" and "5.5" both mean five and a half hours
  const part = fraction.length === 2 ? Number(fraction) / 60 : Number(`0.${fraction || 0}`);
  const value = Number(hours) + part;
  return sign && sign !== "+" && sign !== "±" ? -value : value;
}

async function zoneRoles(guild) {
  const roles = await guild.roles.fetch();
  return [...roles.values()]
    .map((role) => ({ role, offset: parseOffset(role.name) }))
    .filter(({ role, offset }) => offset !== null && !role.managed && !role.permissions.any(RISKY, false))
    .sort((a, b) => a.offset - b.offset);
}

// All time zone roles are white.
export async function whitenZoneRoles(guild) {
  for (const { role } of await zoneRoles(guild)) {
    if (role.colors.primaryColor === 0xffffff) continue;
    if (!role.editable) {
      console.error(`Can't recolour ${role.name}: it is above the Bunny role.`);
      continue;
    }
    await role.setColors({ primaryColor: 0xffffff }, "Time zone roles are white");
    console.log(`Recoloured ${role.name} to white.`);
  }
}

export function buildMenus(zones) {
  const rows = [];
  for (let i = 0; i < zones.length && rows.length < 5; i += PER_MENU) {
    const chunk = zones.slice(i, i + PER_MENU);
    const options = chunk.map(({ role, offset }) => ({
      label: role.name.slice(0, 100),
      value: role.id,
      ...(CITIES[offset] && { description: CITIES[offset] }),
    }));
    options.push({ label: "Remove my time zone", value: NONE });
    const placeholder =
      zones.length > PER_MENU ? `${chunk[0].role.name} to ${chunk.at(-1).role.name}` : "Choose your time zone";
    rows.push(
      new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder().setCustomId(`timezone:${rows.length}`).setPlaceholder(placeholder.slice(0, 150)).addOptions(options)
      )
    );
  }
  return rows;
}

export const data = new SlashCommandBuilder()
  .setName("timezone")
  .setDescription("Time zone roles")
  .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
  .addSubcommand((sub) => sub.setName("panel").setDescription("Post the time zone menu in this channel"));

export async function execute(interaction) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  try {
    const zones = await zoneRoles(interaction.guild);
    if (!zones.length) {
      await interaction.editReply("I found no roles with UTC in their name.");
      return;
    }
    const embed = new EmbedBuilder()
      .setTitle("Where In The World? 🌍")
      .setDescription(
        "Pick your time zone so your neighbours know when you're awake and baking 🩷\n\n-# Cities show standard time. If your clocks change for daylight saving, just pick again."
      )
      .setColor(PANEL_COLOR);
    await interaction.channel.send({ embeds: [embed], components: buildMenus(zones) });
    const locked = zones.filter(({ role }) => !role.editable).map(({ role }) => role.name);
    await interaction.editReply(
      locked.length
        ? `Posted, but I can't hand out: ${locked.join(", ")}. Move the Bunny role above them.`.slice(0, 2000)
        : `Posted with ${zones.length} time zones.`
    );
  } catch (error) {
    console.error("Failed to post the time zone panel:", error.message);
    await interaction.editReply("I couldn't post that here. Please check my permissions.");
  }
}

export async function handleSelect(interaction) {
  const choice = interaction.values[0];
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  try {
    const zones = await zoneRoles(interaction.guild);
    const chosen = zones.find(({ role }) => role.id === choice)?.role;
    if (choice !== NONE && !chosen) {
      await interaction.editReply("That time zone role no longer exists.");
      return;
    }
    if (chosen) await interaction.member.roles.add(chosen);
    const old = zones.map(({ role }) => role).filter((role) => role.id !== choice && interaction.member.roles.cache.has(role.id));
    for (const role of old) await interaction.member.roles.remove(role);
    await interaction.editReply(chosen ? `Your time zone is now **${chosen.name}**.` : "Your time zone has been removed.");
  } catch (error) {
    console.error("Failed to set a time zone role:", error.message);
    await interaction.editReply("I couldn't change your role. Please open a support ticket.");
  }
}
