// /history (staff): all tickets and warnings of a member. Only the person asking sees it.
import { MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import { getWarnings } from "../utils/derbyStore.js";
import { buildHistory, historyOf } from "../utils/ticketHistory.js";
import { getAllTickets } from "../utils/ticketStore.js";

export const data = new SlashCommandBuilder()
  .setName("history")
  .setDescription("See the tickets and warnings of a member (staff)")
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
  .setDMPermission(false)
  .addUserOption((o) => o.setName("member").setDescription("Whose history you want to see").setRequired(true));

export async function execute(interaction) {
  const { guild } = interaction;
  const user = interaction.options.getUser("member", true);
  const open = Object.entries(getAllTickets()).filter(([id, t]) => t.guildId === guild.id && t.creatorId === user.id && guild.channels.cache.has(id));
  const embed = buildHistory({
    user,
    name: interaction.options.getMember("member")?.displayName ?? user.displayName,
    open,
    closed: historyOf(guild.id, user),
    warnings: getWarnings(guild.id, user.id),
  });
  await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
}
