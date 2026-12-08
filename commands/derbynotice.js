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
      "❗ **No delayed start this time.** You do **not** need to wait 14 hours like we usually do. You can start your **5 daily tasks** anytime throughout the day, **OR** ideally wait for **bunny time**.",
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

// Posts the notice unless it is already in the channel. Resolves to { sent, styled }.
export async function sendNotice(guild, client) {
  const channel = await guild.channels.fetch(CHANNEL_ID);
  const recent = await channel.messages.fetch({ limit: 50 });
  if (recent.some((m) => m.webhookId && m.content.includes("CHILL BUNNY DERBY"))) return { sent: false };
  const hooks = await guild.fetchWebhooks();
  const style = hooks.find((hook) => /strong\s*man/i.test(hook.name));
  const own =
    hooks.find((hook) => hook.channelId === CHANNEL_ID && hook.owner?.id === client.user.id) ??
    (await channel.createWebhook({ name: "Bunny Notices" }));
  await own.send({
    ...buildNotice(),
    username: style?.name ?? "Strongman",
    avatarURL: style?.avatarURL({ size: 256 }) ?? undefined,
  });
  return { sent: true, styled: Boolean(style) };
}

// Approved by "Send" in the Webhooks thread: send once at startup, never long after the derby began.
export async function sendApprovedNotice(client) {
  const guild = client.channels.cache.get(CHANNEL_ID)?.guild;
  if (!guild || Date.now() > (START + 6 * 3600) * 1000) return;
  const { sent, styled } = await sendNotice(guild, client);
  console.log(sent ? `Derby notice sent${styled ? " as Strongman" : " (no Strongman webhook found)"}.` : "Derby notice already posted.");
}

export async function execute(interaction) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  try {
    const { sent, styled } = await sendNotice(interaction.guild, interaction.client);
    if (!sent) return interaction.editReply("It's already posted in the channel.");
    await interaction.editReply(styled ? "Sent as Strongman." : "Sent. I found no Strongman webhook, so it has no picture.");
  } catch (error) {
    console.error("Failed to send the derby notice:", error.message);
    await interaction.editReply(`I couldn't send it (${error.message}). I need the Manage Webhooks permission.`.slice(0, 2000));
  }
}
