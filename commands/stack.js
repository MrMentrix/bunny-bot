// /stack: a player's own list of reserved items on the Power Derby boards, with a progress counter per item.
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, MessageFlags, SlashCommandBuilder, StringSelectMenuBuilder } from "discord.js";
import { PANEL_COLOR } from "../config/theme.js";
import { allBoards } from "../utils/derbyBoardStore.js";
import { refreshDerbyImage } from "../utils/derbyBoard.js";
import { loadDerbyChunks, loadDerbyItems } from "../utils/derbyItems.js";
import { getItemForEmojiId } from "../utils/derbyEmojis.js";
import { itemKey } from "../utils/derbyNames.js";
import { getNeighborhood } from "../utils/neighborhoodStore.js";
import { getProgress, setProgress, TRACKED_MODES } from "../utils/stackProgress.js";

export const data = new SlashCommandBuilder()
  .setName("stack")
  .setDescription("Keep track of how many of your reserved items you have stacked")
  .setDMPermission(false);

const bar = (done, max) => {
  const filled = Math.round((Math.min(done, max) / max) * 10);
  return `${"▰".repeat(filled)}${"▱".repeat(10 - filled)}`;
};
const line = (entry) => `**${entry.item.item}** ${entry.done}/${entry.item.maxQuantity}  ${bar(entry.done, entry.item.maxQuantity)}${entry.done >= entry.item.maxQuantity ? " ✅" : ""}`;

// Every item the user has reserved on the tracked boards of this server.
async function reservationsOf(guild, userId) {
  const entries = [];
  for (const board of allBoards().filter((b) => b.guildId === guild.id)) {
    const neighborhood = getNeighborhood(guild.id, board.neighborhoodId);
    if (!neighborhood || !TRACKED_MODES.includes(neighborhood.mode)) continue;
    const channel = await guild.channels.fetch(neighborhood.derbyChannelId).catch(() => null);
    if (!channel) continue;
    const items = loadDerbyItems(neighborhood.mode);
    for (const image of board.images) {
      const message = await channel.messages.fetch({ message: image.messageId, force: true }).catch(() => null);
      if (!message) continue;
      for (const reaction of message.reactions.cache.values()) {
        const name = reaction.emoji.id && getItemForEmojiId(reaction.emoji.id);
        const index = name ? items.findIndex((item) => itemKey(item.item) === name) : -1;
        if (index < 0 || reaction.count <= 1) continue;
        if (!(await reaction.users.fetch()).has(userId)) continue;
        entries.push({ neighborhood, index, item: items[index], done: getProgress(guild.id, neighborhood.id, name, userId) });
      }
    }
  }
  return entries;
}

function listView(entries) {
  if (!entries.length) {
    return { embeds: [new EmbedBuilder().setColor(PANEL_COLOR).setTitle("Your stacking list").setDescription("You haven't reserved anything on a Power Derby board yet. React with an item's picture on the board, then come back here.")], components: [] };
  }
  const shown = entries.slice(0, 25);
  const select = new StringSelectMenuBuilder()
    .setCustomId("stack:pick")
    .setPlaceholder("Pick an item to update")
    .addOptions(shown.map((e) => ({ label: `${e.item.item} (${e.done}/${e.item.maxQuantity})`.slice(0, 100), value: `${e.neighborhood.id}:${e.index}` })));
  return {
    embeds: [new EmbedBuilder().setColor(PANEL_COLOR).setTitle("Your stacking list").setDescription(shown.map(line).join("\n"))],
    components: [new ActionRowBuilder().addComponents(select)],
  };
}

function detailView(neighborhood, index, done) {
  const item = loadDerbyItems(neighborhood.mode)[index];
  const id = `${neighborhood.id}:${index}`;
  const button = (label, action, style = ButtonStyle.Secondary) => new ButtonBuilder().setCustomId(`stack:${action}:${id}`).setLabel(label).setStyle(style);
  return {
    embeds: [new EmbedBuilder().setColor(PANEL_COLOR).setTitle(item.item).setDescription(`${line({ item, done })}\nStacked so far: **${done}** of **${item.maxQuantity}**.`)],
    components: [
      new ActionRowBuilder().addComponents(button("-1", "-1"), button("+1", "+1", ButtonStyle.Primary), button("+5", "+5", ButtonStyle.Primary), button("+10", "+10", ButtonStyle.Primary), button("All done", "done", ButtonStyle.Success)),
      new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId("stack:back").setLabel("Back to my list").setStyle(ButtonStyle.Secondary)),
    ],
  };
}

export async function execute(interaction) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  await interaction.editReply(listView(await reservationsOf(interaction.guild, interaction.user.id)));
}

export async function handleSelect(interaction) {
  const [neighborhoodId, index] = interaction.values[0].split(":");
  const neighborhood = getNeighborhood(interaction.guildId, neighborhoodId);
  if (!neighborhood) return interaction.update({ content: "That board no longer exists.", embeds: [], components: [] });
  const item = loadDerbyItems(neighborhood.mode)[Number(index)];
  await interaction.update(detailView(neighborhood, Number(index), getProgress(interaction.guildId, neighborhoodId, itemKey(item.item), interaction.user.id)));
}

// Draws the board picture with the new numbers.
async function refreshBoard(guild, neighborhood, index) {
  const item = loadDerbyItems(neighborhood.mode)[index];
  const chunkIndex = loadDerbyChunks(neighborhood.mode).findIndex((chunk) => chunk.includes(item));
  const board = allBoards().find((b) => b.guildId === guild.id && b.neighborhoodId === neighborhood.id);
  const image = board?.images.find((i) => i.chunkIndex === chunkIndex);
  const channel = await guild.channels.fetch(neighborhood.derbyChannelId).catch(() => null);
  const message = image && channel && (await channel.messages.fetch(image.messageId).catch(() => null));
  if (message) await refreshDerbyImage(message);
}

export async function handleButton(interaction) {
  const [, action, neighborhoodId, indexText] = interaction.customId.split(":");
  if (action === "back") {
    await interaction.deferUpdate();
    return interaction.editReply(listView(await reservationsOf(interaction.guild, interaction.user.id)));
  }
  const neighborhood = getNeighborhood(interaction.guildId, neighborhoodId);
  if (!neighborhood) return interaction.update({ content: "That board no longer exists.", embeds: [], components: [] });
  const index = Number(indexText);
  const item = loadDerbyItems(neighborhood.mode)[index];
  const key = itemKey(item.item);
  const current = getProgress(interaction.guildId, neighborhoodId, key, interaction.user.id);
  const next = action === "done" ? item.maxQuantity : Math.max(0, Math.min(item.maxQuantity, current + Number(action)));
  setProgress(interaction.guildId, neighborhoodId, key, interaction.user.id, next);
  await interaction.update(detailView(neighborhood, index, next));
  await refreshBoard(interaction.guild, neighborhood, index).catch((error) => console.error("Could not refresh the board:", error.message));
}
