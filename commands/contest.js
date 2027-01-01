import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  SlashCommandBuilder,
  PermissionFlagsBits,
  MessageFlags,
  EmbedBuilder,
  escapeMarkdown,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  ModalBuilder,
  LabelBuilder,
  FileUploadBuilder,
} from "discord.js";
import {
  loadContest, saveContest, openContest, addEntry, approvedList, setEntryStatus, approvePhoto, useCrop, photosOf, allFilesOf, notYetOpen, parseCountdown, inRound, entriesOver, pendingCount, statusOfEntry, startVoting, shownNo, galleryList, castVote, closeVoting, statusOf, imageDir, imagePath,
} from "../utils/contestStore.js";

const NO_PINGS = { parse: [] };
const MAX_BYTES = 10 * 1024 * 1024;
const MAX_PHOTOS = 3;
const MAX_MESSAGE_BYTES = 20 * 1024 * 1024; // more than this in one message is sent photo by photo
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
      .addStringOption((o) => o.setName("opens_in").setDescription("Announce now, accept entries later: time left in the game, e.g. 4d 3h 6m"))
      .addStringOption((o) => o.setName("closes_in").setDescription("Entries close by themselves after this time, e.g. 4d 3h 6m"))
      .addBooleanOption((o) => o.setName("force").setDescription("Start a new contest even if one is in progress (wipes entries)"))
      .addBooleanOption((o) => o.setName("repost").setDescription("Only post the announcement (with the entry button) again; keeps entries"))
  )
  .addSubcommand((sub) => sub.setName("vote").setDescription("Staff: close entries and post all approved entries anonymously for voting here"))
  .addSubcommand((sub) =>
    sub
      .setName("close")
      .setDescription("Staff: end voting and reveal the winner (a tie starts a revote)")
      .addBooleanOption((o) => o.setName("show_votes").setDescription("Post the number of votes too (default: no, only you see them)"))
      .addBooleanOption((o) => o.setName("share").setDescription("Tie: let them all win instead of a revote"))
  )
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
const rawFile = (file) => ({ attachment: imagePath(file), name: file });
// Public files get a neutral name so nothing about the owner can leak through the attachment URL.
const publicFileOf = (entry) => ({ attachment: imagePath(entry.file), name: `farm-${shownNo(entry)}${path.extname(entry.file)}` });

const CONTEST_RED = 0xc8102e; // festive red
const STATUS_COLOR = { pending: CONTEST_RED, approved: 0x57f287, rejected: 0xed4245 };
const STATUS_LABEL = { pending: "Waiting for review", approved: "Approved", rejected: "Rejected" };

// The name as text: Discord shows only numbers for a mention when the app hasn't loaded that member yet.
const whoOf = (entry) => (entry.name ? `**${escapeMarkdown(entry.name)}**${entry.username ? ` (${escapeMarkdown(entry.username)})` : ""}` : `<@${entry.userId}>`);

