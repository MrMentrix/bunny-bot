// /derbycheck (staff): runs the "Before the derby starts" quiz in a ticket. Only the ticket owner can answer; every answer stays visible in the ticket.
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import { PANEL_COLOR } from "../config/theme.js";
import { getTicket } from "../utils/ticketStore.js";
import { LETTERS, QUESTIONS, RULES_CHANNEL_ID, decodeOrder, encodeOrder, judge, nextStep, shuffledOrder } from "../utils/derbyCheckQuiz.js";

export const data = new SlashCommandBuilder()
  .setName("derbycheck")
  .setDescription("Start the derby start check quiz for the member of this ticket (staff)")
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
  .setDMPermission(false);

const NO_MENTIONS = { parse: [] };

function taskLogMention(guild) {
  const ch = guild.channels.cache.find((c) => /creambunnies-task-log/.test(c.name));
  return ch ? `<#${ch.id}>` : "#creambunnies-task-log";
}

function questionMessage(guild, q) {
  const order = shuffledOrder(QUESTIONS[q].options.length);
  const taskLog = taskLogMention(guild);
  const body = order.map((o, i) => `**${LETTERS[i]}** · ${QUESTIONS[q].options[o].replace("{taskLog}", taskLog)}`).join("\n");
  const embed = new EmbedBuilder()
    .setColor(PANEL_COLOR)
    .setTitle(`Question ${q + 1} of ${QUESTIONS.length}`)
    .setDescription(`**${QUESTIONS[q].text}**\n\n${body}`);
  const row = new ActionRowBuilder().addComponents(
    order.map((_, i) =>
      new ButtonBuilder().setCustomId(`derbycheck:a:${q}:${encodeOrder(order)}:${i}`).setLabel(LETTERS[i]).setStyle(ButtonStyle.Primary)
    )
  );
  return { embeds: [embed], components: [row], allowedMentions: NO_MENTIONS };
}

export async function execute(interaction) {
  if (!getTicket(interaction.channelId)) {
    return interaction.reply({ content: "This only works inside a ticket channel.", flags: MessageFlags.Ephemeral });
  }
  const intro = new EmbedBuilder()
    .setColor(PANEL_COLOR)
    .setTitle("Before the derby starts")
    .setDescription(`Do not accept any task when the derby starts in the game. Please read <#${RULES_CHANNEL_ID}> first, then answer below.`);
  // Normal channel messages (not the command reply), so nothing is tied to the slash command's response.
  await interaction.reply({ content: "Quiz sent.", flags: MessageFlags.Ephemeral });
  await interaction.channel.send({ embeds: [intro], allowedMentions: NO_MENTIONS });
  await interaction.channel.send(questionMessage(interaction.guild, 0));
}

export async function handleButton(interaction) {
  const [, action, qStr, orderStr, posStr] = interaction.customId.split(":");
  if (action !== "a") return;
  const ticket = getTicket(interaction.channelId);
  if (!ticket || ticket.creatorId !== interaction.user.id) {
    return interaction.reply({ content: "This quiz is for the ticket owner.", flags: MessageFlags.Ephemeral });
  }
  const q = Number(qStr);
  const result = judge(q, orderStr, Number(posStr));
  if (!result) return interaction.reply({ content: "This question is no longer valid.", flags: MessageFlags.Ephemeral });

  // Lock the answered question so it can't be answered twice.
  await interaction.update({ components: [] });
  const taskLog = taskLogMention(interaction.guild);
  const text = QUESTIONS[q].options[result.picked].replace("{taskLog}", taskLog);
  const channel = interaction.channel;
  // The answer is an embed: green when correct, red (with the rule) when wrong.
  const answer = new EmbedBuilder()
    .setColor(result.correct ? 0x57f287 : 0xed4245)
    .setTitle(`Question ${q + 1}: ${result.correct ? "Correct" : "Wrong"}`)
    .setDescription(text);
  if (!result.correct) answer.addFields({ name: "The rule", value: `${QUESTIONS[q].rule} Try again.` });
  await channel.send({ embeds: [answer], allowedMentions: NO_MENTIONS });

  if (!result.correct) return channel.send(questionMessage(interaction.guild, q));
  const next = nextStep(q);
  if (next === "done") {
    return channel.send({
      embeds: [new EmbedBuilder().setColor(0x57f287).setTitle("All done").setDescription("Thank you! You passed the Derby start check.")],
      allowedMentions: NO_MENTIONS,
    });
  }
  return channel.send(questionMessage(interaction.guild, next));
}
