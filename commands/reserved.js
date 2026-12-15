// /reserved: an item is on the derby board in-game, so the thread next to the reservation board pings everyone who reserved it.
import { MessageFlags, SlashCommandBuilder } from "discord.js";
import { allBoards } from "../utils/derbyBoardStore.js";
import { loadDerbyItems } from "../utils/derbyItems.js";
import { ensureThread, reserversOf } from "../utils/derbyThread.js";
import { getNeighborhood } from "../utils/neighborhoodStore.js";
import { TRACKED_MODES } from "../utils/stackProgress.js";

// Still in testing: only the founder and Kuzco Topia may use it for now (empty the list to open it to everyone).
const TESTERS = ["1229714525859872778", "776673405596467250"];
const COOLDOWN_MS = 5 * 60 * 1000;
const lastAlert = new Map();

export const data = new SlashCommandBuilder()
  .setName("reserved")
  .setDescription("An item is on the derby board in-game: ping everyone who reserved it")
  .setDMPermission(false)
  .addStringOption((o) => o.setName("item").setDescription("The item").setRequired(true).setAutocomplete(true));

// The tracked board this is about: the one whose channel (or thread) you are in, otherwise the first one.
function boardFor(interaction) {
  const boards = allBoards()
    .filter((b) => b.guildId === interaction.guildId)
    .map((b) => getNeighborhood(b.guildId, b.neighborhoodId))
    .filter((n) => n && TRACKED_MODES.includes(n.mode));
  const here = [interaction.channelId, interaction.channel?.parentId];
  return boards.find((n) => here.includes(n.derbyChannelId)) ?? boards[0] ?? null;
}

export async function autocomplete(interaction) {
  const neighborhood = boardFor(interaction);
  const typed = interaction.options.getFocused().toLowerCase();
  const items = neighborhood ? loadDerbyItems(neighborhood.mode) : [];
  await interaction.respond(items.filter((i) => i.item.toLowerCase().includes(typed)).slice(0, 25).map((i) => ({ name: i.item, value: i.item })));
}

export async function execute(interaction) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  if (TESTERS.length && !TESTERS.includes(interaction.user.id)) return interaction.editReply("This command is still being tested and isn't open yet.");
  const neighborhood = boardFor(interaction);
  if (!neighborhood) return interaction.editReply("There is no reservation board with alerts yet.");
  const item = loadDerbyItems(neighborhood.mode).find((i) => i.item.toLowerCase() === interaction.options.getString("item").toLowerCase());
  if (!item) return interaction.editReply("I don't know that item on this board. Pick one from the list.");

  const key = `${neighborhood.id}|${item.item}`;
  const wait = (lastAlert.get(key) ?? 0) + COOLDOWN_MS - Date.now();
  if (wait > 0) return interaction.editReply(`Someone just sent this alert. Please wait ${Math.ceil(wait / 60000)} more minute(s).`);

  const userIds = await reserversOf(interaction.guild, neighborhood, item);
  if (!userIds.length) return interaction.editReply(`Nobody has reserved ${item.item} yet.`);
  lastAlert.set(key, Date.now());
  const thread = await ensureThread(interaction.guild, neighborhood);
  await thread.send({
    content: `**${item.item}** is on the derby board in-game! ${userIds.map((id) => `<@${id}>`).join(" ")} you reserved it. Reported by <@${interaction.user.id}>.`,
    allowedMentions: { parse: [], users: userIds },
  });
  await interaction.editReply(`Alert sent in <#${thread.id}>: ${userIds.length} member${userIds.length === 1 ? "" : "s"} pinged.`);
}
