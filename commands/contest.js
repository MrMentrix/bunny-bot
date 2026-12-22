import fs from "node:fs";
import path from "node:path";
import {
  SlashCommandBuilder,
  PermissionFlagsBits,
  MessageFlags,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  ModalBuilder,
  LabelBuilder,
  FileUploadBuilder,
  TextInputBuilder,
  TextInputStyle,
} from "discord.js";
import { PANEL_COLOR } from "../config/theme.js";
import {
  loadContest, saveContest, openContest, addEntry, entryList, startVoting, castVote, closeVoting, statusOf, imageDir, imagePath,
} from "../utils/contestStore.js";

const NO_PINGS = { parse: [] };
const MAX_BYTES = 10 * 1024 * 1024;
const EXTENSIONS = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif" };
const HOOK_NAME = "Baptiste";

export const data = new SlashCommandBuilder()
  .setName("contest")
  .setDescription("Festive Farm Contest")
  .addSubcommand((sub) =>
    sub
      .setName("open")
      .setDescription("Staff: open entries in this channel")
      .addChannelOption((o) => o.setName("log_channel").setDescription("Where the owner log goes (default: this channel)").addChannelTypes(ChannelType.GuildText))
      .addBooleanOption((o) => o.setName("force").setDescription("Start a new contest even if one is in progress (wipes entries)"))
      .addBooleanOption((o) => o.setName("repost").setDescription("Only post the announcement (with the entry button) again; keeps entries"))
  )
  .addSubcommand((sub) => sub.setName("vote").setDescription("Staff: close entries and post all entries anonymously for voting here"))
  .addSubcommand((sub) => sub.setName("close").setDescription("Staff: end voting and reveal the winner here"))
  .addSubcommand((sub) => sub.setName("status").setDescription("Staff: phase, entries and votes so far"));

const reply = (interaction, content) => interaction.reply({ content, flags: MessageFlags.Ephemeral, allowedMentions: NO_PINGS });
const isStaff = (interaction) => interaction.memberPermissions?.has(PermissionFlagsBits.ManageMessages);

// Baptiste: the bot's own webhook in the target channel, dressed like the "Baptiste" webhook (name and avatar).
async function baptiste(guild, channel) {
  const hooks = await guild.fetchWebhooks();
  const style = hooks.find((h) => h.name.toLowerCase() === HOOK_NAME.toLowerCase());
  const own = (h) => h.owner?.id === guild.client.user.id;
  const hook =
    hooks.find((h) => h.channelId === channel.id && h.name.toLowerCase() === HOOK_NAME.toLowerCase() && own(h)) ??
    hooks.find((h) => h.channelId === channel.id && own(h)) ??
    (await channel.createWebhook({ name: HOOK_NAME }));
  return { hook, as: { username: HOOK_NAME, avatarURL: style?.avatarURL({ size: 256 }) ?? undefined } };
}

const send = async (guild, channel, payload) => {
  const { hook, as } = await baptiste(guild, channel);
  return hook.send({ ...as, allowedMentions: NO_PINGS, ...payload });
};

const fileOf = (entry) => ({ attachment: imagePath(entry.file), name: entry.file });

