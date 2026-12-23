import crypto from "node:crypto";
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
} from "discord.js";
import {
  loadContest, saveContest, openContest, addEntry, approvedList, setEntryStatus, statusOfEntry, startVoting, castVote, closeVoting, statusOf, imageDir, imagePath,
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
      .addChannelOption((o) => o.setName("log_channel").setDescription("Private staff channel for entry review (default: this channel)").addChannelTypes(ChannelType.GuildText))
      .addBooleanOption((o) => o.setName("force").setDescription("Start a new contest even if one is in progress (wipes entries)"))
      .addBooleanOption((o) => o.setName("repost").setDescription("Only post the announcement (with the entry button) again; keeps entries"))
  )
  .addSubcommand((sub) => sub.setName("vote").setDescription("Staff: close entries and post all approved entries anonymously for voting here"))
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
// Public files get a neutral name so nothing about the owner can leak through the attachment URL.
const publicFileOf = (entry) => ({ attachment: imagePath(entry.file), name: `entry-${entry.no}${path.extname(entry.file)}` });

const CONTEST_RED = 0xc8102e; // festive red
const STATUS_COLOR = { pending: CONTEST_RED, approved: 0x57f287, rejected: 0xed4245 };
const STATUS_LABEL = { pending: "Waiting for review", approved: "Approved", rejected: "Rejected" };

// Private staff review card (log channel). Mentions the member, so it must never go to a public channel.
export function reviewCard(entry, { replaced = false, image } = {}) {
  const status = statusOfEntry(entry);
  const embed = new EmbedBuilder()
    .setColor(STATUS_COLOR[status])
    .setTitle(`Entry #${entry.no}${replaced ? " (replaced)" : ""} · ${STATUS_LABEL[status]}`)
    .setDescription(`<@${entry.userId}>`)
    .setImage(image ?? `attachment://${entry.file}`)
    .setTimestamp(entry.at);
  const done = status === "rejected";
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`contest:approve:${entry.no}`).setLabel("Approve").setStyle(ButtonStyle.Success).setDisabled(done || status === "approved"),
    new ButtonBuilder().setCustomId(`contest:reject:${entry.no}`).setLabel("Reject").setStyle(ButtonStyle.Danger).setDisabled(done),
    new ButtonBuilder().setCustomId(`contest:replace:${entry.no}`).setLabel("Replace picture").setStyle(ButtonStyle.Secondary).setDisabled(done)
  );
  return { embeds: [embed], components: [row], allowedMentions: NO_PINGS };
}

// Public voting card: only "Entry #N", the picture and the Vote button. No owner, no caption.
export function publicCard(entry) {
  const embed = new EmbedBuilder().setColor(CONTEST_RED).setTitle(`Entry #${entry.no}`).setImage(`attachment://entry-${entry.no}${path.extname(entry.file)}`);
  const row = new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(`contest:vote:${entry.no}`).setLabel("Vote").setEmoji("🗳️").setStyle(ButtonStyle.Success));
  return { embeds: [embed], files: [publicFileOf(entry)], components: [row] };
}

async function downloadPicture(picture) {
  const ext = EXTENSIONS[picture.contentType?.split(";")[0]];
  if (!ext) return { error: "Please upload a PNG, JPG, WEBP or GIF image." };
  if (picture.size > MAX_BYTES) return { error: "That picture is too big (max 10 MB)." };
  try {
    const res = await fetch(picture.url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return { ext, buffer: Buffer.from(await res.arrayBuffer()) };
  } catch {
    return { error: "I couldn't download that picture. Please try again." };
  }
}

const newFileName = (ext) => `${crypto.randomBytes(8).toString("hex")}.${ext}`;

// Shared entry logic for the modal submit. Takes the uploaded attachment; the interaction must be unreplied.
async function enterContest(interaction, picture) {
  const state = loadContest();
  if (state.phase !== "entries") return reply(interaction, "Entries are not open right now.");
  if (!EXTENSIONS[picture.contentType?.split(";")[0]]) return reply(interaction, "Please upload a PNG, JPG, WEBP or GIF image.");
  if (picture.size > MAX_BYTES) return reply(interaction, "That picture is too big (max 10 MB).");
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const got = await downloadPicture(picture);
  if (got.error) return interaction.editReply(got.error);
  const fresh = loadContest();
  const file = newFileName(got.ext);
  const result = addEntry(fresh, { userId: interaction.user.id, file });
  if (result.error) return interaction.editReply(result.error);
  fs.mkdirSync(imageDir, { recursive: true });
  fs.writeFileSync(imagePath(file), got.buffer);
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
    const msg = await send(interaction.guild, logChannel, { ...reviewCard(entry, { replaced: Boolean(previous) }), files: [fileOf(entry)] });
    entry.logMsgId = msg.id;
  } catch (error) {
    console.error("Contest review post failed:", error.message);
  }
  saveContest(fresh);
  return interaction.editReply(`Your entry is saved as **Entry #${entry.no}**. Staff will check it before it appears in the voting. You can press the button again to replace it until entries close.`);
}

