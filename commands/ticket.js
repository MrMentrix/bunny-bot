import {
  SlashCommandBuilder,
  PermissionFlagsBits,
  PermissionsBitField,
  ButtonBuilder,
  ButtonStyle,
  ActionRowBuilder,
  EmbedBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  ChannelType,
  AttachmentBuilder,
  MessageFlags,
} from "discord.js";
import { fileURLToPath } from "node:url";
import { TICKET_TYPES } from "../config/ticketTypes.js";
import { BRAND_COLOR, PANEL_COLOR } from "../config/theme.js";
import { AUTO_MESSAGE_TYPES, APPLICATION_FORMS, buildAutoMessagePayloads } from "../config/autoMessageDefaults.js";
import { getGuildConfig, setGuildValue } from "../utils/configStore.js";
import { getAutoMessage } from "../utils/autoMessageStore.js";
import { createTicket, getTicket, deleteTicket, nextTicketNumber } from "../utils/ticketStore.js";
import { postTicketLog } from "../utils/ticketLog.js";
import { getLogForum } from "../utils/ticketForum.js";
import { handleClaim, handleTakeover, ticketRow } from "../utils/ticketClaim.js";
import { refreshBoardSoon } from "../utils/ticketBoard.js";
import { addHistory } from "../utils/ticketHistory.js";
import { setFarmNickname } from "../utils/farmName.js";
import { parseTags, saveTags } from "../utils/farmTags.js";

// Discord channel names: lowercase, no spaces, only a-z 0-9 _ -  (returns null if nothing usable is left)
function usernameToChannelName(username) {
  const name = String(username ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 90);
  return name || null;
}

export const data = new SlashCommandBuilder()
  .setName("ticket")
  .setDescription("Manage the ticket system")
  .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
  .addSubcommand((sub) => sub.setName("panel").setDescription("Post the ticket panel in the configured Tickets Panel channel"));

// Ticket types with their own panel section (one message each: Discord shows buttons only below all embeds of a message).
const PANEL_SECTIONS = {
  "support-services": {
    title: "Support Services",
    description: [
      "- General questions about Bunny Bakers",
      "- Assistance with neighbourhood or derby matters",
      "- Report a member or rule violation",
      "- Suggestions and feedback",
      "- Other enquiries",
    ].join("\n"),
  },
  guest: {
    title: "Guest Application",
    description:
      "You’re welcome to apply as a guest without joining one of our neighbourhoods. Please open a ticket below and ensure you’ve answered all the application questions so our staff can review and approve your application.",
    image: "welcome-bunny.png", // file in assets/; without one the bot's profile picture is shown
  },
  application: {
    title: "Neighbourhood Application",
    description:
      "Interested in becoming a Bunny Bakers neighbourhood member? Create an application ticket below and complete the questionnaire to help us learn more about you, your derby preferences and which neighbourhood would best suit you.",
    image: "application-bunny.png",
  },
  "join-our-staff": {
    title: "Staff Applications",
    description:
      "If you’re interested in becoming part of the Bunny Bakers staff team, we’d love to hear from you! Please open a ticket below and complete all the application questions for our team to review.",
    image: "staff-bunny.png",
  },
};

const ASSETS_DIR = fileURLToPath(new URL("../assets/", import.meta.url));

function ticketButton(key) {
  // Discord has no custom button colours, so the neutral style is used next to the pink embeds.
  return new ButtonBuilder().setCustomId(`ticket:create:${key}`).setLabel(TICKET_TYPES[key].label).setStyle(ButtonStyle.Secondary);
}

export function buildPanelMessages(avatarUrl) {
  const sections = Object.entries(PANEL_SECTIONS).map(([key, { title, description, image }]) => ({
    embeds: [
      new EmbedBuilder()
        .setTitle(title)
        .setDescription(description)
        .setThumbnail(image ? `attachment://${image}` : avatarUrl)
        .setColor(PANEL_COLOR),
    ],
    components: [new ActionRowBuilder().addComponents(ticketButton(key))],
    files: image ? [new AttachmentBuilder(`${ASSETS_DIR}${image}`, { name: image })] : [],
  }));

  // Types without their own section yet share one message.
  const others = Object.keys(TICKET_TYPES).filter((key) => !PANEL_SECTIONS[key] && !TICKET_TYPES[key].hidden);
  if (others.length) {
    sections.push({
      embeds: [new EmbedBuilder().setTitle("Need help with something else?").setDescription("Select an option below to open a ticket.").setColor(PANEL_COLOR)],
      components: [new ActionRowBuilder().addComponents(others.map(ticketButton))],
    });
  }

  return sections;
}

