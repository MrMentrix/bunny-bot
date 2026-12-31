import { Client, Collection, Events, GatewayIntentBits, Partials, MessageFlags, Options, Status } from "discord.js";
import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startTimerScheduler } from "./utils/timerScheduler.js";
import { syncDerbyEmojis } from "./utils/derbyEmojiSync.js";
import { syncItemEmojis } from "./utils/itemEmojis.js";
import { openBoardChannelOnce } from "./utils/boardAccessOnce.js";
import { addDefaultChannelsOnce } from "./utils/onboardingOnce.js";
import { listNewMembersOnce } from "./utils/newMembersOnce.js";
import { copyTicketsChannelOnce } from "./utils/ticketsCopyOnce.js";
import { refreshPanelOnce } from "./utils/panelRefreshOnce.js";
import { openGroupTicketOnce } from "./utils/groupTicketOnce.js";
import { previewRegistrationOnce } from "./utils/registrationPreviewOnce.js";
import { createTeamOnce } from "./utils/teamOnce.js";
import { dumpMessagesOnce } from "./utils/messageDumpOnce.js";
import { listChannelsOnce } from "./utils/channelListOnce.js";
import { checkMembersOnce } from "./utils/memberCheckOnce.js";
import { updateProgressMessage } from "./utils/derbyThread.js";
import { TRACKED_MODES } from "./utils/stackProgress.js";
import { copyBoardOnce, switchBoardModeOnce } from "./utils/boardCopyOnce.js";
import { clearProgress, refreshDerbyImage, repostBoardsOnce, reseedOnce } from "./utils/derbyBoard.js";
import { allBoards, findByMessageId } from "./utils/derbyBoardStore.js";
import { getNeighborhood } from "./utils/neighborhoodStore.js";
import { handleThreadsOnlyMessage } from "./utils/threadsOnly.js";
import { startRoleCounters } from "./utils/roleCounters.js";
import { startGiveawayScheduler } from "./utils/giveawayScheduler.js";
import { startSupplyScheduler } from "./utils/supplyScheduler.js";
import { setupGiveawayLog } from "./utils/giveawayTrade.js";
import { whitenZoneRoles } from "./commands/timezone.js";
import { whitenTopicRoles } from "./commands/notifications.js";
import { handleMemberJoin } from "./utils/welcome.js";
import { addUnverified, checkUnverified, removeUnverified } from "./utils/unverified.js";
import { backfillUnverified } from "./utils/unverifiedBackfill.js";
import { ensureLeaveChannel, handleMemberLeave } from "./utils/leaveLog.js";
import { startBirthdays } from "./utils/birthdays.js";
import { keepBaskets } from "./commands/request.js";
import { setupSuggestions } from "./commands/suggest.js";
import { setupStaffGuide } from "./utils/staffGuide.js";
import { setupStaffDuties } from "./utils/staffDuties.js";
import { startTaskReset } from "./utils/taskReset.js";
import { sendWebhookOnce } from "./utils/webhookOnce.js";
import { setupAcademy } from "./utils/academy.js";
import { postAcademyOnce } from "./utils/academyOnce.js";
import { addTagsOnce } from "./utils/tagOnce.js";
import { startFreebieReminder } from "./utils/freebieReminder.js";
import { startContestTimer } from "./commands/contest.js";
import { handleBumpMessage, startBumpReminder } from "./utils/bumpReminder.js";
import { postGiveawayOnce } from "./utils/giveawayOnce.js";
import { startSeasons } from "./utils/seasons.js";
import { startDerbyRegistration } from "./utils/derbyRegistration.js";
import { startDerbyHeaders } from "./utils/derbyHeader.js";
import { sendDemoOnce } from "./utils/demoOnce.js";
import { setupRequestForum } from "./utils/requestForum.js";
import { handleRequestChatMessage, setupRequestChat } from "./utils/requestChat.js";
import { handleLevelJoin, handleLevelMessage, setupLevels } from "./utils/levels.js";
import { setupLogForum } from "./utils/ticketForum.js";
import { importOldLogs } from "./utils/ticketImport.js";
import { handleWordChainChannel, handleWordChainDelete, handleWordChainEdit, handleWordChainLeave, handleWordChainMessage, startWordChain } from "./utils/wordChain.js";
import { removeOldButtons } from "./utils/ticketButtons.js";
import { handleTicketMessage, startTicketBoard } from "./utils/ticketBoard.js";
import { lockRegistrationsOnce } from "./utils/registrationLock.js";
import { lockHoodsOnce } from "./utils/hoodAccess.js";
import { changeChannelsOnce } from "./utils/channelOnce.js";
import { mergeElderRolesOnce } from "./utils/elderMerge.js";
import { createLeaderRolesOnce, grantLeaderPermissionsOnce } from "./utils/leaderRoles.js";
import { startDerbyViolations } from "./utils/derbyViolations.js";
import { refreshTodo } from "./commands/todo.js";
import { startBunnyReminders } from "./commands/bunnyreminder.js";
import { refreshPanel as refreshBunnyTimePanel } from "./commands/bunnytime.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent, GatewayIntentBits.GuildMessageReactions, GatewayIntentBits.GuildMembers],
  partials: [Partials.Message, Partials.Reaction, Partials.Channel, Partials.GuildMember],
  makeCache: Options.cacheWithLimits({
    MessageManager: 100,        // nur letzte 100 Nachrichten pro Kanal
    ReactionManager: 100,
  }),
  sweepers: {
    messages: {
      interval: 3600,           // stündlich aufräumen
      lifetime: 1800,           // Nachrichten älter als 30min löschen
    },
  },
});
client.commands = new Collection();

