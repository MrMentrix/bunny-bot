// The word chain game runs in its own channel (utils/wordChain.js). This shows the scores and lets staff add missing words.
import { MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import { accept, buildScores, change, load, say, wordIn } from "../utils/wordChain.js";

const flags = MessageFlags.Ephemeral;
const isStaff = (interaction) => interaction.memberPermissions?.has(PermissionFlagsBits.ManageMessages);

export const data = new SlashCommandBuilder()
  .setName("wordchain")
  .setDescription("The word chain game")
  .addSubcommand((s) => s.setName("scores").setDescription("See the high score, the top players and who made the most mistakes"))
  .addSubcommand((s) =>
    s.setName("add").setDescription("Staff only: add a word that's missing from the dictionary")
      .addStringOption((o) => o.setName("word").setDescription("The missing word").setRequired(true).setMaxLength(45)),
  );

export async function execute(interaction) {
  if (interaction.options.getSubcommand() === "scores") return interaction.reply(buildScores(load()));
  if (!isStaff(interaction)) return interaction.reply({ content: "Only staff can add words.", flags });
  const word = wordIn(interaction.options.getString("word"));
  if (!word) return interaction.reply({ content: "Please enter one word, letters only.", flags });
  change((state) => accept(state, word));
  await interaction.reply({ content: `**${word}** counts as a word now.`, flags });
}

export async function handleButton(interaction) {
  if (!isStaff(interaction)) return interaction.reply({ content: "Only staff can decide that.", flags });
  const [, , id, word] = interaction.customId.split(":");
  const { back, state } = change((state) => ({ back: accept(state, word, id), state }));
  await interaction.update({ components: [] });
  await say(interaction.channel, {
    content: back
      ? `**${word}** is a real word, so the chain is back at **${state.words.length}**! The next word starts with **${state.letter.toUpperCase()}**.`
      : `**${word}** counts as a word from now on.`,
    allowedMentions: { parse: [] },
  });
}
