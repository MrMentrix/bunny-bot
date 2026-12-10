// Staff: post a neighbourhood's in-game tag, e.g. when accepting an application.
import { EmbedBuilder, PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import { PANEL_COLOR } from "../config/theme.js";

const TAGS = {
  cream: { name: "CreamBunnies", tag: "#GQPC89LJ" },
  sugar: { name: "SugarBunnies", tag: "#R8J2QRL9" },
  honey: { name: "HoneyBunnies", tag: "#GYP80G08" },
  fudge: { name: "FudgeBunnies", tag: "#R8U89G99" },
  butter: { name: "ButterBunnies", tag: "#RPYJ9VGG" },
};

export const data = new SlashCommandBuilder()
  .setName("hoodtag")
  .setDescription("Post the neighbourhood tag for an accepted applicant (staff)")
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
  .addStringOption((o) =>
    o
      .setName("hood")
      .setDescription("Neighbourhood (CreamBunnies if left empty)")
      .addChoices(...Object.entries(TAGS).map(([value, { name }]) => ({ name, value })))
  );

export function buildTagMessage(key) {
  const { name, tag } = TAGS[key] ?? TAGS.cream;
  return {
    embeds: [
      new EmbedBuilder()
        .setTitle(`Welcome to ${name}! 🐇`)
        .setDescription(`In Hay Day, open **Neighborhoods → Search**, enter our tag and send your request to join:\n\`\`\`\n${tag}\n\`\`\``)
        .setColor(PANEL_COLOR),
    ],
    allowedMentions: { parse: [] },
  };
}

export async function execute(interaction) {
  await interaction.reply(buildTagMessage(interaction.options.getString("hood") ?? "cream"));
}