const commandsPath = path.join(__dirname, "commands");
const commandFiles = fs.readdirSync(commandsPath).filter((file) => file.endsWith(".js"));

for (const file of commandFiles) {
  const command = await import(path.join(commandsPath, file));
  client.commands.set(command.data.name, command);
}

async function recacheDerbyBoards(readyClient) {
  for (const { guildId, neighborhoodId, images } of allBoards()) {
    const guild = readyClient.guilds.cache.get(guildId);
    if (!guild) continue;

    const neighborhood = getNeighborhood(guildId, neighborhoodId);
    if (!neighborhood?.derbyChannelId) continue;

    const channel = await guild.channels.fetch(neighborhood.derbyChannelId).catch(() => null);
    if (!channel) continue;

    for (const img of images) {
      try {
        const message = await channel.messages.fetch(img.messageId);
        await refreshDerbyImage(message);
      } catch (error) {
        console.error(`Failed to re-cache derby board message ${img.messageId}:`, error.message);
      }
    }
  }
}

client.once(Events.ClientReady, async (readyClient) => {
  console.log(`Logged in as ${readyClient.user.tag}`);
  // Automatische 24-h-Erinnerung in Tickets ist abgeschaltet (utils/ticketReminder.js bleibt für späteres Einschalten)
  startTimerScheduler(readyClient);
  startRoleCounters(readyClient);
  startGiveawayScheduler(readyClient);
  startSupplyScheduler(readyClient);
  startBirthdays(readyClient);
  startSeasons(readyClient);
  startTaskReset(readyClient);
  startDerbyRegistration(readyClient);
  startDerbyHeaders(readyClient);
  for (const guild of readyClient.guilds.cache.values()) lockRegistrationsOnce(guild).catch((error) => console.error("Registration lock failed:", error.message));
  for (const guild of readyClient.guilds.cache.values()) lockHoodsOnce(guild).catch((error) => console.error("Hood access failed:", error.message));
  // New board items need emojis first; only then the one-off repost and reseed run (in this order).
  const derbyEmojis = syncDerbyEmojis(readyClient).catch((error) => console.error("Derby emoji sync failed:", error.message));
  // The pictures for the /request menus follow in the background; the menus work without them.
  derbyEmojis.then(() => syncItemEmojis(readyClient)).catch((error) => console.error("Item emoji sync failed:", error.message));
  derbyEmojis
    .then(() => repostBoardsOnce(readyClient))
    .catch((error) => console.error("Board repost failed:", error.message))
    .then(() => reseedOnce(readyClient))
    .catch((error) => console.error("Board reseed failed:", error.message))
    .then(() => Promise.all([...readyClient.guilds.cache.values()].map((guild) => copyBoardOnce(guild).then(() => switchBoardModeOnce(guild)))))
    .catch((error) => console.error("Board copy failed:", error.message))
    .then(async () => {
      // The thread and progress message of every tracked board exist (and are up to date) after each start.
      for (const { guildId, neighborhoodId } of allBoards()) {
        const neighborhood = getNeighborhood(guildId, neighborhoodId);
        const guild = readyClient.guilds.cache.get(guildId);
        if (guild && TRACKED_MODES.includes(neighborhood?.mode)) await updateProgressMessage(guild, neighborhood);
      }
    })
    .catch((error) => console.error("Progress message failed:", error.message));
  for (const guild of readyClient.guilds.cache.values()) openBoardChannelOnce(guild).catch((error) => console.error("Board access failed:", error.message));
  for (const guild of readyClient.guilds.cache.values()) addDefaultChannelsOnce(guild).catch((error) => console.error("Onboarding change failed:", error.message));
  for (const guild of readyClient.guilds.cache.values()) setTimeout(() => listNewMembersOnce(guild).catch((error) => console.error("New members failed:", error.message)), 20_000);
  copyTicketsChannelOnce(readyClient).catch((error) => console.error("Tickets copy failed:", error.message));
  refreshPanelOnce(readyClient).catch((error) => console.error("Panel refresh failed:", error.message));
  for (const guild of readyClient.guilds.cache.values()) openGroupTicketOnce(guild).catch((error) => console.error("Group ticket failed:", error.message));
  for (const guild of readyClient.guilds.cache.values()) previewRegistrationOnce(guild).catch((error) => console.error("Registration preview failed:", error.message));
  for (const guild of readyClient.guilds.cache.values()) createTeamOnce(guild).catch((error) => console.error("Team setup failed:", error.message));
  for (const guild of readyClient.guilds.cache.values()) dumpMessagesOnce(guild).catch((error) => console.error("Message dump failed:", error.message));
  for (const guild of readyClient.guilds.cache.values()) listChannelsOnce(guild).catch((error) => console.error("Channel list failed:", error.message));
  for (const guild of readyClient.guilds.cache.values()) checkMembersOnce(guild).catch((error) => console.error("Member check failed:", error.message));
  for (const guild of readyClient.guilds.cache.values()) changeChannelsOnce(guild).catch((error) => console.error("Channel change failed:", error.message));
  for (const guild of readyClient.guilds.cache.values()) createLeaderRolesOnce(guild).then(() => grantLeaderPermissionsOnce(guild)).catch((error) => console.error("Leader roles failed:", error.message));
  for (const guild of readyClient.guilds.cache.values()) setTimeout(() => mergeElderRolesOnce(guild).catch((error) => console.error("Elder merge failed:", error.message)), 60_000);
  sendDemoOnce(readyClient).catch((error) => console.error("Demo failed:", error.message));
  startDerbyViolations(readyClient);
  startFreebieReminder(readyClient);
  startBumpReminder(readyClient);
  startContestTimer(readyClient);
  keepBaskets();
  for (const guild of readyClient.guilds.cache.values()) {
    setupAcademy(guild).then(() => postAcademyOnce(guild)).catch((error) => console.error("Failed to set up the academy:", error.message));
  }
  for (const guild of readyClient.guilds.cache.values()) setupRequestForum(guild).catch((error) => console.error("Request forum setup failed:", error.message));
  for (const guild of readyClient.guilds.cache.values()) startWordChain(guild).catch((error) => console.error("Word chain start failed:", error.message));
  for (const guild of readyClient.guilds.cache.values()) setupRequestChat(guild).catch((error) => console.error("Request chat setup failed:", error.message));
  for (const guild of readyClient.guilds.cache.values()) {
    setupLevels(guild).catch((error) => console.error("Chat level setup failed:", error.message));
    setupLogForum(guild).catch((error) => console.error("Ticket log forum setup failed:", error.message));
    removeOldButtons(guild).catch((error) => console.error("Failed to remove the old ticket buttons:", error.message));
    startTicketBoard(guild);
    // Later than the other jobs that load all members, which Discord rate-limits.
    setTimeout(() => importOldLogs(readyClient, guild).catch((error) => console.error("Ticket log import stopped:", error.message)), 150_000);
  }
  for (const guild of readyClient.guilds.cache.values()) {
    addTagsOnce(guild).catch((error) => console.error("Failed to add the farm tags:", error.message));
  }
  startBunnyReminders(readyClient);
  setTimeout(() => postGiveawayOnce(readyClient).catch((error) => console.error("Failed to post the one-off giveaway:", error.message)), 15_000);
  for (const guild of readyClient.guilds.cache.values()) {
    setTimeout(() => sendWebhookOnce(guild).catch((error) => console.error("Failed to send the one-off webhook post:", error.message)), 20_000);
  }
  for (const guild of readyClient.guilds.cache.values()) {
    refreshTodo(guild).catch((error) => console.error("Failed to set up the to-do list:", error.message));
  }
  refreshBunnyTimePanel(readyClient).catch((error) => console.error("Failed to update the bunny time panel:", error.message));
  for (const guild of readyClient.guilds.cache.values()) {
    setupSuggestions(guild).catch((error) => console.error("Failed to set up suggestions:", error.message));
  }
  for (const guild of readyClient.guilds.cache.values()) {
    if (!guild.members.me?.permissions.has("ManageNicknames")) console.error("Missing the Manage Nicknames permission.");
  }
  for (const guild of readyClient.guilds.cache.values()) {
    setupStaffGuide(guild).catch((error) => console.error("Failed to set up the staff guide:", error.message));
    setupGiveawayLog(guild).catch((error) => console.error("Failed to set up the giveaway log:", error.message));
    setupStaffDuties(guild).catch((error) => console.error("Failed to set up the staff duties:", error.message));
  }
  for (const guild of readyClient.guilds.cache.values()) {
    ensureLeaveChannel(guild).catch((error) => console.error("Failed to set up the leave channel:", error.message));
  }
  for (const guild of readyClient.guilds.cache.values()) {
    const check = () => checkUnverified(guild).then(() => backfillUnverified(guild)).catch((error) => console.error("Unverified check failed:", error.message));
    // Later than the role counters: Discord rate-limits loading all members twice at once.
    setTimeout(check, 60 * 1000);
    setInterval(check, 10 * 60 * 1000 + 60 * 1000);
  }
  for (const guild of readyClient.guilds.cache.values()) {
    whitenZoneRoles(guild).catch((error) => console.error("Failed to recolour time zone roles:", error.message));
    whitenTopicRoles(guild).catch((error) => console.error("Failed to recolour notification roles:", error.message));
  }
  await recacheDerbyBoards(readyClient);
});

