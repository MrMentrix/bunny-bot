// Members' Hay Day farm tags, filled by application forms, themselves or staff.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ActionRowBuilder, MessageFlags, ModalBuilder, TextInputBuilder, TextInputStyle, escapeMarkdown } from "discord.js";

const filePath = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data", "farmTags.json");

// Only a missing file counts as empty, so a broken file is never overwritten.
const read = () => (fs.existsSync(filePath) ? JSON.parse(fs.readFileSync(filePath, "utf8")) : {});

// "#abc123, #XYZ789" -> ["#ABC123","#XYZ789"]; null if anything isn't a tag.
export function parseTags(text) {
  const parts = String(text).split(/[\s,;/|&]+/).filter(Boolean);
  if (!parts.length || parts.length > 10 || !parts.every((p) => /^#?[a-z0-9]{5,12}$/i.test(p))) return null;
  return [...new Set(parts.map((p) => `#${p.replace("#", "").toUpperCase()}`))];
}

export const getTags = (userId) => read()[userId] ?? [];

// Adds to (or replaces) the saved tags.
export function saveTags(userId, tags, { replace = true } = {}) {
  const all = read();
  all[userId] = replace ? tags : [...new Set([...(all[userId] ?? []), ...tags])];
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(`${filePath}.tmp`, JSON.stringify(all, null, 2));
  fs.renameSync(`${filePath}.tmp`, filePath);
}

// Optional names for farms, so several farms are easy to tell apart: { userId: { "#TAG": "Bunny5" } } in data/farmNames.json.
const namesPath = path.join(path.dirname(filePath), "farmNames.json");
const readNames = () => (fs.existsSync(namesPath) ? JSON.parse(fs.readFileSync(namesPath, "utf8")) : {});

// The member's farms, the main farm first: [{ tag, name (or null), main }].
export function getFarms(userId) {
  const names = readNames()[userId] ?? {};
  return getTags(userId).map((tag, i) => ({ tag, name: names[tag] ?? null, main: i === 0 }));
}

// Adds a farm (or renames it if the tag is already saved).
export function saveFarm(userId, tag, name) {
  saveTags(userId, [tag], { replace: false });
  if (!name) return;
  const all = readNames();
  all[userId] = { ...all[userId], [tag]: name };
  fs.writeFileSync(`${namesPath}.tmp`, JSON.stringify(all, null, 2));
  fs.renameSync(`${namesPath}.tmp`, namesPath);
}

export function buildTagModal(customId = "request:tagform") {
  const input = new TextInputBuilder().setCustomId("tag").setLabel("Farm tag (several farms: use spaces)").setPlaceholder("e.g. #ABC123XY").setStyle(TextInputStyle.Short).setMaxLength(150).setRequired(true);
  return new ModalBuilder().setCustomId(customId).setTitle("🏷️ Your farm tag").addComponents(new ActionRowBuilder().addComponents(input));
}

// Answers only the person asking.
export async function replyWithTags(interaction, userId, name) {
  const tags = getTags(userId);
  await interaction.reply({
    content: tags.length
      ? `🏷️ **${escapeMarkdown(name)}**\n\`\`\`\n${tags.join("\n")}\n\`\`\``
      : `I don't have a farm tag for **${escapeMarkdown(name)}** yet. They can add it with \`/farmtag save\`.`,
    flags: MessageFlags.Ephemeral,
    allowedMentions: { parse: [] },
  });
}