export function entryModal() {
  return new ModalBuilder()
    .setCustomId("contest:entry")
    .setTitle("Festive Farm Contest")
    .addLabelComponents(
      new LabelBuilder()
        .setLabel("Screenshot of your submitted design")
        .setDescription("Must show the SUBMITTED festive farm design, not the design phase. One image.")
        .setFileUploadComponent(new FileUploadBuilder().setCustomId("picture").setMinValues(1).setMaxValues(1).setRequired(true))
    );
}

export function replaceModal(no) {
  return new ModalBuilder()
    .setCustomId(`contest:replaced:${no}`)
    .setTitle(`Replace picture of Entry #${no}`)
    .addLabelComponents(
      new LabelBuilder()
        .setLabel("Cropped / edited picture")
        .setDescription("Replaces the stored image. The entry goes back to waiting for review until you press Approve.")
        .setFileUploadComponent(new FileUploadBuilder().setCustomId("picture").setMinValues(1).setMaxValues(1).setRequired(true))
    );
}

// Baptiste is the French photographer who runs the Design Festival in Hay Day, so he talks like one.
// His hello is sent as a normal message just before the card with the entry button.
export const WELCOME = [
  "📸 *Click! Click!* Ooh là là, nobody move! The light is PERFECT!",
  "",
  "Bonjour, bunnies! I am **Baptiste**, photographer, artiste, and a man with very strong opinions about fairy lights. I have wandered through a thousand farms with my camera, and now I want to see **YOURS**!",
  "",
  "Snow! Sparkle! A pig in a scarf! Give me drama! Make my camera faint!",
  "",
  "🎄 **Enter** your festive farm below",
  "❤️ **Vote** for your favourite when the gallery opens",
  "",
  "Who will be the star of my gallery? Bonne chance, mes petits lapins! 🐇",
].join("\n");

export const VOTE_WELCOME = [
  "📸 Mesdames, messieurs, bunnies... **the gallery is OPEN!**",
  "",
  "I have seen every farm. I gasped. I wept. I dropped a croissant. But I cannot choose, so **you** must do it for me!",
  "",
  "Take a stroll, find the farm that steals your heart, and press **Vote**! ❤️",
].join("\n");

export const announce = async (guild, channel) => {
  await send(guild, channel, { content: WELCOME });
  return send(guild, channel, announcement());
};

