// /sudoku: the standings of the daily Hay Day Sudoku; its buttons and menus are handled here too.
import { MessageFlags, SlashCommandBuilder } from "discord.js";
import { move, play, standings } from "../utils/sudokuGame.js";

const flags = MessageFlags.Ephemeral;

export const data = new SlashCommandBuilder().setName("sudoku").setDescription("See who leads the Hay Day Sudoku this week, and your own streak").setDMPermission(false);

export const execute = (interaction) => interaction.reply({ embeds: [standings(interaction.user.id)], flags });

export async function handleButton(interaction) {
  const [, action, item] = interaction.customId.split(":");
  if (action === "play") {
    await interaction.deferReply({ flags });
    return play(interaction);
  }
  if (action !== "put") return;
  await interaction.deferUpdate();
  return move(interaction, { put: Number(item) });
}

export async function handleSelect(interaction) {
  await interaction.deferUpdate();
  return move(interaction, { select: Number(interaction.values[0]) });
}
