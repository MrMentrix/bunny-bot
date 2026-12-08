// Long-press / right-click a member > Apps > Farm tag
import { ApplicationCommandType, ContextMenuCommandBuilder } from "discord.js";
import { replyWithTags } from "../utils/farmTags.js";

export const data = new ContextMenuCommandBuilder().setName("Farm tag").setType(ApplicationCommandType.User);

export async function execute(interaction) {
  const user = interaction.targetUser;
  await replyWithTags(interaction, user.id, interaction.targetMember?.displayName ?? user.username);
}
