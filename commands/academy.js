// /academy add: a tip post in the Bunny Academy forum, posted as the Teacher webhook.
import { MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import { findAcademy, postTip, TOPIC_TAGS } from "../utils/academy.js";

export const data = new SlashCommandBuilder()
  .setName("academy")
  .setDescription("Bunny Academy (staff)")
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
  .addSubcommand((sub) =>
    sub
      .setName("add")
      .setDescription("Post a tip in the Bunny Academy")
      .addStringOption((o) => o.setName("title").setDescription("Title of the tip").setRequired(true).setMaxLength(100))
      .addStringOption((o) => o.setName("text").setDescription("The tip itself").setRequired(true).setMaxLength(1900))
      .addStringOption((o) =>
        o.setName("topic").setDescription("Topic tag").addChoices(...TOPIC_TAGS.map((name) => ({ name, value: name })))
      )
      .addAttachmentOption((o) => o.setName("picture").setDescription("Picture for the tip"))
  );

export async function execute(interaction) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const forum = findAcademy(interaction.guild);
  if (!forum) return interaction.editReply("The Bunny Academy isn't set up yet.");
  const picture = interaction.options.getAttachment("picture");
  if (picture && !picture.contentType?.startsWith("image/")) return interaction.editReply("The picture has to be an image.");
  const topic = interaction.options.getString("topic");
  try {
    const postId = await postTip(interaction.guild, forum, {
      title: interaction.options.getString("title"),
      text: interaction.options.getString("text"),
      topic,
      files: picture ? [{ attachment: picture.url, name: picture.name }] : [],
    });
    await interaction.editReply(`Posted: <#${postId}>`);
  } catch (error) {
    console.error("Failed to post the academy tip:", error.message);
    await interaction.editReply("I couldn't post it. I need Manage Webhooks in the academy forum.");
  }
}
