import { 
  SlashCommandBuilder,
  PermissionFlagsBits,
  MessageFlags,
  LabelBuilder,
  ModalBuilder,
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
} from "discord.js";
import { getAllGiveaways, getGiveaway, saveGiveaway } from "../utils/giveawayStore.js";
import {
  NO_PINGS,
  isEligible,
  ENTRY_ROLES,
  buildGiveawayMessage,
  byRank,
  buildGiveawayButtons,
  endGiveaway,
  rerollGiveaway,
  tradeAction,
} from "../utils/giveawayScheduler.js";
import { makePicture } from "../utils/giveawayPicture.js";
import { refusal } from "../utils/giveawayTrade.js";

const ALLOWED_USER_IDS = ["1229714525859872778"];
const ALLOWED_ROLE_IDS = [];
const GIVEAWAY_CHANNEL_ID = "1544946707488444487";
const HOUR_MS = 60 * 60 * 1000;

// Choices of the start form (longest: 72 hours).
const DURATIONS = [
  { label: "2 minutes (test)", value: "2m", ms: 2 * 60 * 1000 },
  { label: "1 hour", value: "1h", ms: HOUR_MS },
  { label: "6 hours", value: "6h", ms: 6 * HOUR_MS },
  { label: "12 hours", value: "12h", ms: 12 * HOUR_MS },
  { label: "24 hours", value: "24h", ms: 24 * HOUR_MS },
  { label: "48 hours", value: "48h", ms: 48 * HOUR_MS },
  { label: "72 hours", value: "72h", ms: 72 * HOUR_MS },
];
const WINNER_CHOICES = [1, 2, 3, 4, 5];

// Optional: pick the giveaway from a list, or leave it empty when only one is running.
const messageIdOption = (option) =>
  option.setName("giveaway").setDescription("Which giveaway (pick from the list; empty = the only running one)").setAutocomplete(true);

export const data = new SlashCommandBuilder()
  .setName("giveaway")
  .setDescription("Run giveaways")
  .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
  .addSubcommand((sub) =>
    sub
      .setName("start")
      .setDescription("Start a giveaway (opens a form)")
      .addUserOption((option) => option.setName("host").setDescription("Who hosts it (default: you)"))
      .addBooleanOption((option) => option.setName("anonymous").setDescription("Say \"hosted by an anonymous member\" in the posts instead of naming the host"))
  )
  .addSubcommand((sub) => sub.setName("end").setDescription("End a giveaway now").addStringOption(messageIdOption))
  .addSubcommand((sub) =>
    sub
      .setName("remove")
      .setDescription("Take a member out of a running giveaway (they could enter again)")
      .addUserOption((option) => option.setName("member").setDescription("Who to remove").setRequired(true))
      .addStringOption(messageIdOption)
  )
  .addSubcommand((sub) =>
    sub
      .setName("reroll")
      .setDescription("Draw one new winner")
      .addStringOption(messageIdOption)
      .addUserOption((option) => option.setName("winner").setDescription("The winner who is being replaced"))
  );

const ephemeral = (content) => ({ content, flags: MessageFlags.Ephemeral, allowedMentions: NO_PINGS });

function mayManage(interaction) {
  return (
    ALLOWED_USER_IDS.includes(interaction.user.id) ||
    ALLOWED_ROLE_IDS.some((roleId) => interaction.member?.roles?.cache?.has(roleId))
  );
}

