import { SlashCommandBuilder, PermissionFlagsBits, MessageFlags, ActionRowBuilder, StringSelectMenuBuilder } from "discord.js";
import { getAllGiveaways, getGiveaway, saveGiveaway } from "../utils/giveawayStore.js";
import {
  NO_PINGS,
  isEligible,
  ENTRY_ROLES,
  buildGiveawayMessage,
  buildGiveawayButtons,
  endGiveaway,
  rerollGiveaway,
} from "../utils/giveawayScheduler.js";

const ALLOWED_USER_IDS = ["1229714525859872778"];
const ALLOWED_ROLE_IDS = [];
const GIVEAWAY_CHANNEL_ID = "1544946707488444487";
const MAX_DURATION_MS = 60 * 24 * 60 * 60 * 1000;

// "30m", "12h", "2d", "1d12h", also "24 hours", "1 day"; a bare number means hours.
// Returns milliseconds; null if invalid, zero or longer than 60 days.
export function parseDuration(input) {
  let text = String(input).toLowerCase().replace(/\band\b|[\s,]+/g, "");
  if (/^\d+$/.test(text)) text += "h";
  text = text.replace(/days?/g, "d").replace(/hours?|hrs?/g, "h").replace(/minutes?|mins?/g, "m");
  const match = /^(?:(\d+)d)?(?:(\d+)h)?(?:(\d+)m)?$/.exec(text);
  if (!match) return null;
  const [days, hours, minutes] = match.slice(1).map((part) => Number(part ?? 0));
  const ms = ((days * 24 + hours) * 60 + minutes) * 60 * 1000;
  return ms > 0 && ms <= MAX_DURATION_MS ? ms : null;
}

const messageIdOption = (option) =>
  option.setName("message_id").setDescription("Message ID of the giveaway post").setRequired(true);

const DURATION_SUGGESTIONS = [
  { name: "24 hours", value: "24h" },
  { name: "2 minutes", value: "2m" },
  { name: "12 hours", value: "12h" },
  { name: "2 days", value: "2d" },
];

// Suggestions only: any other duration can still be typed.
export async function autocomplete(interaction) {
  const focused = interaction.options.getFocused(true);
  const typed = String(focused.value).trim().toLowerCase();
  if (focused.name === "winners") {
    const numbers = /^\d+$/.test(typed) && Number(typed) >= 1 && Number(typed) <= 20 ? [Number(typed)] : [1, 2, 3];
    return interaction.respond(numbers.map((n) => ({ name: String(n), value: n })));
  }
  const matches = DURATION_SUGGESTIONS.filter((s) => s.name.startsWith(typed) || s.value.startsWith(typed));
  const own = typed && parseDuration(typed) ? [{ name: typed.slice(0, 100), value: typed.slice(0, 100) }] : [];
  await interaction.respond(matches.length ? matches : own);
}

export const data = new SlashCommandBuilder()
  .setName("giveaway")
  .setDescription("Run giveaways")
  .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
  .addSubcommand((sub) =>
    sub
      .setName("start")
      .setDescription("Start a giveaway")
      .addStringOption((o) => o.setName("prize").setDescription("What can be won").setMaxLength(256).setRequired(true))
      .addStringOption((o) => o.setName("duration").setDescription("e.g. 24h, 2m, 12h, 2d (max 60d)").setAutocomplete(true).setRequired(true))
      .addIntegerOption((o) => o.setName("winners").setDescription("Number of winners").setMinValue(1).setMaxValue(20).setAutocomplete(true).setRequired(true))
      .addStringOption((o) =>
        o
          .setName("participants")
          .setDescription("Who can enter")
          .setRequired(true)
          .addChoices(
            ...ENTRY_ROLES.map(({ label, id }) => ({ name: label, value: id })),
            { name: "All of them", value: "all" },
            { name: "Several (pick from a list)", value: "several" }
          )
      )
  )
  .addSubcommand((sub) => sub.setName("end").setDescription("End a giveaway now").addStringOption(messageIdOption))
  .addSubcommand((sub) => sub.setName("reroll").setDescription("Draw one new winner").addStringOption(messageIdOption));

const ephemeral = (content) => ({ content, flags: MessageFlags.Ephemeral, allowedMentions: NO_PINGS });

function mayManage(interaction) {
  return (
    ALLOWED_USER_IDS.includes(interaction.user.id) ||
    ALLOWED_ROLE_IDS.some((roleId) => interaction.member?.roles?.cache?.has(roleId))
  );
}

const PENDING_MS = 10 * 60 * 1000;
const pending = new Map(); // interaction id -> settings waiting for the role selection

async function start(interaction) {
  const prize = interaction.options.getString("prize", true).trim();
  const duration = parseDuration(interaction.options.getString("duration", true));

  if (!prize) return interaction.reply(ephemeral("Please enter a prize."));
  if (!duration) return interaction.reply(ephemeral("Invalid duration. Use e.g. `30m`, `12h`, `2d` or `1d12h` (max 60d)."));

  const setup = { prize, duration, winnerCount: interaction.options.getInteger("winners", true) };
  const participants = interaction.options.getString("participants", true);

  if (participants !== "several") {
    const roleIds = participants === "all" ? ENTRY_ROLES.map((role) => role.id) : [participants];
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    return postGiveaway(interaction, setup, roleIds);
  }

  // Slash command options allow only one choice, so several are picked from a drop-down.
  pending.set(interaction.id, setup);
  setTimeout(() => pending.delete(interaction.id), PENDING_MS).unref();

  const menu = new StringSelectMenuBuilder()
    .setCustomId(`giveaway:roles:${interaction.id}`)
    .setPlaceholder("Choose the neighbourhood(s)")
    .setMinValues(1)
    .setMaxValues(ENTRY_ROLES.length)
    .addOptions(ENTRY_ROLES.map(({ label, id }) => ({ label, value: id })));

  await interaction.reply({
    ...ephemeral("Who can enter? Tap each one you want. The giveaway is posted once you close the menu."),
    components: [new ActionRowBuilder().addComponents(menu)],
  });
}

