import { MessageFlags, SlashCommandBuilder, escapeMarkdown } from "discord.js";
import { getTags } from "../utils/farmTags.js";

export const data = new SlashCommandBuilder()
  .setName("tag")
  .setDescription("Share your farm tag, or someone else's")
  .addUserOption((option) => option.setName("member").setDescription("Leave empty for your own"));

// Everyone in the channel sees the tag; only a missing one is answered privately.
export async function execute(interaction) {
  const user = interaction.options.getUser("member") ?? interaction.user;
  const own = user.id === interaction.user.id;
  const member = own ? interaction.member : interaction.options.getMember("member");
  const name = escapeMarkdown(member?.displayName ?? user.username);
  const tags = getTags(user.id);
  if (!tags.length) {
    const content = own ? "Save it once with `/farmtag save`, then `/tag` shares it." : `I don't have a farm tag for **${name}** yet. They can add it with \`/farmtag save\`.`;
    return interaction.reply({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
  }
  await interaction.reply({ content: `🏷️ **${name}**\n\`\`\`\n${tags.join("\n")}\n\`\`\``, allowedMentions: { parse: [] } });
}