function buildStartForm(hostId, anonymous) {
  const prize = new TextInputBuilder().setCustomId("prize").setStyle(TextInputStyle.Short).setMaxLength(256).setRequired(true);
  const message = new TextInputBuilder().setCustomId("message").setStyle(TextInputStyle.Paragraph).setMaxLength(1000).setRequired(false);
  const select = (customId, options) => new StringSelectMenuBuilder().setCustomId(customId).setRequired(true).addOptions(options);
  const labelled = (label) => new LabelBuilder().setLabel(label);

  return new ModalBuilder()
    .setCustomId(`giveaway:form:${hostId ?? "-"}:${anonymous ? "anon" : "-"}`)
    .setTitle("🎉 New giveaway")
    .addLabelComponents(
      labelled("Prize").setTextInputComponent(prize),
      labelled("Duration").setStringSelectMenuComponent(
        select("duration", DURATIONS.map(({ label, value }) => ({ label, value, default: value === "24h" })))
      ),
      labelled("Winners").setStringSelectMenuComponent(
        select("winners", WINNER_CHOICES.map((n) => ({ label: String(n), value: String(n), default: n === 1 })))
      ),
      labelled("Participants").setStringSelectMenuComponent(
        select("participants", ENTRY_ROLES.map(({ label, id }) => ({ label, value: id })))
          .setMinValues(1)
          .setMaxValues(ENTRY_ROLES.length)
          .setPlaceholder("Choose one or several")
      ),
      labelled("Message (optional)").setTextInputComponent(message)
    );
}

const TRADE_REPLIES = {
  sent: "Marked as sent. The winner can now confirm.",
  got: "Thank you! The giveaway is completed.",
  missing: "Noted. Staff can see what is missing in their log.",
};

// Runs a trade card button; permissions are checked in tradeAction.
async function runTradeAction(interaction, action, messageId, text) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const reason = await tradeAction(interaction.client, messageId, interaction.channelId, interaction.user.id, action, text);
  await interaction.editReply({ content: reason ?? TRADE_REPLIES[action], allowedMentions: NO_PINGS });
}

function buildMissingForm(messageId) {
  const text = new TextInputBuilder().setCustomId("text").setStyle(TextInputStyle.Paragraph).setMaxLength(500).setRequired(true);
  return new ModalBuilder()
    .setCustomId(`giveaway:missing:${messageId}`)
    .setTitle("Something's missing")
    .addLabelComponents(new LabelBuilder().setLabel("What is missing?").setTextInputComponent(text));
}

export async function handleModalSubmit(interaction) {
  const [, form, messageId, anon] = interaction.customId.split(":");
  const hostId = form === "form" && messageId !== "-" ? messageId : undefined;
  if (form === "missing") {
    const text = interaction.fields.getTextInputValue("text").trim();
    if (!text) return interaction.reply(ephemeral("Please say what is missing."));
    return runTradeAction(interaction, "missing", messageId, text);
  }
  if (form !== "form" || !mayManage(interaction)) return;

  const prize = interaction.fields.getTextInputValue("prize").trim();
  const duration = DURATIONS.find((d) => d.value === interaction.fields.getStringSelectValues("duration")[0]);
  const winnerCount = Number(interaction.fields.getStringSelectValues("winners")[0]);
  const roleIds = byRank(interaction.fields.getStringSelectValues("participants"));
  const message = interaction.fields.getTextInputValue("message").trim();
  if (!prize) return interaction.reply(ephemeral("Please enter a prize."));

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  await postGiveaway(interaction, { prize, message, duration: duration.ms, winnerCount, hostId, anonymous: anon === "anon" }, roleIds);
}