async function handleDerbyReactionChange(reaction, user) {
  if (user.id === reaction.client.user.id) return;

  try {
    if (reaction.partial) await reaction.fetch();
    if (!findByMessageId(reaction.message.id)) return;
    await refreshDerbyImage(reaction.message);
  } catch (error) {
    console.error("Failed to refresh derby board image:", error);
  }
}

// Cards and panels posted before the rename still carry the old "supplies:" prefix.
const LEGACY_PREFIXES = { supplies: "request", derbycheck: "questions" };
const commandNameOf = (customId) => {
  const [prefix] = customId.split(":");
  return LEGACY_PREFIXES[prefix] ?? prefix;
};

client.on(Events.MessageCreate, handleThreadsOnlyMessage);
client.on(Events.MessageCreate, handleBumpMessage);
client.on(Events.MessageCreate, handleTicketMessage);
client.on(Events.MessageCreate, handleLevelMessage);
client.on(Events.MessageCreate, handleRequestChatMessage);
client.on(Events.MessageCreate, handleWordChainMessage);
client.on(Events.MessageUpdate, (_old, message) => handleWordChainEdit(message));
client.on(Events.MessageDelete, handleWordChainDelete);
client.on(Events.GuildMemberRemove, handleWordChainLeave);
client.on(Events.ChannelUpdate, (_old, channel) => handleWordChainChannel(channel));
client.on(Events.GuildMemberAdd, handleLevelJoin);
client.on(Events.MessageUpdate, (_old, message) => handleBumpMessage(message));
client.on(Events.GuildMemberAdd, handleMemberJoin);
client.on(Events.GuildMemberAdd, addUnverified);
client.on(Events.GuildMemberRemove, handleMemberLeave);
client.on(Events.GuildMemberUpdate, (_old, member) => removeUnverified(member));
client.on(Events.MessageReactionAdd, handleDerbyReactionChange);
client.on(Events.MessageReactionRemove, (reaction, user) => {
  if (user.id !== reaction.client.user.id) clearProgress(reaction, user);
  return handleDerbyReactionChange(reaction, user);
});

