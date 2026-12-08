// Server nicknames in the form "Farm name | level" (more levels for more farms).
const MAX_NICKNAME = 32;

// "67, 75 | 54" -> ["67","75","54"]; null if anything isn't a level.
export function parseLevels(text) {
  const parts = String(text).replace(/\b(level|lvl)\b\.?/gi, " ").split(/[\s,|/&+]+/).filter(Boolean);
  return parts.length && parts.every((part) => /^\d{1,4}$/.test(part)) ? parts : null;
}

export function buildNickname(farmName, levels) {
  const suffix = ` | ${levels.join(" | ")}`;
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
  if (!member.manageable) return { ok: false, reason: "I'm not allowed to rename you. Please ask staff, or change your server nickname yourself." };
  try {
    await member.setNickname(nickname, "Farm name and level");
    return { ok: true, nickname };
  } catch (error) {
    console.error("Failed to set a nickname:", error.message);
    return { ok: false, reason: "I couldn't change your name. Staff need to give me the Manage Nicknames permission." };
  }
}
