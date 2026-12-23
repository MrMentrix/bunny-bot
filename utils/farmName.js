// Server nicknames in the form "Farm name | level" (more levels for more farms).
const MAX_NICKNAME = 32;

// "67, 75 | 54" -> ["67","75","54"]; null if anything isn't a level.
export function parseLevels(text) {
  const parts = String(text).replace(/\b(level|lvl)\b\.?/gi, " ").split(/[\s,|/&+]+/).filter(Boolean);
  return parts.length && parts.every((part) => /^\d{1,4}$/.test(part)) ? parts : null;
}

// "Wood | 77" -> { name: "Wood", levels: ["77"] }; also "Wood • 77" and the compact "Wood 71|48|30".
export function splitNickname(nickname) {
  const text = String(nickname ?? "").trim();
  const match = text.match(/^(.*?)\s+(\d{1,4}(?:\|\d{1,4})+)$/) ?? text.match(/^(.*?)\s*((?:[|•·]\s*\d{1,4}\s*)+)$/);
  if (!match?.[1].trim()) return { name: text, levels: [] };
  return { name: match[1].trim(), levels: match[2].match(/\d+/g) };
}

export function buildNickname(farmName, levels) {
  let suffix = ` | ${levels.join(" | ")}`;
  // Many farms and no room for the whole name: write the levels closer together.
  const fullName = String(farmName).replace(/\|/g, " ").replace(/\s+/g, " ").trim();
  if (levels.length > 1 && fullName.length + suffix.length > MAX_NICKNAME) suffix = ` ${levels.join("|")}`;
  const room = MAX_NICKNAME - suffix.length;
  const name = [...String(farmName).replace(/\|/g, " ").replace(/\s+/g, " ").trim()];
  let short = "";
  for (const char of name) {
    if (short.length + char.length > room) break;
    short += char;
  }
  return short.trim() ? `${short.trim()}${suffix}` : null;
}

// Resolves to { ok, nickname } or { ok: false, reason }.
export async function setFarmNickname(member, farmName, levelText) {
  const levels = parseLevels(levelText);
  const nickname = levels && buildNickname(farmName, levels);
  if (!nickname) return { ok: false, reason: "Please enter a farm name and your level as a number." };
  if (member.id === member.guild.ownerId) return { ok: false, reason: "Discord doesn't let bots rename the server owner, so you need to change your name yourself." };
  if (!member.manageable) return { ok: false, reason: "I'm not allowed to rename you. Please ask staff, or change your server nickname yourself." };
  try {
    await member.setNickname(nickname, "Farm name and level");
    return { ok: true, nickname };
  } catch (error) {
    console.error("Failed to set a nickname:", error.message);
    return { ok: false, reason: "I couldn't change your name. Staff need to give me the Manage Nicknames permission." };
  }
}