export async function handleSelect(interaction) {
  const [, action, pendingId] = interaction.customId.split(":");
  if (action !== "roles" || !mayManage(interaction)) return;

  const setup = pending.get(pendingId);
  pending.delete(pendingId); // a second selection must not post twice
  if (!setup) {
    return interaction.update({ content: "This setup has expired. Please run /giveaway start again.", components: [] });
  }

  await interaction.deferUpdate();
  await postGiveaway(interaction, setup, interaction.values);
}

// Posts the giveaway; the interaction must already be deferred.
async function postGiveaway(interaction, setup, roleIds) {
  const channel = await interaction.guild.channels.fetch(GIVEAWAY_CHANNEL_ID).catch(() => null);
  if (!channel?.isTextBased()) {
    return interaction.editReply({ content: "I can't post in the giveaways channel.", components: [] });
  }
  getAllGiveaways(); // fail before posting if the store is unreadable

  const giveaway = {
    guildId: interaction.guildId,
    channelId: channel.id,
    hostId: interaction.user.id,
    prize: setup.prize,
    roleIds,
    winnerCount: setup.winnerCount,
    endsAt: Date.now() + setup.duration,
    status: "active",
    entries: [],
    winners: [],
  };
  // The only ping of the post: the neighbourhoods that can enter.
  const message = await channel.send({
    ...buildGiveawayMessage(interaction.client, giveaway),
    content: roleIds.map((id) => `<@&${id}>`).join(" "),
    allowedMentions: { parse: [], roles: roleIds },
  });
  try {
    saveGiveaway(message.id, giveaway);
  } catch (error) {
    await message.delete().catch(() => null);
    throw error;
  }
  await interaction.editReply({ content: `Giveaway started: ${message.url}`, components: [], allowedMentions: NO_PINGS });
}

const END_REPLIES = {
  ended: "Giveaway ended.",
  "already-ended": "That giveaway has already ended.",
  gone: "The giveaway message or channel no longer exists.",
  "not-found": "No giveaway found with that message ID.",
};

const REROLL_REPLIES = {
  "not-found": END_REPLIES["not-found"],
  gone: END_REPLIES.gone,
  "not-ended": "That giveaway hasn't ended yet.",
  "no-eligible": "There are no other eligible entries to draw from.",
};

export async function execute(interaction) {
  if (!mayManage(interaction)) return interaction.reply(ephemeral("You don't have permission to manage giveaways."));

  const subcommand = interaction.options.getSubcommand();
  if (subcommand === "start") return start(interaction);

  const messageId = interaction.options.getString("message_id", true).trim();
  const giveaway = getGiveaway(messageId);
  if (!giveaway || giveaway.guildId !== interaction.guildId) {
    return interaction.reply(ephemeral(END_REPLIES["not-found"]));
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  let content;
  if (subcommand === "end") {
    content = END_REPLIES[await endGiveaway(interaction.client, messageId)];
  } else {
    const { result, winnerId } = await rerollGiveaway(interaction.client, messageId);
    content = result === "rerolled" ? `New winner: <@${winnerId}>` : REROLL_REPLIES[result];
  }
  await interaction.editReply({ content, allowedMentions: NO_PINGS });
}

function participantList(entries) {
  if (!entries.length) return "Nobody has entered yet.";
  const shown = entries.slice(0, 70).map((id) => `<@${id}>`).join(", ");
  const rest = entries.length > 70 ? ` and ${entries.length - 70} more` : "";
  return `**Participants (${entries.length}):** ${shown}${rest}`;
}

export async function handleButton(interaction) {
  const [, action] = interaction.customId.split(":");
  const messageId = interaction.message.id;
  const giveaway = getGiveaway(messageId);
  if (!giveaway) return interaction.reply(ephemeral("This giveaway no longer exists."));

  if (action === "list") return interaction.reply(ephemeral(participantList(giveaway.entries)));
  if (action !== "enter") return;

  if (giveaway.status !== "active" || giveaway.endsAt <= Date.now()) {
    return interaction.reply(ephemeral("This giveaway has ended."));
  }

  const userId = interaction.user.id;
  const joined = giveaway.entries.includes(userId);
  if (!joined && !isEligible(interaction.member, giveaway.roleIds)) {
    return interaction.reply(ephemeral("You don't have a role that can enter this giveaway."));
  }

  giveaway.entries = joined ? giveaway.entries.filter((id) => id !== userId) : [...giveaway.entries, userId];
  saveGiveaway(messageId, giveaway);

  await interaction.update({ components: [buildGiveawayButtons(giveaway)], allowedMentions: NO_PINGS });
  await interaction.followUp(ephemeral(joined ? "You left the giveaway." : "You're in! Good luck! Click again to leave."));
}