function buildApplicationModal() {
  const intro = new TextInputBuilder()
    .setCustomId("intro")
    .setLabel("Introduce yourself, age, where you're from")
    .setStyle(TextInputStyle.Paragraph)
    .setMaxLength(1000)
    .setRequired(true);

  const farmName = new TextInputBuilder()
    .setCustomId("farm_name")
    .setLabel("Farm Name")
    .setStyle(TextInputStyle.Short)
    .setPlaceholder("e.g. Greg's Farm")
    .setRequired(true);

  const farmLevel = new TextInputBuilder()
    .setCustomId("farm_level")
    .setLabel("Farm Level (numbers only)")
    .setStyle(TextInputStyle.Short)
    .setPlaceholder("e.g. 69")
    .setRequired(true);

  const farmTag = new TextInputBuilder()
    .setCustomId("farm_tag")
    .setLabel("Farm Tag")
    .setStyle(TextInputStyle.Short)
    .setPlaceholder("e.g. #ABC123XYZ")
    .setRequired(true);

  const neighborhood = new TextInputBuilder()
    .setCustomId("neighborhood")
    .setLabel("Current/Previous Neighborhood, Name + Tag")
    .setStyle(TextInputStyle.Paragraph)
    .setPlaceholder("Current: Bunny Burrow / #ABC123DEF\nPrevious: Golden Meadow / #QVW789XYZ")
    .setMaxLength(300)
    .setRequired(true);

  return new ModalBuilder()
    .setTitle("🐰 Join our neighbourhood")
    .addComponents(
      new ActionRowBuilder().addComponents(intro),
      new ActionRowBuilder().addComponents(farmName),
      new ActionRowBuilder().addComponents(farmLevel),
      new ActionRowBuilder().addComponents(farmTag),
      new ActionRowBuilder().addComponents(neighborhood)
    );
}

function extractApplicationAnswers(fields) {
  return {
    intro: fields.getTextInputValue("intro"),
    farmName: fields.getTextInputValue("farm_name"),
    farmLevel: fields.getTextInputValue("farm_level"),
    farmTag: fields.getTextInputValue("farm_tag"),
    neighborhood: fields.getTextInputValue("neighborhood"),
  };
}

function buildApplicationEmbed(applicant, answers) {
  return new EmbedBuilder()
    .setTitle("🐰 New Bunny Baker Application! 🥕")
    .setColor(BRAND_COLOR)
    .setThumbnail(applicant.displayAvatarURL())
    .addFields(
      { name: "🌸 About", value: answers.intro },
      { name: "🚜 Farm Name", value: answers.farmName, inline: true },
      { name: "⭐ Farm Level", value: answers.farmLevel, inline: true },
      { name: "🏷️ Farm Tag", value: answers.farmTag, inline: true },
      { name: "🏘️ Neighborhood", value: answers.neighborhood }
    )
    .setFooter({ text: "Hop to it — a moderator will be with you soon! 🐾" })
    .setTimestamp();
}