async function replyWithError(interaction, content) {
  const payload = { content, flags: MessageFlags.Ephemeral };
  if (interaction.replied || interaction.deferred) {
    await interaction.followUp(payload);
  } else {
    await interaction.reply(payload);
  }
}

client.on(Events.InteractionCreate, async (interaction) => {
  if (interaction.isChatInputCommand() || interaction.isContextMenuCommand()) {
    const command = client.commands.get(interaction.commandName);
    if (!command) return;

    try {
      await command.execute(interaction);
    } catch (error) {
      console.error(error);
      await replyWithError(interaction, "Something went wrong while running this command.");
    }
    return;
  }

  if (interaction.isAutocomplete()) {
    const command = client.commands.get(interaction.commandName);
    if (!command?.autocomplete) return;

    try {
      await command.autocomplete(interaction);
    } catch (error) {
      console.error(error);
    }
    return;
  }

  if (interaction.isButton()) {
    const commandName = commandNameOf(interaction.customId);
    const command = client.commands.get(commandName);
    if (!command?.handleButton) return;

    try {
      await command.handleButton(interaction);
    } catch (error) {
      console.error(error);
      await replyWithError(interaction, "Something went wrong.");
    }
    return;
  }

  if (interaction.isStringSelectMenu() || interaction.isUserSelectMenu()) {
    const commandName = commandNameOf(interaction.customId);
    const command = client.commands.get(commandName);
    if (!command?.handleSelect) return;

    try {
      await command.handleSelect(interaction);
    } catch (error) {
      console.error(error);
      await replyWithError(interaction, "Something went wrong.");
    }
    return;
  }

  if (interaction.isModalSubmit()) {
    const commandName = commandNameOf(interaction.customId);
    const command = client.commands.get(commandName);
    if (!command?.handleModalSubmit) return;

    try {
      await command.handleModalSubmit(interaction);
    } catch (error) {
      console.error(error);
      await replyWithError(interaction, "Something went wrong.");
    }
  }
});

