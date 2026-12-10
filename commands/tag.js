import { MessageFlags, SlashCommandBuilder, escapeMarkdown } from "discord.js";
import { getTags, replyWithTags } from "../utils/farmTags.js";

export const data = new SlashCommandBuilder()
  .setName("tag")
  .setDescription("Share your farm tag, or look up someone else's")
  .addUserOption((option) => option.setName("member").setDescription("Leave empty to share your own"));

export async function execute(interaction) {
  const user = interaction.options.getUser("member");
  if (user) return replyWithTags(interaction, user.id, interaction.options.getMember("member")?.displayName ?? user.username);

  // Your own tag is shown to everyone, so you never have to type it out.
  const tags = getTags(interaction.user.id);
  if (!tags.length) {
    return interaction.reply({ content: "Save it once with `/farmtag save`, then `/tag` shares it.", flags: MessageFlags.Ephemeral });
  }
  await interaction.reply({
    content: `🏷️ **${escapeMarkdown(interaction.member.displayName)}**\n\`\`\`\n${tags.join("\n")}\n\`\`\``,
    allowedMentions: { parse: [] },
  });
}