function buildGiveawayModal() {
  const item = new TextInputBuilder()
    .setCustomId("item")
    .setLabel("Giveaway Item")
    .setStyle(TextInputStyle.Short)
    .setPlaceholder("e.g. Cheese")
    .setRequired(true);

  const quantityPerWinner = new TextInputBuilder()
    .setCustomId("quantity_per_winner")
    .setLabel("Quantity Per Winner")
    .setStyle(TextInputStyle.Short)
    .setPlaceholder("e.g. 10")
    .setRequired(true);

  const winners = new TextInputBuilder()
    .setCustomId("winners")
    .setLabel("Number of Winners")
    .setStyle(TextInputStyle.Short)
    .setPlaceholder("e.g. 1")
    .setRequired(true);

  const targetGroup = new TextInputBuilder()
    .setCustomId("target_group")
    .setLabel("Neighbourhood(s)")
    .setStyle(TextInputStyle.Short)
    .setPlaceholder("Your neighbourhood or all neighbourhoods")
    .setRequired(true);

  const duration = new TextInputBuilder()
    .setCustomId("duration")
    .setLabel("Duration")
    .setStyle(TextInputStyle.Short)
    .setPlaceholder("e.g. 24 hours")
    .setRequired(true);

  return new ModalBuilder()
    .setTitle("🐰 Giveaway Request")
    .addComponents(
      new ActionRowBuilder().addComponents(item),
      new ActionRowBuilder().addComponents(quantityPerWinner),
      new ActionRowBuilder().addComponents(winners),
      new ActionRowBuilder().addComponents(targetGroup),
      new ActionRowBuilder().addComponents(duration)
    );
}

function extractGiveawayAnswers(fields) {
  return {
    item: fields.getTextInputValue("item"),
    quantityPerWinner: fields.getTextInputValue("quantity_per_winner"),
    winners: fields.getTextInputValue("winners"),
    targetGroup: fields.getTextInputValue("target_group"),
    duration: fields.getTextInputValue("duration"),
  };
}

function buildGiveawayEmbed(host, answers) {
  return new EmbedBuilder()
    .setTitle("🎁 New Giveaway Request! 🐰")
    .setColor(BRAND_COLOR)
    .setThumbnail(host.displayAvatarURL())
    .addFields(
      { name: "🎀 Item", value: answers.item, inline: true },
      { name: "🏆 Quantity Per Winner", value: answers.quantityPerWinner, inline: true },
      { name: "🎉 Number of Winners", value: answers.winners, inline: true },
      { name: "🌍 Neighbourhood(s)", value: answers.targetGroup, inline: true },
      { name: "⏳ Duration", value: answers.duration, inline: true }
    )
    .setFooter({ text: "A moderator will review this shortly! 🐾" })
    .setTimestamp();
}

const GUEST_FIELDS = [
  { id: "farm_name", key: "farmName", label: "Farm Name", placeholder: "e.g. Greg's Farm" },
  { id: "farm_tag", key: "farmTag", label: "Farm Tag", placeholder: "e.g. #ABC123XYZ" },
  { id: "farm_level", key: "farmLevel", label: "Farm Level", placeholder: "e.g. 69" },
];

function buildGuestModal() {
  const rows = GUEST_FIELDS.map(({ id, label, placeholder }) =>
    new ActionRowBuilder().addComponents(
      new TextInputBuilder().setCustomId(id).setLabel(label).setPlaceholder(placeholder).setStyle(TextInputStyle.Short).setMaxLength(100).setRequired(true)
    )
  );
  return new ModalBuilder().setTitle("🐰 Guest Application").addComponents(...rows);
}

function extractGuestAnswers(fields) {
  return Object.fromEntries(GUEST_FIELDS.map(({ id, key }) => [key, fields.getTextInputValue(id)]));
}

function buildGuestEmbed(applicant, answers) {
  return new EmbedBuilder()
    .setTitle("🐰 New Guest Application!")
    .setColor(BRAND_COLOR)
    .setThumbnail(applicant.displayAvatarURL())
    .addFields(GUEST_FIELDS.map(({ key, label }) => ({ name: label, value: answers[key], inline: true })))
    .setFooter({ text: "A staff member will be along to help you settle in! 🐾" })
    .setTimestamp();
}

const STAFF_FIELDS = [
  { id: "why", key: "why", label: "Why would you like to join our staff team?" },
  { id: "responsibilities", key: "responsibilities", label: "What responsibilities do you expect?" },
];

function buildStaffModal() {
  const rows = STAFF_FIELDS.map(({ id, label }) =>
    new ActionRowBuilder().addComponents(
      new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(TextInputStyle.Paragraph).setMaxLength(1000).setRequired(true)
    )
  );
  return new ModalBuilder().setTitle("🐰 Staff Application").addComponents(...rows);
}