// Shared entry logic for the modal submit. Takes the uploaded attachment and the caption; the interaction must be unreplied.
async function enterContest(interaction, picture, caption) {
  const state = loadContest();
  if (state.phase !== "entries") return reply(interaction, "Entries are not open right now.");
  const ext = EXTENSIONS[picture.contentType?.split(";")[0]];
  if (!ext) return reply(interaction, "Please upload a PNG, JPG, WEBP or GIF image.");
  if (picture.size > MAX_BYTES) return reply(interaction, "That picture is too big (max 10 MB).");
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  let buffer;
  try {
    const res = await fetch(picture.url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    buffer = Buffer.from(await res.arrayBuffer());
  } catch {
    return interaction.editReply("I couldn't download that picture. Please try again.");
  }
  const fresh = loadContest();
  const file = `${interaction.user.id}-${Date.now()}.${ext}`;
  const result = addEntry(fresh, { userId: interaction.user.id, file, caption: caption ?? "" });
  if (result.error) return interaction.editReply(result.error);
  fs.mkdirSync(imageDir, { recursive: true });
  fs.writeFileSync(imagePath(file), buffer);
  const { entry, previous } = result;
  const logChannel = interaction.guild.channels.cache.get(fresh.logChannelId) ?? interaction.channel;
  if (previous) {
    try {
      const { hook } = await baptiste(interaction.guild, logChannel);
      if (previous.logMsgId) await hook.deleteMessage(previous.logMsgId);
    } catch {}
    fs.rmSync(imagePath(previous.file), { force: true });
  }
  try {
    const embed = new EmbedBuilder()
      .setColor(PANEL_COLOR)
      .setTitle(`Entry #${entry.no}${previous ? " (replaced)" : ""}`)
      .setDescription(`<@${entry.userId}>${entry.caption ? `\n${entry.caption}` : ""}`)
      .setImage(`attachment://${entry.file}`)
      .setTimestamp(entry.at);
    const msg = await send(interaction.guild, logChannel, { embeds: [embed], files: [fileOf(entry)] });
    entry.logMsgId = msg.id;
  } catch (error) {
    console.error("Contest log post failed:", error.message);
  }
  saveContest(fresh);
  return interaction.editReply(`Your entry is saved as **Entry #${entry.no}**. You can press the button again to replace it until entries close.`);
}

export function entryModal() {
  return new ModalBuilder()
    .setCustomId("contest:entry")
    .setTitle("Festive Farm Contest")
    .addLabelComponents(
      new LabelBuilder()
        .setLabel("Screenshot of your submitted design")
        .setDescription("Must show the SUBMITTED festive farm design, not the design phase. One image.")
        .setFileUploadComponent(new FileUploadBuilder().setCustomId("picture").setMinValues(1).setMaxValues(1).setRequired(true)),
      new LabelBuilder()
        .setLabel("Caption (optional)")
        .setTextInputComponent(new TextInputBuilder().setCustomId("caption").setStyle(TextInputStyle.Short).setMaxLength(200).setRequired(false))
    );
}

export const announcement = () => ({
  embeds: [
    new EmbedBuilder()
      .setColor(PANEL_COLOR)
      .setTitle("🎄 Festive Farm Contest")
      .setDescription(
        [
          "Show us your festive farm! Entries are shown **anonymously** and everyone votes for their favourite.",
          "",
          "**How to enter:** press **Submit entry** below and upload your picture (add a caption if you like).",
          "Submit a screenshot of your **submitted** festive farm design. Screenshots taken during the design phase will not count.",
          "",
          "One entry per member. Press the button again to replace yours until entries close. Votes are secret and the winner is revealed when voting ends.",
        ].join("\n")
      ),
  ],
  components: [
    new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId("contest:enter").setLabel("Submit entry").setEmoji("📸").setStyle(ButtonStyle.Primary)),
  ],
});

