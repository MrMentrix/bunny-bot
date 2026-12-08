import { SlashCommandBuilder } from "discord.js";
import { replyWithTags } from "../utils/farmTags.js";

export const data = new SlashCommandBuilder()
  .setName("tag")
  .setDescription("Look up a member's farm tag")
  .addUserOption((option) => option.setName("member").setDescription("Whose tag?").setRequired(true));

export async function execute(interaction) {
  const user = interaction.options.getUser("member");
  await replyWithTags(interaction, user.id, interaction.options.getMember("member")?.displayName ?? user.username);
}
