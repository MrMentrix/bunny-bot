// Long-press / right-click a message > Apps > Their farm tag
import { ApplicationCommandType, ContextMenuCommandBuilder } from "discord.js";
import { replyWithTags } from "../utils/farmTags.js";

export const data = new ContextMenuCommandBuilder().setName("Their farm tag").setType(ApplicationCommandType.Message);

export async function execute(interaction) {
  const { author, member } = interaction.targetMessage;
  await replyWithTags(interaction, author.id, member?.displayName ?? member?.nick ?? author.username);
}