// Posts the giveaway; the interaction must already be deferred.
async function postGiveaway(interaction, setup, roleIds) {
  const channel = await interaction.guild.channels.fetch(GIVEAWAY_CHANNEL_ID).catch(() => null);
  if (!channel?.isTextBased()) {
    return interaction.editReply({ content: "I can't post in the giveaways channel.", components: [] });
  }
  getAllGiveaways(); // fail before posting if the store is unreadable

  const picture = await makePicture(setup.prize, roleIds);
  const giveaway = {
    guildId: interaction.guildId,
    channelId: channel.id,
    hostId: setup.hostId ?? interaction.user.id,
    anonymous: setup.anonymous || undefined,
    prize: setup.prize,
    message: setup.message || undefined,
    picture: picture.name,
    roleIds,
    winnerCount: setup.winnerCount,
    endsAt: Date.now() + setup.duration,
    status: "active",
    entries: [],
    winners: [],
  };
  // The only ping of the post: the neighbourhoods that can enter.
  const message = await channel.send({
    ...buildGiveawayMessage(interaction.client, giveaway, picture.file),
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
  "no-claim": "That member has no open prize in this giveaway.",
};

// The list of giveaways in the "giveaway" option: running ones first, then the latest ended ones.
export async function autocomplete(interaction) {
  const typed = interaction.options.getFocused().toLowerCase();
  const all = Object.entries(getAllGiveaways())
    .filter(([, g]) => g.guildId === interaction.guildId && g.status !== "cancelled" && g.prize?.toLowerCase().includes(typed))
    .sort((a, b) => (b[1].status === "active") - (a[1].status === "active") || (b[1].endsAt ?? 0) - (a[1].endsAt ?? 0))
    .slice(0, 25);
  await interaction.respond(all.map(([id, g]) => ({ name: `${g.status === "active" ? "Running" : "Ended"}: ${g.prize}`.slice(0, 100), value: id })));
}

export async function execute(interaction) {
  if (!mayManage(interaction)) return interaction.reply(ephemeral("You don't have permission to manage giveaways."));

  const subcommand = interaction.options.getSubcommand();
  if (subcommand === "start") return interaction.showModal(buildStartForm(interaction.options.getUser("host")?.bot ? null : interaction.options.getUser("host")?.id, interaction.options.getBoolean("anonymous")));

  const picked = interaction.options.getString("giveaway")?.trim();
  const running = Object.entries(getAllGiveaways()).filter(([, g]) => g.guildId === interaction.guildId && g.status === "active");
  const messageId = picked || (running.length === 1 ? running[0][0] : null);
  if (!messageId) {
    return interaction.reply(ephemeral(running.length ? "More than one giveaway is running, pick one from the list." : "No giveaway is running right now. For an ended one, pick it from the list."));
  }
  const giveaway = getGiveaway(messageId);
  if (!giveaway || giveaway.guildId !== interaction.guildId) {
    return interaction.reply(ephemeral(END_REPLIES["not-found"]));
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  let content;
  if (subcommand === "end") {
    content = END_REPLIES[await endGiveaway(interaction.client, messageId)];
  } else if (subcommand === "remove") {
    const target = interaction.options.getUser("member", true);
    if (giveaway.status !== "active") content = "This giveaway has already ended, entries can't be changed any more.";
    else if (!giveaway.entries.includes(target.id)) content = `${target} hasn't entered this giveaway.`;
    else {
      giveaway.entries = giveaway.entries.filter((id) => id !== target.id);
      saveGiveaway(messageId, giveaway);
      const message = await interaction.client.channels.fetch(giveaway.channelId).then((channel) => channel.messages.fetch(messageId)).catch(() => null);
      await message?.edit({ components: [buildGiveawayButtons(giveaway)], allowedMentions: NO_PINGS }).catch((error) => console.error("Could not update the giveaway buttons:", error.message));
      content = `Removed ${target} from the giveaway (${giveaway.entries.length} left).`;
    }
  } else {
    const winner = interaction.options.getUser("winner")?.id;
    const { result, winnerId, replacedId } = await rerollGiveaway(interaction.client, messageId, winner);
    const replaced = replacedId ? ` (replaces <@${replacedId}>)` : " (no earlier claim was closed)";
    content = result === "rerolled" ? `New winner: <@${winnerId}>${replaced}` : REROLL_REPLIES[result];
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
  const [, action, claimGiveawayId] = interaction.customId.split(":");
  if (action in TRADE_REPLIES) {
    if (action !== "missing") return runTradeAction(interaction, action, claimGiveawayId);
    const giveaway = getGiveaway(claimGiveawayId);
    const claim = giveaway?.claims?.find((c) => c.threadId === interaction.channelId);
    const reason = refusal(action, giveaway, claim, interaction.user.id);
    return reason ? interaction.reply(ephemeral(reason)) : interaction.showModal(buildMissingForm(claimGiveawayId));
  }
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
