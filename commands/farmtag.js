// Saving farm tags: own tag by command or button, others' tags by staff.
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  MessageFlags,
  ModalBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder,
  TextInputBuilder,
  TextInputStyle,
} from "discord.js";
import { PANEL_COLOR } from "../config/theme.js";
import { parseTags, saveTags } from "../utils/farmTags.js";

const INVALID = "That doesn't look like a farm tag. It looks like #ABC123XY (several farms: separate them with a space).";

export const data = new SlashCommandBuilder()
  .setName("farmtag")
  .setDescription("Your farm tag")
  .addSubcommand((sub) =>
    sub
      .setName("save")
      .setDescription("Save your farm tag")
      .addStringOption((o) => o.setName("tag").setDescription("e.g. #ABC123XY").setRequired(true).setMaxLength(150))
      .addUserOption((o) => o.setName("member").setDescription("Staff only: save for someone else"))
  )
  .addSubcommand((sub) => sub.setName("panel").setDescription("Admins: post the farm tag card in this channel"));

export function buildPanel() {
  const embed = new EmbedBuilder()
    .setTitle("Tag, You're It! 🏷️")
    .setDescription(
      "Save your farm tag so neighbours can find you for trades 🩷\n\n-# To look someone up: press and hold their name or message > Apps > farm tag, or use /tag."
    )
    .setColor(PANEL_COLOR);
  const button = new ButtonBuilder().setCustomId("farmtag:open").setLabel("Save my farm tag").setEmoji("🏷️").setStyle(ButtonStyle.Secondary);
  return { embeds: [embed], components: [new ActionRowBuilder().addComponents(button)] };
}

export function buildForm() {
  const input = new TextInputBuilder()
    .setCustomId("tag")
    .setLabel("Farm tag (several farms: use spaces)")
    .setPlaceholder("e.g. #ABC123XY")
    .setStyle(TextInputStyle.Short)
    .setMaxLength(150)
    .setRequired(true);
  return new ModalBuilder().setCustomId("farmtag:form").setTitle("🏷️ Your farm tag").addComponents(new ActionRowBuilder().addComponents(input));
}

const reply = (interaction, content) => interaction.reply({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });

async function save(interaction, userId, text) {
  const tags = parseTags(text);
  if (!tags) return reply(interaction, INVALID);
  saveTags(userId, tags);
  await reply(interaction, `Saved for <@${userId}>: ${tags.join(", ")} 🏷️`);
}

export async function execute(interaction) {
  const permissions = interaction.memberPermissions;
  if (interaction.options.getSubcommand() === "panel") {
    if (!permissions?.has(PermissionFlagsBits.Administrator)) return reply(interaction, "Only admins can post the card.");
    await interaction.channel.send(buildPanel());
    return reply(interaction, "Posted.");
  }
  const other = interaction.options.getUser("member");
  if (other && other.id !== interaction.user.id && !permissions?.has(PermissionFlagsBits.ManageNicknames)) {
    return reply(interaction, "Only staff can save a tag for someone else.");
  }
  await save(interaction, (other ?? interaction.user).id, interaction.options.getString("tag"));
}

export async function handleButton(interaction) {
  await interaction.showModal(buildForm());
}

export async function handleModalSubmit(interaction) {
  await save(interaction, interaction.user.id, interaction.fields.getTextInputValue("tag"));
}
