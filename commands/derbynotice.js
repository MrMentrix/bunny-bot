// Posts the prepared "no delayed start" notice for CreamBunnies under the Strongman webhook's name and picture.
import { MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from "discord.js";

const CHANNEL_ID = "1544214273163796561"; // creambunnies-derby
const APPLY_ROLES_ID = "1544526093074038877";
const ROLE_ID = "1544223386924753006"; // CreamBunnies
const START = 1796716800; // 8 December 2026, 08:00 UTC

export function buildNotice() {
  return {
    content: [
      `<@&${ROLE_ID}>`,
      "**CHILL BUNNY DERBY** 🐇",
      `CreamBunnies, the derby start is <t:${START}:t> (<t:${START}:R>).`,
      "",
      "❗ **No delayed start this time.** You do **not** need to wait 14 hours like we usually do. Start as soon as it's **bunny time**, or do your **5 tasks** anytime throughout **EACH** day if bunny time doesn't suit you (there are 5 a day).",
      "",
      "Next normal derby we're back to the 14-hour delayed start.",
      "",
      `🔔 Want a ping for bunny time? Grab your Bunny Time role in <#${APPLY_ROLES_ID}>.`,
    ].join("\n"),
    allowedMentions: { parse: [], roles: [ROLE_ID] },
  };
}

export const data = new SlashCommandBuilder()
  .setName("derbynotice")
  .setDescription("CreamBunnies chill derby notice")
  .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
  .addSubcommand((sub) => sub.setName("send").setDescription("Post it in creambunnies-derby now (tags CreamBunnies)"));

export async function execute(interaction) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  try {
    const channel = await interaction.guild.channels.fetch(CHANNEL_ID);
    const hooks = await interaction.guild.fetchWebhooks();
    const style = hooks.find((hook) => /strong\s*man/i.test(hook.name));
    const own =
      hooks.find((hook) => hook.channelId === CHANNEL_ID && hook.owner?.id === interaction.client.user.id) ??
      (await channel.createWebhook({ name: "Bunny Notices" }));
    await own.send({
      ...buildNotice(),
      username: style?.name ?? "Strongman",
      avatarURL: style?.avatarURL({ size: 256 }) ?? undefined,
    });
    await interaction.editReply(style ? "Sent as Strongman." : "Sent. I found no Strongman webhook, so it has no picture.");
  } catch (error) {
    console.error("Failed to send the derby notice:", error.message);
    await interaction.editReply(`I couldn't send it (${error.message}). I need the Manage Webhooks permission.`.slice(0, 2000));
  }
}