export async function execute(interaction) {
  const sub = interaction.options.getSubcommand();
  if (!isStaff(interaction)) return reply(interaction, "Only staff can do that.");
  const state = loadContest();

  if (sub === "status") {
    const s = statusOf(state);
    return reply(interaction, `Phase: **${s.phase}** · entries: **${s.entries}** · members who voted: **${s.votes}**`);
  }

  if (sub === "open") {
    if (interaction.options.getBoolean("repost") ?? false) {
      if (state.phase !== "entries") return reply(interaction, "Entries are not open, so there is nothing to re-post. Use /contest open without repost.");
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      await send(interaction.guild, interaction.channel, announcement());
      return interaction.editReply("Announcement posted again with the entry button. Existing entries are kept.");
    }
    const result = openContest(state, {
      entryChannelId: interaction.channelId,
      logChannelId: interaction.options.getChannel("log_channel")?.id ?? interaction.channelId,
      force: interaction.options.getBoolean("force") ?? false,
    });
    if (result.error) return reply(interaction, result.error);
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    fs.rmSync(imageDir, { recursive: true, force: true });
    await send(interaction.guild, interaction.channel, announcement());
    saveContest(result.state);
    return interaction.editReply("Contest opened. Owner log goes to " + `<#${result.state.logChannelId}>.`);
  }

  if (sub === "vote") {
    const result = startVoting(state, interaction.channelId);
    if (result.error) return reply(interaction, result.error);
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    saveContest(state);
    await send(interaction.guild, interaction.channel, {
      embeds: [new EmbedBuilder().setColor(PANEL_COLOR).setTitle("🗳️ Voting is open!").setDescription("Press **Vote** under your favourite. One vote per member (you can change it until voting closes). You can't vote for your own entry. Votes are anonymous and counts stay hidden until the end.")],
    });
    for (const entry of entryList(state)) {
      const embed = new EmbedBuilder().setColor(PANEL_COLOR).setTitle(`Entry #${entry.no}`).setImage(`attachment://${entry.file}`);
      if (entry.caption) embed.setDescription(entry.caption);
      const row = new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(`contest:vote:${entry.no}`).setLabel("Vote").setEmoji("🗳️").setStyle(ButtonStyle.Success));
      const msg = await send(interaction.guild, interaction.channel, { embeds: [embed], files: [fileOf(entry)], components: [row] });
      entry.cardMsgId = msg.id;
    }
    saveContest(state);
    return interaction.editReply(`Voting started with ${entryList(state).length} entries.`);
  }

  if (sub === "close") {
    const result = closeVoting(state);
    if (result.error) return reply(interaction, result.error);
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    saveContest(state);
    const { rows, winners, top } = result.result;
    const channel = interaction.guild.channels.cache.get(state.voteChannelId) ?? interaction.channel;
    // Take the vote buttons off the cards (best effort).
    try {
      const { hook } = await baptiste(interaction.guild, channel);
      for (const e of rows) if (e.cardMsgId) await hook.editMessage(e.cardMsgId, { components: [] }).catch(() => {});
    } catch {}
    const medals = ["🥇", "🥈", "🥉"];
    const lines = top.map((r) => `${medals[r.rank - 1]} **Entry #${r.no}** by <@${r.userId}> · ${r.votes} vote${r.votes === 1 ? "" : "s"}`);
    const embed = new EmbedBuilder().setColor(PANEL_COLOR).setTitle("🏆 Festive Farm Contest: the winner!");
    let content;
    const payload = { embeds: [embed], allowedMentions: NO_PINGS };
    if (!winners.length) {
      embed.setDescription("Nobody voted this time, so there is no winner.");
    } else {
      const names = winners.map((w) => `<@${w.userId}>`).join(" and ");
      embed.setDescription(`${winners.length > 1 ? "It's a tie! Winners" : "Winner"}: ${names}\n\n${lines.join("\n")}`);
      embed.setImage(`attachment://${winners[0].file}`);
      payload.files = winners.slice(0, 1).map(fileOf);
      content = `Congratulations ${names}!`;
      payload.allowedMentions = { users: winners.map((w) => w.userId) };
    }
    if (content) payload.content = content;
    await send(interaction.guild, channel, payload);
    return interaction.editReply("Voting closed and the result is posted.");
  }
}

export async function handleButton(interaction) {
  const [, action, noText] = interaction.customId.split(":");
  if (action === "enter") {
    if (loadContest().phase !== "entries") return reply(interaction, "Entries are not open right now.");
    return interaction.showModal(entryModal());
  }
  if (action !== "vote") return;
  const state = loadContest();
  const result = castVote(state, interaction.user.id, noText);
  if (result.error) return reply(interaction, result.error);
  saveContest(state);
  return reply(interaction, "Your vote is saved (you can change it until voting closes).");
}

export async function handleModalSubmit(interaction) {
  if (interaction.customId !== "contest:entry") return;
  const picture = interaction.fields.getUploadedFiles("picture", true).first();
  const caption = interaction.fields.getTextInputValue("caption").trim();
  return enterContest(interaction, picture, caption);
}