// --- Resilience: survive network/Internet outages and recover on its own ---------------------------------
// Stray promise errors are logged, not fatal. A real crash exits with 1 so Docker (restart: unless-stopped) starts a clean process.
process.on("unhandledRejection", (error) => console.error("Unhandled rejection:", error));
process.on("uncaughtException", (error) => {
  console.error("Uncaught exception, exiting so Docker restarts the bot:", error);
  process.exit(1);
});
client.on(Events.Error, (error) => console.error("Discord client error:", error.message));
client.on(Events.ShardDisconnect, (event, id) => console.warn(`Shard ${id} disconnected (code ${event.code}), discord.js will reconnect.`));
client.on(Events.ShardReconnecting, (id) => console.warn(`Shard ${id} reconnecting...`));
client.on(Events.ShardResume, (id) => console.log(`Shard ${id} resumed.`));

// Watchdog: discord.js reconnects by itself after short outages. If the connection is still not ready after
// MAX_OFFLINE_MS (e.g. the Internet was gone for a long time and the session is stuck), exit so Docker restarts the bot.
const MAX_OFFLINE_MS = 10 * 60 * 1000;
let offlineSince = null;
setInterval(() => {
  if (client.ws.status === Status.Ready) {
    if (offlineSince) console.log(`Discord connection is back after ${Math.round((Date.now() - offlineSince) / 1000)}s.`);
    offlineSince = null;
    return;
  }
  offlineSince ??= Date.now();
  if (Date.now() - offlineSince > MAX_OFFLINE_MS) {
    console.error("Discord connection has been down for more than 10 minutes, exiting so Docker restarts the bot.");
    process.exit(1);
  }
}, 30_000).unref();

// If the first login fails (e.g. no Internet right after a power cut), exit so Docker retries with its own backoff.
client.login(process.env.DISCORD_TOKEN).catch((error) => {
  console.error("Discord login failed, exiting so Docker retries:", error.message);
  process.exit(1);
});