// Private staff review card (log channel). Mentions the member, so it must never go to a public channel.
// With several photos there is one Approve button per photo. entry.split: the photos are separate messages (too big for one).
export function reviewCard(entry, { replaced = false } = {}) {
  const status = statusOfEntry(entry);
  const photos = photosOf(entry);
  const several = photos.length > 1;
  const used = (file) => status === "approved" && entry.file === file;
  const main = new EmbedBuilder()
    .setColor(STATUS_COLOR[status])
    .setTitle(`Entry #${entry.no}${replaced ? " (replaced)" : ""} · ${STATUS_LABEL[status]}`)
    .setDescription(`${whoOf(entry)}${entry.name ? `\n<@${entry.userId}>` : ""}${several && status === "pending" ? `\n${photos.length} photos: approve the right one, or upload a cropped picture.` : ""}`)
    .setTimestamp(entry.at);
  const embeds = [main];
  const shown = [...(entry.crop ? [[entry.crop, "Cropped picture"]] : []), ...(entry.split ? [] : photos.map((file, i) => [file, several ? `Photo ${i + 1}` : "Original"]))];
  if (shown.length === 1) main.setImage(`attachment://${shown[0][0]}`);
  else for (const [file, title] of shown) embeds.push(new EmbedBuilder().setColor(STATUS_COLOR[used(file) ? "approved" : "pending"]).setTitle(`${title}${used(file) ? " ✅ used" : ""}`).setImage(`attachment://${file}`));
  const done = status === "rejected";
  const approve = photos.map((file, i) =>
    new ButtonBuilder().setCustomId(`contest:approve:${entry.no}:${i}`).setLabel(several ? `Approve photo ${i + 1}` : entry.crop ? "Use original" : "Approve").setStyle(ButtonStyle.Success).setDisabled(done || used(file))
  );
  const rest = [
    new ButtonBuilder().setCustomId(`contest:replace:${entry.no}`).setLabel("Upload cropped picture").setEmoji("✂️").setStyle(ButtonStyle.Secondary).setDisabled(done),
    new ButtonBuilder().setCustomId(`contest:reject:${entry.no}`).setLabel("Reject").setStyle(ButtonStyle.Danger).setDisabled(done),
  ];
  const rows = several ? [approve, rest] : [[...approve, ...rest]];
  return { embeds, components: rows.map((r) => new ActionRowBuilder().addComponents(...r)), allowedMentions: NO_PINGS };
}

const bytesOf = (files) => files.reduce((sum, file) => sum + fs.statSync(imagePath(file)).size, 0);

// The card after a crop: every picture is uploaded again (Discord drops pictures that are only in embeds otherwise).
// Too big together: the card shows only the cropped one.
export function cropUpdate(entry) {
  if (!entry.split && bytesOf(allFilesOf(entry)) > MAX_MESSAGE_BYTES) entry.split = true;
  const files = entry.split ? [entry.crop] : allFilesOf(entry);
  return { ...reviewCard(entry), attachments: [], files: files.map(rawFile) };
}

// Posts the review card with all photos; photos that are too big together follow one by one.
export async function postReview(guild, channel, entry, replaced = false) {
  const photos = photosOf(entry);
  if (photos.length === 1 || bytesOf(photos) <= MAX_MESSAGE_BYTES) {
    try {
      const msg = await send(guild, channel, { ...reviewCard(entry, { replaced }), files: photos.map(rawFile) });
      return { logMsgId: msg.id };
    } catch (error) {
      if (photos.length === 1) throw error;
      console.error("Contest review post failed, sending the photos one by one:", error.message);
    }
  }
  const msg = await send(guild, channel, reviewCard({ ...entry, split: true }, { replaced }));
  const extraMsgIds = [];
  for (const [i, file] of photos.entries()) extraMsgIds.push((await send(guild, channel, { content: `Entry #${entry.no}, photo ${i + 1}`, files: [rawFile(file)] })).id);
  return { logMsgId: msg.id, split: true, extraMsgIds };
}

