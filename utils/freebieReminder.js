// Daily 7pm (Sydney) private reminder to screenshot the Hay Day free daily gift.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const FOUNDER_ID = "1229714525859872778";
const DUTIES_CHANNEL_NAME = "staff-duties"; // fallback if direct messages are closed
const HOUR = 19;
const filePath = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data", "freebieReminder.json");
const TEXT = "📸 **Freebie time!** Screenshot today's free daily gift on the Hay Day website and post it in freebies.";

// The Sydney date if it is the reminder hour there, otherwise null. Follows daylight saving.
export function dueDate(now) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "Australia/Sydney",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(now)
      .map((part) => [part.type, part.value])
  );
  return Number(parts.hour) === HOUR ? `${parts.year}-${parts.month}-${parts.day}` : null;
}

async function remind(client) {
  try {
    const user = await client.users.fetch(FOUNDER_ID);
    await user.send(TEXT);
  } catch (error) {
    console.error("Freebie reminder: direct message failed:", error.message);
    const channel = client.channels.cache.find((c) => c.name?.endsWith(DUTIES_CHANNEL_NAME));
    if (!channel) throw error;
    await channel.send({ content: `<@${FOUNDER_ID}> ${TEXT}`, allowedMentions: { parse: [], users: [FOUNDER_ID] } });
  }
}

export function startFreebieReminder(client) {
  const tick = async () => {
    const date = dueDate(new Date());
    if (!date) return;
    const last = fs.existsSync(filePath) ? JSON.parse(fs.readFileSync(filePath, "utf8")).last : null;
    if (last === date) return;
    fs.writeFileSync(filePath, JSON.stringify({ last: date })); // first, so it never repeats
    await remind(client);
    console.log("Sent the freebie screenshot reminder.");
  };
  setInterval(() => tick().catch((error) => console.error("Freebie reminder failed:", error.message)), 60_000);
}
