// /registration (staff): upload the upcoming derby, see who hasn't answered, open the registration by hand.
import { MessageFlags, PermissionFlagsBits, SlashCommandBuilder, escapeMarkdown } from "discord.js";
import { HOODS, TYPES } from "../config/derby.js";
import { openRegistration, postDerbyPhoto, setType } from "../utils/derbyRegistration.js";
import { unregistered } from "../utils/derbyViolations.js";
import { nextStart, stamp } from "../utils/derbyViews.js";

export const data = new SlashCommandBuilder()
  .setName("registration")
  .setDescription("Derby registration (staff)")
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
  .setDMPermission(false)
  .addSubcommand((sub) =>
    sub
      .setName("upcoming")
      .setDescription("Upload the upcoming derby: type and photo for upcoming events")
      .addStringOption((o) =>
        o
          .setName("type")
          .setDescription("Derby type")
          .setRequired(true)
          .addChoices(...Object.entries(TYPES).map(([value, name]) => ({ name, value })))
      )
      .addAttachmentOption((o) => o.setName("photo").setDescription("Picture for upcoming events"))
  )
  .addSubcommand((sub) => sub.setName("missing").setDescription("Who hasn't answered the registration for the next derby"))
  .addSubcommand((sub) => sub.setName("open").setDescription("Post the registration for the next derby now"));

export async function execute(interaction) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const { guild } = interaction;
  const subcommand = interaction.options.getSubcommand();

  if (subcommand === "missing") {
    const start = nextStart(Date.now());
    const lines = [`Haven't answered the registration yet — derby starting ${stamp(start, "F")}:`];
    for (const hood of HOODS) {
      try {
        const names = await unregistered(guild, hood, start);
        if (!names) lines.push(`**${hood.name}**: the registration isn't posted yet.`);
        else lines.push(`**${hood.name}** (${names.length}): ${names.length ? names.map(escapeMarkdown).join(", ") : "everyone has answered ✅"}`);
      } catch (error) {
        lines.push(`**${hood.name}**: ${error.message}`);
      }
    }
    return interaction.editReply({ content: lines.join("\n").slice(0, 2000), allowedMentions: { parse: [] } });
  }

  if (subcommand === "open") {
    const start = nextStart(Date.now());
    const lines = [];
    for (const hood of HOODS) {
      const { status, url } = await openRegistration(guild, hood, start, { manual: true });
      if (status === "posted") lines.push(`${hood.name}: registration posted: ${url}`);
      else if (status === "exists") lines.push(`${hood.name}: already posted${url ? `: ${url}` : "."}`);
      else lines.push(`${hood.name}: I can't find a channel with "${hood.registrationChannel}" in its name.`);
    }
    return interaction.editReply(lines.join("\n"));
  }

  const type = interaction.options.getString("type");
  const photo = interaction.options.getAttachment("photo");
  if (photo && !photo.contentType?.startsWith("image/")) return interaction.editReply("The photo has to be an image.");
  const { start, failed } = await setType(guild, type);
  const lines = [`The derby starting ${stamp(start)} is set to **${TYPES[type]}**.`];
  if (failed.length) lines.push(`I couldn't update the registration of ${failed.join(", ")}.`);
  if (photo) {
    try {
      const channel = await postDerbyPhoto(guild, type, start, photo);
      lines.push(`Photo posted in <#${channel.id}>.`);
    } catch (error) {
      console.error("Failed to post the derby photo:", error.message);
      lines.push("I couldn't post the photo.");
    }
  }
  await interaction.editReply(lines.join("\n"));
}
