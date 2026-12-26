// /rank: own chat level and rank, the top 10, and all ranks of the bakery. (/level is the farm level.)
import { EmbedBuilder, MessageFlags, SlashCommandBuilder } from "discord.js";
import { LEVELS_ON, RANKS, RANKS_ON } from "../config/ranks.js";
import { PANEL_COLOR } from "../config/theme.js";
import { bunnyFile, levelOf, nextRank, progressBar, ranking, rankOf, xpOf } from "../utils/levels.js";

export const disabled = !LEVELS_ON || !RANKS_ON; // not registered while the ranks are paused
export const data = new SlashCommandBuilder()
  .setName("rank")
  .setDescription("Chat levels and bakery ranks")
  .setDMPermission(false)
  .addSubcommand((s) => s.setName("show").setDescription("Your chat level and rank, or a member's").addUserOption((o) => o.setName("member").setDescription("Whose rank you want to see")))
  .addSubcommand((s) => s.setName("top").setDescription("The 10 most active chatters"))
  .addSubcommand((s) => s.setName("list").setDescription("All ranks of the bakery"));

export function buildRank(user, name) {
  const xp = xpOf(user.id);
  const level = levelOf(xp);
  const rank = rankOf(level);
  const next = nextRank(level);
  const place = ranking().findIndex((r) => r.userId === user.id) + 1;
  const embed = new EmbedBuilder()
    .setColor(PANEL_COLOR)
    .setAuthor({ name: name.slice(0, 256), iconURL: user.displayAvatarURL({ extension: "png", size: 128 }) })
    .setTitle(rank ? `${rank.emoji} ${rank.name} · Level ${level}` : `Level ${level}`)
    .setDescription([progressBar(xp), place ? `**Place:** ${place}` : null, next ? `**Next treat:** ${next.name} at level ${next.level}` : "The highest rank in the bakery!"].filter(Boolean).join("\n"));
  const file = rank && bunnyFile(rank);
  if (file) embed.setThumbnail(`attachment://${file.name}`);
  return { embeds: [embed], files: file ? [file] : [] };
}

export const buildTop = () =>
  new EmbedBuilder()
    .setColor(PANEL_COLOR)
    .setTitle("🧁 Top chatters")
    .setDescription(ranking().slice(0, 10).map((r, i) => `**${i + 1}.** <@${r.userId}> · level ${r.level} · ${rankOf(r.level).name}`).join("\n") || "Nobody has a level yet.");

export const buildList = () =>
  new EmbedBuilder()
    .setColor(PANEL_COLOR)
    .setTitle("🧁 Ranks of the bakery")
    .setDescription(`${RANKS.map((r) => `${r.emoji} **${r.name}** · level ${r.level}`).join("\n")}\n\nChat with everyone to get to the next level!`);

export async function execute(interaction) {
  if (disabled) return interaction.reply({ content: "Chat ranks are taking a break.", flags: MessageFlags.Ephemeral });
  const sub = interaction.options.getSubcommand();
  if (sub === "list") return interaction.reply({ embeds: [buildList()], flags: MessageFlags.Ephemeral });
  if (sub === "top") return interaction.reply({ embeds: [buildTop()], allowedMentions: { parse: [] } });
  const user = interaction.options.getUser("member") ?? interaction.user;
  if (user.bot) return interaction.reply({ content: "Bots don't have a rank.", flags: MessageFlags.Ephemeral });
  const member = interaction.options.getMember("member") ?? (user.id === interaction.user.id ? interaction.member : null);
  return interaction.reply({ ...buildRank(user, member?.displayName ?? user.displayName), allowedMentions: { parse: [] } });
}
