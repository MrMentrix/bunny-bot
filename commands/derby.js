// /derby (staff) and the buttons, modal and menus of the derby registration and violation warnings.
import {
  ActionRowBuilder,
  escapeMarkdown,
  MessageFlags,
  ModalBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder,
  TextInputBuilder,
  TextInputStyle,
} from "discord.js";
import { HOODS, TYPES, VIOLATIONS } from "../config/derby.js";
import {
  hoodByKey,
  openRegistration,
  postDerbyPhoto,
  refreshChecklist,
  refreshRegistration,
  setType,
} from "../utils/derbyRegistration.js";
import { getDerby, updateDerby } from "../utils/derbyStore.js";
import {
  handleExcuse,
  handleRemoveButton,
  handleWarnButton,
  manualWarning,
  missingTaskLogs,
  unwarnMember,
} from "../utils/derbyViolations.js";
import { latestStart, postHeaders } from "../utils/derbyHeader.js";
import { nextStart, stamp } from "../utils/derbyViews.js";

const MAX_FARMS = 10;

export const data = new SlashCommandBuilder()
  .setName("derby")
  .setDescription("Derby registration and violations (staff)")
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
  .addSubcommand((sub) =>
    sub
      .setName("set")
      .setDescription("Set the type of the upcoming derby")
      .addStringOption((o) =>
        o
          .setName("type")
          .setDescription("Derby type")
          .setRequired(true)
          .addChoices(...Object.entries(TYPES).map(([value, name]) => ({ name, value })))
      )
      .addAttachmentOption((o) => o.setName("photo").setDescription("Picture for upcoming events"))
  )
  .addSubcommand((sub) =>
    sub
      .setName("header")
      .setDescription("Post the derby header in the task logs now (the latest derby)")
      .addStringOption((o) =>
        o
          .setName("type")
          .setDescription("Derby type")
          .setRequired(true)
          .addChoices(...Object.entries(TYPES).map(([value, name]) => ({ name, value })))
      )
  )
  .addSubcommand((sub) => sub.setName("check").setDescription("Who opted in but has no task log image yet (declined members are not counted)"))
  .addSubcommand((sub) => sub.setName("open").setDescription("Post the registration for the next derby now"))
  .addSubcommand((sub) =>
    sub
      .setName("warn")
      .setDescription("Give a member a violation warning")
      .addUserOption((o) => o.setName("member").setDescription("Who to warn").setRequired(true))
      .addStringOption((o) =>
        o
          .setName("type")
          .setDescription("Kind of violation")
          .setRequired(true)
          .addChoices(...Object.keys(VIOLATIONS).map((value) => ({ name: value === "derby" ? "Derby" : "Community", value })))
      )
      .addStringOption((o) =>
        o.setName("reason").setDescription("Reason (the member sees it)").setRequired(true).setMaxLength(500)
      )
  )
  .addSubcommand((sub) =>
    sub
      .setName("unwarn")
      .setDescription("Remove a member's violation warnings and roles")
      .addUserOption((o) => o.setName("member").setDescription("Whose warnings to remove").setRequired(true))
  );

