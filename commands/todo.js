// Staff to-do list in the staff category: one post, changed with /todo add and /todo done.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ChannelType, EmbedBuilder, MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import { PANEL_COLOR } from "../config/theme.js";

const STAFF_CATEGORY_ID = "1548676088341856396";
const CHANNEL_NAME = "👮🏼‍♀️∣│to-do-list";
const filePath = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data", "todo.json");
const OWNERS = { bunny: "🤖 For Bunny to build", staff: "✍️ For us to do" };

const START = [
  { owner: "bunny", text: "Separate boat, truck and town help requests" },
  { owner: "bunny", text: "Copy farm tag button on supply requests" },
  { owner: "bunny", text: "Rewrite the server rules and derby rules into separate embeds" },
];

// Only a missing file counts as new, so a broken file is never overwritten.
const read = () => (fs.existsSync(filePath) ? JSON.parse(fs.readFileSync(filePath, "utf8")) : { items: START });
const write = (data) => {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(`${filePath}.tmp`, JSON.stringify(data, null, 2));
  fs.renameSync(`${filePath}.tmp`, filePath);
};

// Numbers run through both groups in the order shown.
export const ordered = (items) => Object.keys(OWNERS).flatMap((owner) => items.filter((item) => item.owner === owner));

export function buildList(items) {
  const list = ordered(items);
  const lines = [];
  list.forEach((item, index) => {
    if (item.owner !== list[index - 1]?.owner) lines.push("", `**${OWNERS[item.owner]}**`);
    lines.push(`${index + 1}. ${item.text}`);
  });
  const embed = new EmbedBuilder()
    .setTitle("📝 Bunny To-Do List")
    .setDescription((lines.join("\n").trim() || "All done! 🎉").slice(0, 4096))
    .setFooter({ text: "/todo add · /todo done" })
    .setColor(PANEL_COLOR);
  return { embeds: [embed], allowedMentions: { parse: [] } };
}

let queue = Promise.resolve();
export function refreshTodo(guild) {
  const result = queue.catch(() => {}).then(async () => {
    const category = guild.channels.cache.get(STAFF_CATEGORY_ID);
    if (!category) return null;
    const data = read();
    let channel =
      guild.channels.cache.get(data.channelId) ??
      guild.channels.cache.find((c) => c.parentId === category.id && c.name.endsWith("to-do-list"));
    if (!channel) {
      channel = await guild.channels.create({ name: CHANNEL_NAME, type: ChannelType.GuildText, parent: category, reason: "Staff to-do list" });
      if (channel.permissionsFor(guild.roles.everyone).has(PermissionFlagsBits.ViewChannel)) {
        await channel.permissionOverwrites.edit(guild.roles.everyone, { ViewChannel: false });
      }
      console.log(`Created the to-do channel ${channel.id}.`);
    }
    const payload = buildList(data.items);
    const old = data.messageId ? await channel.messages.fetch(data.messageId).catch(() => null) : null;
    const message = old ? await old.edit(payload) : await channel.send(payload);
    write({ ...read(), channelId: channel.id, messageId: message.id });
    return channel;
  });
  queue = result;
  return result;
}

export const data = new SlashCommandBuilder()
  .setName("todo")
  .setDescription("Staff to-do list")
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
  .addSubcommand((sub) =>
    sub
      .setName("add")
      .setDescription("Add an item")
      .addStringOption((o) => o.setName("text").setDescription("What needs doing?").setRequired(true).setMaxLength(200))
      .addStringOption((o) =>
        o.setName("for").setDescription("Who does it?").addChoices({ name: "Bunny", value: "bunny" }, { name: "Us", value: "staff" })
      )
  )
  .addSubcommand((sub) =>
    sub
      .setName("done")
      .setDescription("Remove a finished item")
      .addIntegerOption((o) => o.setName("number").setDescription("Its number in the list").setRequired(true).setMinValue(1))
  );

export async function execute(interaction) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const state = read();
  let answer;
  if (interaction.options.getSubcommand() === "add") {
    const text = interaction.options.getString("text").replace(/\s+/g, " ").trim();
    state.items.push({ owner: interaction.options.getString("for") ?? "staff", text });
    answer = "Added 📝";
  } else {
    const item = ordered(state.items)[interaction.options.getInteger("number") - 1];
    if (!item) return interaction.editReply("There's no item with that number.");
    state.items.splice(state.items.indexOf(item), 1);
    answer = `Done: ${item.text} ✅`;
  }
  write(state);
  await refreshTodo(interaction.guild);
  await interaction.editReply({ content: answer, allowedMentions: { parse: [] } });
}