function extractStaffAnswers(fields) {
  return Object.fromEntries(STAFF_FIELDS.map(({ id, key }) => [key, fields.getTextInputValue(id)]));
}

function buildStaffEmbed(applicant, answers) {
  return new EmbedBuilder()
    .setTitle("🐰 New Staff Application!")
    .setColor(BRAND_COLOR)
    .setThumbnail(applicant.displayAvatarURL())
    .addFields(STAFF_FIELDS.map(({ key, label }) => ({ name: label, value: answers[key] })))
    .setTimestamp();
}

const MODAL_BUILDERS = {
  "join-our-staff": buildStaffModal,
  guest: buildGuestModal,
  application: buildApplicationModal,
  giveaway: buildGiveawayModal,
};

const ANSWER_EXTRACTORS = {
  "join-our-staff": extractStaffAnswers,
  guest: extractGuestAnswers,
  application: extractApplicationAnswers,
  giveaway: extractGiveawayAnswers,
};

const EMBED_BUILDERS = {
  "join-our-staff": buildStaffEmbed,
  guest: buildGuestEmbed,
  application: buildApplicationEmbed,
  giveaway: buildGiveawayEmbed,
};

function roleIdsFor(guildConfig, settingKeys) {
  return settingKeys.map((key) => guildConfig[key]).filter(Boolean);
}