// Public voting card: only "Farm #N" (the mixed number), the picture and the Vote button. No owner, no caption.
export function publicCard(entry) {
  const embed = new EmbedBuilder().setColor(CONTEST_RED).setTitle(`Farm #${shownNo(entry)}`).setImage(`attachment://farm-${shownNo(entry)}${path.extname(entry.file)}`);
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

// Entry logic for the modal submit. Takes the uploaded attachments; the interaction must be unreplied.
async function enterContest(interaction, pictures) {
  if (loadContest().phase !== "entries") return reply(interaction, "Entries are not open right now.");
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const got = await Promise.all(pictures.slice(0, MAX_PHOTOS).map(downloadPicture));
  const bad = got.find((g) => g.error);
  if (bad) return interaction.editReply(bad.error);
  const state = loadContest();
  const files = got.map((g) => newFileName(g.ext));
  const result = addEntry(state, { userId: interaction.user.id, files });
  if (result.error) return interaction.editReply(result.error);
  const { entry, previous } = result;
  Object.assign(entry, { name: interaction.member?.displayName ?? interaction.user.displayName, username: interaction.user.username });
  fs.mkdirSync(imageDir, { recursive: true });
  files.forEach((file, i) => fs.writeFileSync(imagePath(file), got[i].buffer));
  saveContest(state); // before anything slow, so entries sent at the same time never overwrite each other
  const logChannel = interaction.guild.channels.cache.get(state.logChannelId) ?? interaction.channel;
  if (previous) {
    try {
      const { hook } = await baptiste(interaction.guild, logChannel);
      for (const id of [previous.logMsgId, ...(previous.extraMsgIds ?? [])].filter(Boolean)) await hook.deleteMessage(id).catch(() => {});
    } catch {}
    for (const file of allFilesOf(previous)) fs.rmSync(imagePath(file), { force: true });
  }
  try {
    const posted = await postReview(interaction.guild, logChannel, entry, Boolean(previous));
    const fresh = loadContest();
    if (fresh.entries[entry.no]?.at === entry.at) {
      Object.assign(fresh.entries[entry.no], posted);
      saveContest(fresh);
    }
  } catch (error) {
    console.error("Contest review post failed:", error.message);
  }
  return interaction.editReply(
    `**Your entry is in!** 📸${files.length > 1 ? ` You sent ${files.length} photos, so we'll pick the right one for you.` : ""} Staff will check it before it appears in the voting. You can press the button again to replace it until entries close.`
  );
}

export function entryModal() {
  return new ModalBuilder()
    .setCustomId("contest:entry")
    .setTitle("Festive Farm Contest")
    .addLabelComponents(
      new LabelBuilder()
        .setLabel("Screenshots of your SUBMITTED design")
        .setDescription(`Not sure which screen in the game to use? Send up to ${MAX_PHOTOS} and we'll pick the right one.`)
        .setFileUploadComponent(new FileUploadBuilder().setCustomId("picture").setMinValues(1).setMaxValues(MAX_PHOTOS).setRequired(true))
    );
}

export function replaceModal(no) {
  return new ModalBuilder()
    .setCustomId(`contest:replaced:${no}`)
    .setTitle(`Cropped picture for Entry #${no}`)
    .addLabelComponents(
      new LabelBuilder()
        .setLabel("Cropped / edited picture")
        .setDescription("This one is used in the voting and counts as approved. The original photos stay on the card.")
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
  "🏆 **Win** a whole **BEM set** (89 barn expansion materials) if your farm gets the most votes!",
  "",
  "Who will be the star of my gallery? Bonne chance, mes petits lapins! 🐇",
].join("\n");

export const VOTE_WELCOME = [
  "📸 Mesdames, messieurs, bunnies... **the gallery is OPEN!**",
  "",
  "I have seen every farm. I gasped. I wept. I dropped a croissant. But I cannot choose, so **you** must do it for me!",
  "",
  "Take a stroll, find the farm that steals your heart, and press **Vote**! ❤️ The farm with the most votes wins a **BEM set**! 🏆",
  "",
  "And no, you cannot vote for your own farm. I will know. I *always* know. 👀",
].join("\n");

export const announce = async (guild, channel, times = {}) => {
  await send(guild, channel, { content: WELCOME });
  return send(guild, channel, announcement(times));
};

const stamp = (ms, style) => `<t:${Math.floor(ms / 1000)}:${style}>`;

export const announcement = ({ opensAt = null, closesAt = null } = {}) => ({
  embeds: [
    new EmbedBuilder()
      .setColor(CONTEST_RED)
      .setTitle("🎄 Festive Farm Contest")
      .setDescription(
        [
          ...(opensAt
            ? [`⏳ **Entries open ${stamp(opensAt, "R")}** (${stamp(opensAt, "f")}), when the design phase in the game ends. Until then: decorate, decorate, decorate!`, ""]
            : []),
          ...(closesAt ? [`⏳ **Last chance to enter: ${stamp(closesAt, "R")}** (${stamp(closesAt, "f")})`, ""] : []),
          "**1. Snap it.** Take a screenshot of your **submitted** festive farm design. Screenshots from the design phase don't count.",
          "**2. Send it.** Press **Submit entry** below and upload it. Not sure which screen in the game is the right one? Send up to 3 screenshots, and we'll pick for you!",
          "**3. Wait for the big reveal.** Staff check every entry, then it joins the gallery **anonymously**. No names, only art!",
          "**4. Vote.** Votes are secret, and you can't vote for your own farm. Don't even try, Baptiste will know! 👀",
          "",
          "🏆 **Prize:** the farm with the most votes wins **1 BEM set** (89 barn expansion materials). If it's a tie, we do a revote!",
          "",
          "One entry per member. Found a better angle? Press the button again to swap your photos until entries close.",
        ].join("\n")
      ),
  ],
  components: [
    new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId("contest:enter").setLabel("Submit entry").setEmoji("📸").setStyle(ButtonStyle.Primary)),
  ],
});

// Baptiste calls everyone when an early announced contest starts taking entries.
export const OPEN_CALL = "📸 *Click!* The design phase is over, mes amis, and my camera is ready! **Entries are OPEN!** Show me those festive farms! 🎄";

const tooEarly = (state) => `Entries open ${stamp(state.opensAt, "R")} (${stamp(state.opensAt, "f")}). Finish your design in the game first, then come back here 🎄`;

export const CLOSED_CALL = "📸 *Click!* That was the last picture! **Entries are closed.** I am hanging your farms in my gallery now... come back soon, the voting is about to begin! ❤️";

async function callClosed(client, state) {
  saveContest({ ...state, closeCalled: true }); // first, so it is never posted twice
  const channel = await client.channels.fetch(state.entryChannelId);
  await send(channel.guild, channel, { content: CLOSED_CALL });
  const log = await client.channels.fetch(state.logChannelId).catch(() => null);
  if (log && log.id !== channel.id) {
    await send(channel.guild, log, { content: `**Entries are closed.** Approved: **${approvedList(state).length}** · still waiting for review: **${pendingCount(state)}**. When every farm is reviewed, run \`/contest vote\` in <#${channel.id}>.` });
  }
  console.log("Contest entries are closed.");
}

// Guests and neighbourhood members take part; new people first join as a guest.
const isUnverified = (interaction) => interaction.member?.roles?.cache?.some((r) => /^unverified$/i.test(r.name)) ?? false;
const joinFirst = (interaction) => {
  const tickets = interaction.guild.channels.cache.find((c) => /tickets$/.test(c.name) && c.permissionsFor(interaction.member)?.has(PermissionFlagsBits.ViewChannel));
  return `The contest is for our guests and members. Join us as a guest first${tickets ? ` in <#${tickets.id}>` : ""}, it's quick, and then come back! 🐇`;
};

export function startContestTimer(client) {
  const tick = async () => {
    const state = loadContest();
    if (entriesOver(state) && !state.closeCalled) return callClosed(client, state);
    if (state.phase !== "entries" || !state.opensAt || state.openCalled || notYetOpen(state)) return;
    saveContest({ ...state, openCalled: true }); // first, so it is never posted twice
    const channel = await client.channels.fetch(state.entryChannelId);
    await send(channel.guild, channel, { content: OPEN_CALL, ...announcement({ closesAt: state.closesAt }) });
    console.log("Contest entries are open.");
  };
  setInterval(() => tick().catch((error) => console.error("Contest opening failed:", error.message)), 30_000);
}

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
      await announce(interaction.guild, interaction.channel, { opensAt: notYetOpen(state) ? state.opensAt : null, closesAt: state.closesAt });
      return interaction.editReply("Announcement posted again with the entry button. Existing entries are kept.");
    }
    const opensIn = interaction.options.getString("opens_in");
    const wait = opensIn ? parseCountdown(opensIn) : null;
    if (opensIn && !wait) return reply(interaction, "I couldn't read that time. Write it like the countdown in the game, for example: 4d 3h 6m");
    const opensAt = wait ? Date.now() + wait : null;
    const closesIn = interaction.options.getString("closes_in");
    const left = closesIn ? parseCountdown(closesIn) : null;
    if ((closesIn && !left) || (wait && left && left <= wait)) return reply(interaction, "I couldn't use that closing time. Write it like the countdown in the game, for example: 4d 3h 6m");
    const closesAt = left ? Date.now() + left : null;
    const result = openContest(state, {
      opensAt,
      closesAt,
      entryChannelId: interaction.channelId,
      logChannelId: interaction.options.getChannel("log_channel")?.id ?? interaction.channelId,
      force: interaction.options.getBoolean("force") ?? false,
    });
    if (result.error) return reply(interaction, result.error);
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    fs.rmSync(imageDir, { recursive: true, force: true });
    await announce(interaction.guild, interaction.channel, { opensAt, closesAt });
    saveContest(result.state);
    return interaction.editReply(`Contest ${opensAt ? `announced. Entries open ${stamp(opensAt, "R")}, and Baptiste will call everyone here then` : "opened"}. Entries are reviewed in <#${result.state.logChannelId}>, so make sure it is a private staff channel.`);
  }

  if (sub === "vote") {
    // The farms always go to the public contest channel, also when the command is used in the review channel.
    const channel = interaction.guild.channels.cache.get(state.entryChannelId) ?? interaction.channel;
    const result = startVoting(state, channel.id);
    if (result.error) return reply(interaction, result.error);
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    saveContest(state);
    await send(interaction.guild, channel, {
      content: VOTE_WELCOME,
      embeds: [new EmbedBuilder().setColor(CONTEST_RED).setTitle("🗳️ Voting is open!").setDescription("Press **Vote** under your favourite. One vote per member (you can change it until voting closes). Votes are anonymous and counts stay hidden until the end.")],
    });
    for (const entry of galleryList(state)) {
      const msg = await send(interaction.guild, channel, publicCard(entry));
      entry.cardMsgId = msg.id;
    }
    const fresh = loadContest(); // votes that came in meanwhile stay
    for (const { no, cardMsgId } of approvedList(state)) if (fresh.entries[no]) fresh.entries[no].cardMsgId = cardMsgId;
    saveContest(fresh);
    const waiting = result.pending;
    return interaction.editReply(`Voting started in <#${channel.id}> with ${approvedList(state).length} entries.${waiting ? ` ${waiting} ${waiting === 1 ? "entry is" : "entries are"} still waiting for review and ${waiting === 1 ? "was" : "were"} not posted.` : ""}`);
  }

  if (sub === "close") {
    const result = closeVoting(state, { share: interaction.options.getBoolean("share") ?? false });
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
    if (result.revote) {
      await send(interaction.guild, channel, {
        content: revoteCall(result.revote.length),
        embeds: [new EmbedBuilder().setColor(CONTEST_RED).setTitle("🗳️ Revote!").setDescription("Only the farms below are still in. Press **Vote** under your favourite, everyone gets one new vote (you can change it until voting closes). Votes are anonymous and counts stay hidden until the end.")],
      });
      for (const entry of galleryList(state).filter((e) => inRound(state, e))) {
        const msg = await send(interaction.guild, channel, publicCard(entry));
        entry.cardMsgId = msg.id;
      }
      const fresh = loadContest();
      for (const no of result.revote) fresh.entries[no].cardMsgId = state.entries[no].cardMsgId;
      saveContest(fresh); // votes that came in meanwhile stay
      return interaction.editReply(`It's a tie between ${result.revote.map((no) => `#${shownNo(state.entries[no])}`).join(" and ")}, so I started a revote. Run /contest close again when it is over (share:True lets them all win).`);
    }
    const medals = ["🥇", "🥈", "🥉"];
    const votesOf = (r) => `${r.votes} vote${r.votes === 1 ? "" : "s"}`;
    const showVotes = interaction.options.getBoolean("show_votes") ?? false;
    const lines = top.map((r) => `${medals[r.rank - 1]} **Farm #${shownNo(r)}** by ${r.name ? `**${escapeMarkdown(r.name)}**` : `<@${r.userId}>`}${showVotes ? ` · ${votesOf(r)}` : ""}`);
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
    // Everyone's votes per farm, only for the person who closed it. Who voted for what stays secret.
    const all = rows.map((r) => `Farm #${shownNo(r)}${r.name ? ` by ${escapeMarkdown(r.name)}` : ""}: **${votesOf(r)}**`).join("\n");
    return interaction.editReply({ content: `Voting closed and the winner is posted${showVotes ? "" : " without the number of votes"}. Only you can see this:\n${all}`.slice(0, 2000), allowedMentions: NO_PINGS });
  }
}