export async function execute(interaction) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const { guild } = interaction;

  const subcommand = interaction.options.getSubcommand();
  if (subcommand === "warn") return manualWarning(interaction);
  if (subcommand === "unwarn") return unwarnMember(interaction);

  if (subcommand === "header") {
    const failed = await postHeaders(guild, interaction.options.getString("type"), latestStart(Date.now()));
    return interaction.editReply(failed.length ? `Posted, but not in: ${failed.join(", ")}.` : "Posted in all task logs.");
  }

  if (subcommand === "check") {
    const start = latestStart(Date.now());
    const lines = [`Opted in, but no task log image yet — derby of ${stamp(start, "D")}. Members who declined or didn't answer are not counted.`];
    for (const hood of HOODS) {
      try {
        const names = await missingTaskLogs(guild, hood, start);
        if (!names) lines.push(`**${hood.name}**: no registration found for this derby.`);
        else lines.push(`**${hood.name}** (${names.length}): ${names.length ? names.map(escapeMarkdown).join(", ") : "everyone has posted ✅"}`);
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

const reply = (interaction, content) => interaction.reply({ content, flags: MessageFlags.Ephemeral });

// The hood and derby of a button or modal, or the reason why it can't be answered.
function answerable(interaction) {
  const [, , hoodKey, startText] = interaction.customId.split(":");
  const hood = hoodByKey(hoodKey);
  const start = Number(startText);
  const derby = hood && getDerby(interaction.guildId, hood.key, start);
  if (!derby || Date.now() >= start) return { error: "Registration for this derby is closed." };
  if (!interaction.member.roles.cache.has(hood.roleId)) return { error: `Only ${hood.name} members can answer.` };
  return { hood, derby, start };
}

// The latest choice replaces the previous one, including its ticks on the checklist.
async function saveAnswer(interaction, { hood, start }, status, farms, confirmation) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const userId = interaction.user.id;
  updateDerby(interaction.guildId, hood.key, start, (derby) => {
    const previous = derby.answers[userId];
    derby.answers[userId] = { status, farms, name: interaction.member.displayName, at: previous?.at ?? Date.now() };
    const keep = new Set(status === "in" ? farms.map((f) => `${userId}:in:${f.toLowerCase()}`.slice(0, 100)) : []);
    derby.verified = derby.verified.filter(
      (key) => !key.startsWith(`${userId}:`) || keep.has(key) || (status === "out" && previous?.status === "out")
    );
  });
  await interaction.editReply({ content: confirmation, allowedMentions: { parse: [] } });
  await refreshRegistration(interaction.guild, hood, start).catch((error) =>
    console.error("Failed to update the derby registration:", error.message)
  );
  await refreshChecklist(interaction.guild, hood, start).catch((error) =>
    console.error("Failed to update the derby checklist:", error.message)
  );
}

async function handleVerify(interaction) {
  const [, , hoodKey, startText] = interaction.customId.split(":");
  const hood = hoodByKey(hoodKey);
  const start = Number(startText);
  if (!interaction.memberPermissions.has(PermissionFlagsBits.ManageMessages)) return reply(interaction, "Only staff can do that.");
  if (!hood || !getDerby(interaction.guildId, hood.key, start)) return reply(interaction, "This checklist is no longer active.");
  await interaction.deferUpdate();
  // Only the farms offered in this menu change.
  const offered = new Set(interaction.component.options.map((o) => o.value));
  updateDerby(interaction.guildId, hood.key, start, (derby) => {
    derby.verified = [...derby.verified.filter((key) => !offered.has(key)), ...interaction.values];
  });
  await refreshChecklist(interaction.guild, hood, start);
}

export async function handleSelect(interaction) {
  if (interaction.customId.startsWith("derby:verify:")) await handleVerify(interaction);
  if (interaction.customId.startsWith("derby:excuse:")) await handleExcuse(interaction);
}

export async function handleButton(interaction) {
  if (interaction.customId.startsWith("derby:warn:")) return handleWarnButton(interaction);
  if (interaction.customId.startsWith("derby:unwarn:")) return handleRemoveButton(interaction);
  const target = answerable(interaction);
  if (target.error) return reply(interaction, target.error);
  const action = interaction.customId.split(":")[1];
  const name = interaction.member.displayName;

  if (action === "join") return saveAnswer(interaction, target, "in", [name], `You're opted in as **${name}** ✅`);
  if (action === "out") return saveAnswer(interaction, target, "out", [], "You're opted out of this derby 💤");

  const previous = target.derby.answers[interaction.user.id];
  const input = new TextInputBuilder()
    .setCustomId("farms")
    .setLabel("One farm per line: Name | level")
    .setStyle(TextInputStyle.Paragraph)
    .setMaxLength(500)
    .setRequired(true)
    .setValue((previous?.status === "in" ? previous.farms.join("\n") : name).slice(0, 500));
  const modal = new ModalBuilder()
    .setCustomId(`derby:farms:${target.hood.key}:${target.start}`)
    .setTitle("Join with multiple farms")
    .addComponents(new ActionRowBuilder().addComponents(input));
  await interaction.showModal(modal);
}

// Non-empty lines, tidied, without duplicates.
export function parseFarms(text) {
  const farms = new Map();
  for (const line of text.split("\n")) {
    const farm = line.replace(/\s*\|\s*/g, " | ").replace(/\s+/g, " ").trim().slice(0, 40);
    if (farm && !farms.has(farm.toLowerCase())) farms.set(farm.toLowerCase(), farm);
  }
  return [...farms.values()];
}

export async function handleModalSubmit(interaction) {
  const target = answerable(interaction);
  if (target.error) return reply(interaction, target.error);
  const farms = parseFarms(interaction.fields.getTextInputValue("farms"));
  if (!farms.length) return reply(interaction, "Please enter at least one farm.");
  if (farms.length > MAX_FARMS) return reply(interaction, `Please enter at most ${MAX_FARMS} farms.`);
  const list = farms.map((f) => `• ${f}`).join("\n");
  await saveAnswer(interaction, target, "in", farms, `You're in with ${farms.length} farm(s) ✅\n${list}`);
}
