// Members set when bunny time is; Bunny then tags the CreamBunnies Bunny Time role.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from "discord.js";

const HOOD_ROLE_ID = "1544223386924753006"; // CreamBunnies
const PING_ROLE_NAME = "CreamBunnies Bunny Time";
const CHANNEL_ID = "1544214273163796561"; // creambunnies-derby
const MINUTE = 60_000;
const NEARBY = 5 * MINUTE; // closer reminders would only double the tag
const LATE = 30 * MINUTE; // not worth sending any later after an outage
const filePath = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data", "bunnyReminders.json");

const load = () => (fs.existsSync(filePath) ? JSON.parse(fs.readFileSync(filePath, "utf8")) : []);
const save = (list) => fs.writeFileSync(filePath, JSON.stringify(list));
const stamp = (ms) => `<t:${Math.floor(ms / 1000)}:t> (<t:${Math.floor(ms / 1000)}:R>)`;

export const data = new SlashCommandBuilder()
  .setName("bunnyreminder")
  .setDescription("Tag CreamBunnies when it's bunny time")
  .addSubcommand((sub) =>
    sub
      .setName("set")
      .setDescription("How long until bunny time?")
      .addIntegerOption((o) => o.setName("hours").setDescription("Hours from now").setMinValue(0).setMaxValue(48))
      .addIntegerOption((o) => o.setName("minutes").setDescription("Minutes from now").setMinValue(0).setMaxValue(59))
  )
  .addSubcommand((sub) => sub.setName("cancel").setDescription("Cancel the reminders you set"));

const privately = (interaction, content) => interaction.reply({ content, flags: MessageFlags.Ephemeral });

export async function execute(interaction) {
  const staff = interaction.memberPermissions.has(PermissionFlagsBits.ManageMessages);
  if (!staff && !interaction.member.roles.cache.has(HOOD_ROLE_ID)) {
    return privately(interaction, "Only CreamBunnies can set this reminder.");
  }
  const list = load();

  if (interaction.options.getSubcommand() === "cancel") {
    const kept = list.filter((r) => r.userId !== interaction.user.id);
    save(kept);
    const count = list.length - kept.length;
    return privately(interaction, count ? `Cancelled ${count} reminder(s).` : "You have no reminders set.");
  }

  const wait = ((interaction.options.getInteger("hours") ?? 0) * 60 + (interaction.options.getInteger("minutes") ?? 0)) * MINUTE;
  if (!wait) return privately(interaction, "Tell me how long until bunny time, in hours and/or minutes.");
  const at = Date.now() + wait;
  const close = list.find((r) => Math.abs(r.at - at) < NEARBY);
  if (close) return privately(interaction, `There's already a reminder at ${stamp(close.at)}.`);
  save([...list, { at, userId: interaction.user.id }]);
  await interaction.reply({
    content: `⏰ <@${interaction.user.id}> set a bunny time reminder for ${stamp(at)}. Want the tag? Grab the Bunny Time role.`,
    allowedMentions: { parse: [] },
  });
}

async function sendDue(client) {
  const now = Date.now();
  const list = load();
  const due = list.filter((r) => r.at <= now);
  if (!due.length) return;
  save(list.filter((r) => r.at > now)); // first, so a tag is never repeated
  if (!due.some((r) => now - r.at < LATE)) return;
  const channel = await client.channels.fetch(CHANNEL_ID);
  const role = (await channel.guild.roles.fetch()).find((r) => r.name === PING_ROLE_NAME);
  if (!role) throw new Error(`Role "${PING_ROLE_NAME}" not found.`);
  await channel.send({ content: `<@&${role.id}> 🐇 **It's bunny time!** Hop to it!`, allowedMentions: { parse: [], roles: [role.id] } });
  console.log("Sent a bunny time reminder.");
}

export function startBunnyReminders(client) {
  setInterval(() => sendDue(client).catch((error) => console.error("Bunny time reminder failed:", error.message)), 20_000);
}