export const revoteCall = (count) =>
  [
    `📸 Mon Dieu... **${count === 2 ? "two farms have" : `${count} farms have`} exactly the same number of votes!** My heart cannot take this!`,
    "",
    "There is only one way to settle it: a **REVOTE**! Your old votes are gone, so everybody please vote again. Only one farm can win the **BEM set**! 🏆",
  ].join("\n");

const deny = (interaction) => reply(interaction, "Only staff can review entries.");

export async function handleButton(interaction) {
  const [, action, noText, photo] = interaction.customId.split(":");
  if (action === "enter") {
    const state = loadContest();
    if (state.phase !== "entries") return reply(interaction, "Entries are not open right now.");
    if (isUnverified(interaction)) return reply(interaction, joinFirst(interaction));
    if (notYetOpen(state)) return reply(interaction, tooEarly(state));
    if (entriesOver(state)) return reply(interaction, "Entries are closed. The voting starts soon, so come back for that! ❤️");
    return interaction.showModal(entryModal());
  }
  if (action === "approve" || action === "reject" || action === "replace") {
    if (!isStaff(interaction)) return deny(interaction);
    const state = loadContest();
    if (action === "replace") {
      if (state.phase !== "entries" || !state.entries[noText]) return reply(interaction, "Entries are closed or this entry no longer exists.");
      return interaction.showModal(replaceModal(noText));
    }
    const result = action === "approve" ? approvePhoto(state, noText, Number(photo ?? 0)) : setEntryStatus(state, noText, "rejected");
    if (result.error) return reply(interaction, result.error);
    saveContest(state);
    const card = reviewCard(result.entry);
    delete card.allowedMentions;
    return interaction.update({ embeds: card.embeds, components: card.components, allowedMentions: NO_PINGS });
  }
  if (action !== "vote") return;
  if (isUnverified(interaction)) return reply(interaction, joinFirst(interaction));
  const state = loadContest();
  const result = castVote(state, interaction.user.id, noText);
  if (result.error) return reply(interaction, result.error);
  saveContest(state);
  const farm = `**Farm #${shownNo(state.entries[noText])}**`;
  return reply(interaction, `${result.moved ? `You changed your vote to ${farm}!` : `You voted for ${farm}!`} ❤️ You can change it until voting closes, just press **Vote** under another farm.`);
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
  const file = newFileName(got.ext);
  const result = useCrop(fresh, noText, file);
  if (result.error) return interaction.editReply(result.error);
  fs.mkdirSync(imageDir, { recursive: true });
  fs.writeFileSync(imagePath(file), got.buffer);
  const update = cropUpdate(current); // may set entry.split
  saveContest(fresh); // before anything slow, so a new entry is never overwritten
  if (result.oldCrop) fs.rmSync(imagePath(result.oldCrop), { force: true });
  try {
    const logChannel = interaction.guild.channels.cache.get(fresh.logChannelId) ?? interaction.channel;
    const { hook } = await baptiste(interaction.guild, logChannel);
    await hook.editMessage(current.logMsgId, update);
  } catch (error) {
    console.error("Contest review card update failed:", error.message);
    return interaction.editReply("The cropped picture is saved and approved, but I couldn't update the review card.");
  }
  return interaction.editReply(`Entry #${current.no} now uses your cropped picture and is approved.`);
}

export async function handleModalSubmit(interaction) {
  const [, action, noText] = interaction.customId.split(":");
  if (action === "replaced") return replacePicture(interaction, noText);
  if (interaction.customId !== "contest:entry") return;
  return enterContest(interaction, [...interaction.fields.getUploadedFiles("picture", true).values()]);
}