export const announcement = () => ({
  embeds: [
    new EmbedBuilder()
      .setColor(CONTEST_RED)
      .setTitle("🎄 Festive Farm Contest")
      .setDescription(
        [
          "**1. Snap it.** Take a screenshot of your **submitted** festive farm design. Screenshots from the design phase don't count.",
          "**2. Send it.** Press **Submit entry** below and upload it.",
          "**3. Wait for the big reveal.** Staff check every entry, then it joins the gallery **anonymously**. No names, only art!",
          "**4. Vote.** Votes are secret, and the winner is revealed at the end.",
          "",
          "One entry per member. Found a better angle? Press the button again to swap your picture until entries close.",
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
      await announce(interaction.guild, interaction.channel);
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
    await announce(interaction.guild, interaction.channel);
    saveContest(result.state);
    return interaction.editReply(`Contest opened. Entries are reviewed in <#${result.state.logChannelId}>, so make sure it is a private staff channel.`);
  }

  if (sub === "vote") {
    const result = startVoting(state, interaction.channelId);
    if (result.error) return reply(interaction, result.error);
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    saveContest(state);
    await send(interaction.guild, interaction.channel, {
      content: VOTE_WELCOME,
      embeds: [new EmbedBuilder().setColor(CONTEST_RED).setTitle("🗳️ Voting is open!").setDescription("Press **Vote** under your favourite. One vote per member (you can change it until voting closes). You can't vote for your own entry. Votes are anonymous and counts stay hidden until the end.")],
    });
    for (const entry of approvedList(state)) {
      const msg = await send(interaction.guild, interaction.channel, publicCard(entry));
      entry.cardMsgId = msg.id;
    }
    saveContest(state);
    const waiting = result.pending;
    return interaction.editReply(`Voting started with ${approvedList(state).length} entries.${waiting ? ` ${waiting} ${waiting === 1 ? "entry is" : "entries are"} still waiting for review and ${waiting === 1 ? "was" : "were"} not posted.` : ""}`);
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
    const embed = new EmbedBuilder().setColor(CONTEST_RED).setTitle("🏆 Festive Farm Contest: the winner!");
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

const deny = (interaction) => reply(interaction, "Only staff can review entries.");

export async function handleButton(interaction) {
  const [, action, noText] = interaction.customId.split(":");
  if (action === "enter") {
    if (loadContest().phase !== "entries") return reply(interaction, "Entries are not open right now.");
    return interaction.showModal(entryModal());
  }
  if (action === "approve" || action === "reject" || action === "replace") {
    if (!isStaff(interaction)) return deny(interaction);
    const state = loadContest();
    if (action === "replace") {
      if (state.phase !== "entries" || !state.entries[noText]) return reply(interaction, "Entries are closed or this entry no longer exists.");
      return interaction.showModal(replaceModal(noText));
    }
    const result = setEntryStatus(state, noText, action === "approve" ? "approved" : "rejected");
    if (result.error) return reply(interaction, result.error);
    saveContest(state);
    const card = reviewCard(result.entry, { image: interaction.message.embeds[0]?.image?.url });
    delete card.allowedMentions;
    return interaction.update({ embeds: card.embeds, components: card.components, allowedMentions: NO_PINGS });
  }
  if (action !== "vote") return;
  const state = loadContest();
  const result = castVote(state, interaction.user.id, noText);
  if (result.error) return reply(interaction, result.error);
  saveContest(state);
  return reply(interaction, "Your vote is saved (you can change it until voting closes).");
}

async function replacePicture(interaction, noText) {
  if (!isStaff(interaction)) return deny(interaction);
  const state = loadContest();
  const entry = state.entries[noText];
  if (state.phase !== "entries" || !entry) return reply(interaction, "Entries are closed or this entry no longer exists.");
  const picture = interaction.fields.getUploadedFiles("picture", true).first();
  if (!EXTENSIONS[picture.contentType?.split(";")[0]]) return reply(interaction, "Please upload a PNG, JPG, WEBP or GIF image.");
  if (picture.size > MAX_BYTES) return reply(interaction, "That picture is too big (max 10 MB).");
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const got = await downloadPicture(picture);
  if (got.error) return interaction.editReply(got.error);
  const fresh = loadContest();
  const current = fresh.entries[noText];
  if (!current) return interaction.editReply("This entry no longer exists.");
  const oldFile = current.file;
  current.file = newFileName(got.ext);
  current.status = "pending";
  fs.mkdirSync(imageDir, { recursive: true });
  fs.writeFileSync(imagePath(current.file), got.buffer);
  saveContest(fresh);
  fs.rmSync(imagePath(oldFile), { force: true });
  try {
    const logChannel = interaction.guild.channels.cache.get(fresh.logChannelId) ?? interaction.channel;
    const { hook } = await baptiste(interaction.guild, logChannel);
    const card = reviewCard(current);
    await hook.editMessage(current.logMsgId, { ...card, attachments: [], files: [fileOf(current)] });
  } catch (error) {
    console.error("Contest review card update failed:", error.message);
    return interaction.editReply("The picture is replaced, but I couldn't update the review card.");
  }
  return interaction.editReply(`Picture of Entry #${current.no} replaced. It is waiting for review again: press Approve when it looks right.`);
}

export async function handleModalSubmit(interaction) {
  const [, action, noText] = interaction.customId.split(":");
  if (action === "replaced") return replacePicture(interaction, noText);
  if (interaction.customId !== "contest:entry") return;
  const picture = interaction.fields.getUploadedFiles("picture", true).first();
  return enterContest(interaction, picture);
}
