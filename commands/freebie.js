// /freebie (staff): posts the daily freebie in the freebies channel as Tilly and tags the Hay Day Freebies role.
import { ChannelType, MessageFlags, PermissionFlagsBits, SlashCommandBuilder, escapeMarkdown } from "discord.js";

import { cropFreebie } from "../utils/freebieCrop.js";

const STAFF_CATEGORY_ID = "1548676088341856396";

export const data = new SlashCommandBuilder()
  .setName("freebie")
  .setDescription("Post today's freebie in the freebies channel (staff)")
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
  .setDMPermission(false)
  .addAttachmentOption((o) => o.setName("picture").setDescription("Screenshot of the freebie").setRequired(true))
  .addStringOption((o) => o.setName("item").setDescription("What the freebie is, e.g. 25 Holly").setRequired(true).setMaxLength(100));

export async function execute(interaction) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const { guild } = interaction;
  const picture = interaction.options.getAttachment("picture");
  if (!picture.contentType?.startsWith("image/")) return interaction.editReply("The picture has to be an image.");
  const item = interaction.options.getString("item")?.trim();
  console.log(`/freebie options: ${interaction.options.data.map((o) => `${o.name}${o.name === "item" ? `="${o.value}"` : ""}`).join(", ")}`);

  const channels = guild.channels.cache.filter(
    (c) => c.type === ChannelType.GuildText && c.parentId !== STAFF_CATEGORY_ID && /freebies/i.test(c.name)
  );
  if (channels.size !== 1) return interaction.editReply(`I need exactly one freebies channel, I found ${channels.size}.`);
  const channel = channels.first();
  const role = guild.roles.cache.find((r) => /hay\s*day\s*freebies/i.test(r.name));

  const hooks = await guild.fetchWebhooks();
  const style = hooks.find((hook) => /tilly/i.test(hook.name));
  const hook =
    hooks.find((h) => h.channelId === channel.id && h.owner?.id === guild.client.user.id) ??
    (await channel.createWebhook({ name: "Bunny Notices" }));
  // Crop the screenshot to the gift tile (landscape); fall back to the original if the tile isn't found.
  let file = { attachment: picture.url, name: picture.name };
  try {
    const res = await fetch(picture.url);
    if (res.ok) {
      const cropped = await cropFreebie(Buffer.from(await res.arrayBuffer()));
      if (cropped) file = { attachment: cropped, name: "freebie.png" };
    }
  } catch (error) {
    console.error("Freebie crop failed, posting the original:", error.message);
  }
  const text = item ? `Today's free daily gift is up: **${escapeMarkdown(item)}**! 🎁` : "Today's free daily gift is up! 🎁";
  await hook.send({
    content: `${role ? `<@&${role.id}> ` : ""}${text}`,
    files: [file],
    username: style?.name ?? "Tilly",
    avatarURL: style?.avatarURL({ size: 256 }) ?? undefined,
    allowedMentions: { parse: [], roles: role ? [role.id] : [] },
  });
  await interaction.editReply(`Posted in <#${channel.id}>${role ? "" : " (I couldn't find the Hay Day Freebies role, so nobody was tagged)"}.`);
}
