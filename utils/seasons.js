// Announces each new zodiac season in general chat and tags the people with a birthday in it.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { MONTHS, readBirthdays } from "./birthdays.js";

const GENERAL_CHAT_ID = "1544210674622930944";
const FOUNDER_ID = "1229714525859872778";
const dataDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data");
const filePath = path.join(dataDir, "season.json");

// First day of each sign, in calendar order.
export const SIGNS = [
  { name: "Aquarius", symbol: "♒", month: 1, day: 20 },
  { name: "Pisces", symbol: "♓", month: 2, day: 19 },
  { name: "Aries", symbol: "♈", month: 3, day: 21 },
  { name: "Taurus", symbol: "♉", month: 4, day: 20 },
  { name: "Gemini", symbol: "♊", month: 5, day: 21 },
  { name: "Cancer", symbol: "♋", month: 6, day: 21 },
  { name: "Leo", symbol: "♌", month: 7, day: 23 },
  { name: "Virgo", symbol: "♍", month: 8, day: 23 },
  { name: "Libra", symbol: "♎", month: 9, day: 23 },
  { name: "Scorpio", symbol: "♏", month: 10, day: 23 },
  { name: "Sagittarius", symbol: "♐", month: 11, day: 22 },
  { name: "Capricorn", symbol: "♑", month: 12, day: 22 },
];

const key = ({ month, day }) => month * 100 + day;

export function signFor(date) {
  return SIGNS.findLast((sign) => key(sign) <= key(date)) ?? SIGNS.at(-1); // early January is still Capricorn
}

// Birthdays in the sign's season, in the order they come up.
export function peopleIn(sign, people) {
  const order = (entry) => (key(entry) - key(sign) + 1300) % 1300;
  return Object.entries(people)
    .filter(([, entry]) => signFor(entry) === sign)
    .sort(([, a], [, b]) => order(a) - order(b));
}

export function buildSeasonMessage(sign, entries) {
  const lines = entries.map(([id, entry]) => `🎂 <@${id}>${entry.day ? ` · ${entry.day} ${MONTHS[entry.month - 1]}` : ""}`);
  return {
    content: [`**${sign.name} season is here ${sign.symbol}**`, `Time to celebrate our ${sign.name} bunnies, birthdays coming up:`, ...lines]
      .join("\n")
      .slice(0, 2000),
    allowedMentions: { parse: [], users: entries.map(([id]) => id).slice(0, 100) },
  };
}

const seasonId = (sign, now) => `${now.getUTCMonth() === 0 && sign.month === 12 ? now.getUTCFullYear() - 1 : now.getUTCFullYear()}-${sign.name}`;
const save = (last) => {
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify({ last }));
};

async function check(guild) {
  const now = new Date();
  const sign = signFor({ month: now.getUTCMonth() + 1, day: now.getUTCDate() });
  const id = seasonId(sign, now);
  // First start: the running season counts as done, announcements begin with the next one.
  if (!fs.existsSync(filePath)) return save(id);
  if (JSON.parse(fs.readFileSync(filePath, "utf8")).last === id) return;
  const entries = peopleIn(sign, readBirthdays().people).filter(([userId]) => guild.members.cache.has(userId));
  if (entries.length) {
    const channel = await guild.channels.fetch(GENERAL_CHAT_ID);
    await channel.send({ ...buildSeasonMessage(sign, entries), nonce: id.slice(-25), enforceNonce: true });
  }
  save(id);
}

// One test run, asked for by the founder: tags only them.
async function testRun(guild) {
  const marker = path.join(dataDir, "season-test.done");
  if (fs.existsSync(marker)) return;
  const channel = await guild.channels.fetch(GENERAL_CHAT_ID);
  const message = buildSeasonMessage(signFor({ month: 12, day: 8 }), [[FOUNDER_ID, {}]]);
  await channel.send({ ...message, content: `${message.content}\n-# Test run` });
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(marker, new Date().toISOString());
  console.log("Season test run sent.");
}

export function startSeasons(client) {
  const guild = client.channels.cache.get(GENERAL_CHAT_ID)?.guild;
  if (!guild) return;
  const fail = (error) => console.error("Season announcement failed:", error.message);
  testRun(guild).catch(fail);
  setTimeout(() => check(guild).catch(fail), 90 * 1000); // after the member list has been loaded
  setInterval(() => check(guild).catch(fail), 15 * 60 * 1000);
}
