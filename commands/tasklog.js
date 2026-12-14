// /tasklog (staff): who is missing task logs, and the derby header in the task-log channels.
import { MessageFlags, PermissionFlagsBits, SlashCommandBuilder, escapeMarkdown } from "discord.js";
import { HOODS, TYPES } from "../config/derby.js";
import { headerText, latestStart, postHeaders } from "../utils/derbyHeader.js";
import { missingTaskLogs } from "../utils/derbyViolations.js";
import { readState } from "../utils/derbyStore.js";
import { DAY, nextStart, stamp } from "../utils/derbyViews.js";

export const data = new SlashCommandBuilder()
  .setName("tasklog")
  .setDescription("Task logs of the current derby (staff)")
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
  .setDMPermission(false)
  .addSubcommand((sub) => sub.setName("check").setDescription("Who opted in but has no task log image yet (declined members are not counted)"))
  .addSubcommand((sub) =>
    sub
      .setName("header")
      .setDescription("Post the derby header in all task logs now (the running derby, or the next one once it has ended)")
      .addStringOption((o) =>
        o
          .setName("type")
          .setDescription("Derby type")
          .setRequired(true)
          .addChoices(...Object.entries(TYPES).map(([value, name]) => ({ name, value })))
      )
      .addStringOption((o) =>
        o
          .setName("derby")
          .setDescription("Which derby's dates (default: the running one, or the next one once the last has ended)")
          .addChoices({ name: "Next derby (starts next Tuesday)", value: "next" }, { name: "Latest derby (the running or just ended one)", value: "latest" })
      )
  );

export async function execute(interaction) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const { guild } = interaction;
  const start = latestStart(Date.now());

  if (interaction.options.getSubcommand() === "header") {
    const which = interaction.options.getString("derby") ?? (Date.now() >= start + 6 * DAY ? "next" : "latest");
    const target = which === "next" ? nextStart(Date.now()) : start;
    const failed = await postHeaders(guild, interaction.options.getString("type"), target);
    const text = headerText(interaction.options.getString("type"), target).replace(/^# /, "");
    return interaction.editReply(failed.length ? `Posted "${text}", but not in: ${failed.join(", ")}.` : `Posted "${text}" in all task logs.`);
  }

  if (readState().types?.[start] === "chill") return interaction.editReply("This is a chill derby, so there are no task logs to check.");
  const lines = [`Opted in, but no task log image yet — derby of ${stamp(start, "D")}. Members who declined or didn't answer are not counted.`];
  for (const hood of HOODS) {
    try {
      const names = await missingTaskLogs(guild, hood, start);
      if (!names) lines.push(`**${hood.name}**: no registration found for this derby.`);
      else lines.push(`**${hood.name}** (${names.length}): ${names.length ? names.map(escapeMarkdown).join(", ") : "everyone has posted ✅"}`);
    } catch (error) {
      lines.push(`**${hood.name}**: ${error.message}`);
    }
  }
  return interaction.editReply({ content: lines.join("\n").slice(0, 2000), allowedMentions: { parse: [] } });
}