export async function execute(interaction) {
  const subcommand = interaction.options.getSubcommand();

  if (subcommand === "panel") {
    const guildConfig = getGuildConfig(interaction.guildId);
    const panelChannel = guildConfig["tickets-panel"]
      ? interaction.guild.channels.cache.get(guildConfig["tickets-panel"])
      : null;

    if (!panelChannel) {
      await interaction.reply({
        content: "The Tickets Panel channel isn't configured yet. Use /config to bind it first.",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    for (const message of buildPanelMessages(interaction.client.user.displayAvatarURL({ size: 256 }))) {
      await panelChannel.send(message);
    }
    await interaction.editReply({ content: `Panel posted in ${panelChannel}.` });
  }
}

async function ownCategoryFor(guild, { setting, name }) {
  const channels = await guild.channels.fetch();
  const existing =
    channels.get(getGuildConfig(guild.id)[setting]) ??
    channels.find((c) => c?.type === ChannelType.GuildCategory && c.name === name);
  const category =
    existing ??
    (await guild.channels.create({
      name,
      type: ChannelType.GuildCategory,
      permissionOverwrites: [{ id: guild.roles.everyone.id, deny: [PermissionsBitField.Flags.ViewChannel] }],
    }));
  setGuildValue(guild.id, setting, category.id);
  return category;
}

// Creates the private channel of a ticket for `user` and the type's staff roles, and records it.
// prefix: replaces the type's channelPrefix in the channel name (e.g. "derby" for a derby violation).
export async function openTicketChannel(guild, typeKey, user, category, prefix = null) {
  const ticketType = TICKET_TYPES[typeKey];
  const parent = ticketType.ownCategory ? await ownCategoryFor(guild, ticketType.ownCategory) : category;
  const access = [
    PermissionsBitField.Flags.ViewChannel,
    PermissionsBitField.Flags.SendMessages,
    PermissionsBitField.Flags.ReadMessageHistory,
  ];
  const permissionOverwrites = [
    {
      id: guild.roles.everyone.id,
      deny: [PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.CreatePublicThreads, PermissionsBitField.Flags.CreatePrivateThreads],
    },
    { id: user.id, allow: access },
    { id: guild.client.user.id, allow: [...access, PermissionsBitField.Flags.ManageChannels] },
    ...roleIdsFor(getGuildConfig(guild.id), ticketType.staffRoleSettings).map((roleId) => ({ id: roleId, allow: access })),
  ];

  const number = nextTicketNumber(guild.id, ticketType.channelPrefix);
  const numberedName = `${ticketType.channelPrefix}-${String(number).padStart(6, "0")}`;
  const userName = ticketType.nameChannelAfterUser ? usernameToChannelName(user.username) : null;
  const channelName = userName
    ? ticketType.prefixUserName
      ? `${prefix ?? ticketType.channelPrefix}-${userName}`.slice(0, 100)
      : userName
    : numberedName;

  const channel = await guild.channels.create({ name: channelName, type: ChannelType.GuildText, parent: parent.id, permissionOverwrites });
  createTicket(channel.id, { guildId: guild.id, type: typeKey, creatorId: user.id, createdAt: Date.now() });
  refreshBoardSoon(guild, 2000);
  return channel;
}

async function handleCreate(interaction, typeKey, answers) {
  const ticketType = TICKET_TYPES[typeKey];
  const guildConfig = getGuildConfig(interaction.guildId);
  let category = guildConfig["tickets-category"]
    ? interaction.guild.channels.cache.get(guildConfig["tickets-category"])
    : null;

  if (!category) {
    await interaction.reply({
      content: "The Tickets Category isn't configured yet. Ask an admin to set it up with /config.",
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const pingRoleIds = roleIdsFor(guildConfig, ticketType.pingRoleSettings);

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const ticketChannel = await openTicketChannel(interaction.guild, typeKey, interaction.user, category);

  const pingContent = pingRoleIds.map((id) => `<@&${id}>`).join(" ");
  const intro = `${pingContent} — new **${ticketType.label}** ${answers ? "" : "ticket "}from ${interaction.user}.`;

  await ticketChannel.send({
    content: intro,
    embeds: answers ? [EMBED_BUILDERS[typeKey](interaction.user, answers)] : [],
    allowedMentions: { roles: pingRoleIds },
    components: [ticketRow()],
  });

  if (ticketType.autoMessageKey) {
    for (const payload of buildAutoMessagePayloads(
      ticketType.autoMessageKey,
      getAutoMessage(interaction.guildId, ticketType.autoMessageKey)
    )) {
      await ticketChannel.send(payload);
    }
  }

  await interaction.editReply({ content: `Your ticket has been created: ${ticketChannel}` });
}

async function canClose(interaction, ticket) {
  const ticketType = TICKET_TYPES[ticket.type];
  if (interaction.user.id === ticket.creatorId && !ticketType.staffOnlyClose) return true;
  if (interaction.member.permissions.has(PermissionFlagsBits.Administrator)) return true;

  const guildConfig = getGuildConfig(interaction.guildId);
  const staffRoleIds = roleIdsFor(guildConfig, ticketType.staffRoleSettings);

  return staffRoleIds.some((roleId) => interaction.member.roles.cache.has(roleId));
}

const closing = new Set(); // tickets being saved right now, so a second click does not log them twice

async function handleClose(interaction) {
  const ticket = getTicket(interaction.channelId);

  if (!ticket) {
    await interaction.reply({ content: "This channel isn't a tracked ticket.", flags: MessageFlags.Ephemeral });
    return;
  }

  if (!(await canClose(interaction, ticket))) {
    await interaction.reply({ content: "You don't have permission to close this ticket.", flags: MessageFlags.Ephemeral });
    return;
  }

  if (closing.has(interaction.channelId)) {
    await interaction.reply({ content: "This ticket is already being closed.", flags: MessageFlags.Ephemeral });
    return;
  }
  closing.add(interaction.channelId);
  try {
    await interaction.reply({ content: "Closing the ticket and saving the conversation..." });
    const ticketType = TICKET_TYPES[ticket.type];
    const logChannelId = getGuildConfig(interaction.guildId)[ticketType.logSetting];
    const logChannel = logChannelId ? interaction.guild.channels.cache.get(logChannelId) : null;
    const forum = getLogForum(interaction.guild);
    let log = null;
    if (forum || logChannel) {
      log = await postTicketLog({
        forum,
        logChannel,
        channel: interaction.channel,
        ticket,
        typeLabel: ticketType.label,
        closedById: interaction.user.id,
        beforeId: interaction.id,
      });
    }
    try {
      addHistory({
        guildId: interaction.guildId,
        creatorId: ticket.creatorId,
        creatorName: log?.creatorName ?? null,
        type: ticket.type,
        label: ticketType.label,
        openedAt: ticket.createdAt ?? null,
        closedAt: Date.now(),
        closedById: interaction.user.id,
        claimedBy: getTicket(interaction.channelId)?.claimedBy ?? null,
        messages: log?.messages ?? null,
        logUrl: log?.url ?? null,
      });
    } catch (error) {
      console.error("Failed to save the ticket history:", error.message);
    }
    deleteTicket(interaction.channelId);
    await interaction.channel.delete().catch(() => null);
    refreshBoardSoon(interaction.guild, 2000);
  } finally {
    closing.delete(interaction.channelId);
  }
}

export function buildFormModal(formKey) {
  const form = APPLICATION_FORMS[formKey];
  const modal = new ModalBuilder().setCustomId(`ticket:answers:${formKey}`).setTitle(form.title.replace(" answers", " questions"));
  for (const f of form.fields) {
    const input = new TextInputBuilder()
      .setCustomId(f.id)
      .setLabel(f.label)
      .setStyle(f.paragraph ? TextInputStyle.Paragraph : TextInputStyle.Short)
      .setRequired(!f.optional)
      .setMaxLength(f.paragraph ? 1000 : 200);
    modal.addComponents(new ActionRowBuilder().addComponents(input));
  }
  return modal;
}

export function buildAnswersEmbed(formKey, member, fields) {
  const form = APPLICATION_FORMS[formKey];
  const embed = new EmbedBuilder()
    .setTitle(form.title)
    .setColor(PANEL_COLOR)
    .setAuthor({ name: member.displayName ?? member.user?.username, iconURL: member.displayAvatarURL() })
    .setTimestamp();
  for (const f of form.fields) {
    const value = fields.getTextInputValue(f.id).trim();
    if (value) embed.addFields({ name: f.question, value: value.slice(0, 1024) });
  }
  return embed;
}

async function isTicketOwner(interaction) {
  const ticket = getTicket(interaction.channelId);
  if (ticket?.creatorId === interaction.user.id) return true;
  await interaction.reply({ content: "These questions are for the ticket owner.", flags: MessageFlags.Ephemeral });
  return false;
}

export async function handleButton(interaction) {
  const [, action, typeKey] = interaction.customId.split(":");

  if (action === "answer") {
    if (!APPLICATION_FORMS[typeKey] || !(await isTicketOwner(interaction))) return;
    await interaction.showModal(buildFormModal(typeKey));
    return;
  }

  if (action === "create") {
    const ticketType = TICKET_TYPES[typeKey];

    if (ticketType.usesModal) {
      const modal = MODAL_BUILDERS[typeKey]().setCustomId(`ticket:modal:${typeKey}`);
      await interaction.showModal(modal);
      return;
    }

    await handleCreate(interaction, typeKey);
    return;
  }

  if (action === "close") return handleClose(interaction);
  if (action === "claim") return handleClaim(interaction);
  if (action === "takeover") return handleTakeover(interaction);
}

export async function handleModalSubmit(interaction) {
  const [, action, typeKey] = interaction.customId.split(":");

  if (action === "answers") {
    if (!APPLICATION_FORMS[typeKey] || !(await isTicketOwner(interaction))) return;
    await interaction.channel.send({
      embeds: [buildAnswersEmbed(typeKey, interaction.member, interaction.fields)],
      allowedMentions: { parse: [] },
    });
    await interaction.reply({ content: "Thanks, your answers are posted.", flags: MessageFlags.Ephemeral });
    return;
  }

  if (action !== "modal") return;

  const answers = ANSWER_EXTRACTORS[typeKey](interaction.fields);
  await handleCreate(interaction, typeKey, answers);
  const tags = answers.farmTag && parseTags(answers.farmTag);
  if (tags) saveTags(interaction.user.id, tags, { replace: false });
  // Guest and neighbourhood applications carry farm name and level. Names that already have levels are kept.
  if (answers.farmName && answers.farmLevel && !/\|\s*\d/.test(interaction.member.nickname ?? "")) {
    await setFarmNickname(interaction.member, answers.farmName, answers.farmLevel);
  }
}
