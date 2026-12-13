// /reservation (staff): clean up the reactions on the derby reservation boards.
import { MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import { allBoards } from "../utils/derbyBoardStore.js";
import { refreshDerbyImage } from "../utils/derbyBoard.js";
import { getNeighborhood, listNeighborhoods } from "../utils/neighborhoodStore.js";

export const data = new SlashCommandBuilder()
  .setName("reservation")
  .setDescription("Derby reservation boards (staff)")
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
  .setDMPermission(false)
  .addSubcommand((sub) =>
    sub
      .setName("clean")
      .setDescription("Remove the reservations of players who left the server or can't see the board any more")
      .addStringOption((o) => o.setName("neighborhood").setDescription("Only this neighborhood (default: all)").setAutocomplete(true))
  )
  .addSubcommand((sub) =>
    sub
      .setName("reset")
      .setDescription("Remove ALL reservations, for a fresh start after a derby")
      .addStringOption((o) => o.setName("neighborhood").setDescription("Only this neighborhood (default: all)").setAutocomplete(true))
  );

export async function autocomplete(interaction) {
  const typed = interaction.options.getFocused().toLowerCase();
  const choices = listNeighborhoods(interaction.guildId)
    .filter((n) => n.name.toLowerCase().includes(typed))
    .slice(0, 25)
    .map((n) => ({ name: n.name, value: n.id }));
  await interaction.respond(choices);
}

// Every user who reacted with this reaction.
async function reactors(reaction) {
  const ids = [];
  let after;
  for (;;) {
    const batch = await reaction.users.fetch({ limit: 100, after });
    ids.push(...[...batch.values()].filter((u) => !u.bot).map((u) => u.id));
    if (batch.size < 100) return ids;
    after = batch.last().id;
  }
}

async function cleanBoard(guild, board, mode) {
  const neighborhood = getNeighborhood(guild.id, board.neighborhoodId);
  const channel = neighborhood && (await guild.channels.fetch(neighborhood.derbyChannelId).catch(() => null));
  if (!channel) return { name: board.neighborhoodId, removed: null };
  let removed = 0;
  const members = new Map(); // answers are the same for every emoji
  for (const image of board.images) {
    const message = await channel.messages.fetch(image.messageId).catch(() => null);
    if (!message) continue;
    for (const reaction of message.reactions.cache.values()) {
      for (const userId of await reactors(reaction)) {
        if (!members.has(userId)) members.set(userId, await guild.members.fetch(userId).catch(() => null));
        const member = members.get(userId);
        const gone = !member || !channel.permissionsFor(member)?.has(PermissionFlagsBits.ViewChannel);
        if (mode === "reset" || gone) {
          await reaction.users.remove(userId);
          removed++;
        }
      }
    }
    await refreshDerbyImage(message).catch(() => null);
  }
  return { name: neighborhood.name, removed };
}

export async function execute(interaction) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const mode = interaction.options.getSubcommand();
  const only = interaction.options.getString("neighborhood");
  const boards = allBoards().filter((b) => b.guildId === interaction.guildId && (!only || b.neighborhoodId === only));
  if (!boards.length) return interaction.editReply("There is no reservation board yet.");

  const lines = [];
  for (const board of boards) {
    try {
      const { name, removed } = await cleanBoard(interaction.guild, board, mode);
      lines.push(removed === null ? `${name}: I can't find the board channel.` : `**${name}**: removed ${removed} reservation${removed === 1 ? "" : "s"}.`);
    } catch (error) {
      console.error("Reservation cleanup failed:", error.message);
      lines.push(`**${board.neighborhoodId}**: failed (${error.message}).`);
    }
  }
  await interaction.editReply(lines.join("\n").slice(0, 2000));
}
