// Bunny Academy: a forum for tips and questions. Tips are posted by the Teacher webhook (/academy add).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ChannelType } from "discord.js";
import { getGuildConfig } from "./configStore.js";

const COMMUNITY_CATEGORY_ID = "1548676301844520990";
const NAME = "📚∣│bunny-academy";
const filePath = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data", "academy.json");

// Only staff can apply "Tip" (moderated); members can ask questions with the others.
export const TAGS = [
  { name: "Question", emoji: { name: "❓" } },
  { name: "Tip", emoji: { name: "💡" }, moderated: true },
  { name: "Derby", emoji: { name: "🏆" } },
  { name: "Stacking", emoji: { name: "📦" } },
  { name: "Boats", emoji: { name: "⛵" } },
  { name: "Mining", emoji: { name: "⛏️" } },
  { name: "Beginner", emoji: { name: "🌱" } },
  // Difficulty of a tip (staff only, like Tip).
  { name: "Easy", emoji: { name: "🟢" }, moderated: true },
  { name: "Medium", emoji: { name: "🟡" }, moderated: true },
  { name: "Advanced", emoji: { name: "🔴" }, moderated: true },
];
export const TOPIC_TAGS = ["Derby", "Stacking", "Boats", "Mining", "Beginner"];

const START_TITLE = "Start here: how the Bunny Academy works";
const START_TEXT = [
  "# Welcome to the Bunny Academy! 🎓🐇",
  "",
  "**Learn:** browse the posts. Tips are tagged *Tip*, and topics like *Derby, Stacking, Boats, Mining* and *Beginner* help you find what you need.",
  "",
  "**Ask:** press **New Post**, give your question a clear title, add the **Question** tag and tell us what you're stuck on. Anyone can help, and our Tutors are here too.",
  "",
  "No question is too small. We were all beginners once! 🥕",
].join("\n");

const read = () => (fs.existsSync(filePath) ? JSON.parse(fs.readFileSync(filePath, "utf8")) : {});
const write = (value) => {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(value));
};

export const findAcademy = (guild) => guild.channels.cache.get(read().channelId) ?? null;

// The bot's own webhook in the forum, dressed like the Teacher webhook.
export async function teacherWebhook(guild, forum) {
  const hooks = await guild.fetchWebhooks();
  const style = hooks.find((hook) => /teacher/i.test(hook.name));
  const hook =
    hooks.find((h) => h.channelId === forum.id && h.owner?.id === guild.client.user.id) ??
    (await forum.createWebhook({ name: "Bunny Notices" }));
  return { hook, as: { username: style?.name ?? "Teacher", avatarURL: style?.avatarURL({ size: 256 }) ?? undefined } };
}

export const tagIds = (forum, ...names) => names.map((n) => forum.availableTags.find((t) => t.name === n)?.id).filter(Boolean);

export async function setupAcademy(guild) {
  const saved = read();
  let forum = guild.channels.cache.get(saved.channelId);
  if (!forum) {
    const category = guild.channels.cache.get(COMMUNITY_CATEGORY_ID);
    if (!category) return;
    forum = await guild.channels.create({
      name: NAME,
      type: ChannelType.GuildForum,
      parent: category,
      topic: "Tips, tricks and questions. Press New Post to ask! Tips come from our Tutors.",
      availableTags: TAGS,
      reason: "Bunny Academy",
    });
    write({ channelId: forum.id });
    console.log(`Created the Bunny Academy forum ${forum.id}.`);
  }
  // Private for now (once only, so later permission changes stay as they are): staff roles keep access.
  if (!read().privatised) {
    const config = getGuildConfig(guild.id);
    await forum.permissionOverwrites.edit(guild.roles.everyone, { ViewChannel: false });
    for (const key of ["supporter-role", "moderator-role"]) {
      if (config[key]) await forum.permissionOverwrites.edit(config[key], { ViewChannel: true });
    }
    write({ ...read(), privatised: true });
    console.log("Made the Bunny Academy private.");
  }
  // Tags added to TAGS later are added to the existing forum (existing ones are kept as they are).
  const missing = TAGS.filter((tag) => !forum.availableTags.some((t) => t.name === tag.name));
  if (missing.length) {
    await forum.setAvailableTags([...forum.availableTags, ...missing], "Difficulty tags");
    console.log(`Added academy tags: ${missing.map((t) => t.name).join(", ")}.`);
  }
  if (read().startPostId) return;
  const { hook, as } = await teacherWebhook(guild, forum);
  const message = await hook.send({
    ...as,
    threadName: START_TITLE,
    content: START_TEXT,
    appliedTags: tagIds(forum, "Tip", "Beginner"),
    allowedMentions: { parse: [] },
  });
  write({ ...read(), startPostId: message.channelId });
  const thread = await forum.threads.fetch(message.channelId).catch(() => null);
  await thread?.pin().catch((error) => console.error("Could not pin the Start here post:", error.message));
  console.log("Posted the Bunny Academy start post.");
}

// A tip post as the Teacher webhook. `files` are attachment objects or paths. Resolves to the new post's id.
export async function postTip(guild, forum, { title, text, topic, files = [] }) {
  const { hook, as } = await teacherWebhook(guild, forum);
  const message = await hook.send({
    ...as,
    threadName: title,
    content: text,
    appliedTags: tagIds(forum, "Tip", ...(topic ? [topic] : [])),
    files,
    allowedMentions: { parse: [] },
  });
  return message.channelId;
}
