// Every Monday (Sydney) tells staff who helped the most last week, once per week. Never in a public channel.
import { EmbedBuilder } from "discord.js";
import { TOM_BROWN } from "../config/requestText.js";
import { closeCompleted } from "./requestForum.js";
import { getLastPostedWeek, leaderboard, previousWeekKey, setLastPostedWeek, weekKey } from "./supplyDonations.js";

const STAFF_CHANNEL_ID = "1579961808658239599"; // staff-duties
const CHECK_INTERVAL_MS = 5 * 60 * 1000;

export const donationText = (n) => `${n} ${n === 1 ? "point" : "points"}`;

export const leaderboardLines = (rows) => rows.map((row, i) => `**${i + 1}.** <@${row.userId}> · ${donationText(row.donations)}`);

export async function checkWeeklyPost(client, now = Date.now()) {
  const lastWeek = previousWeekKey(weekKey(now));
  if (getLastPostedWeek() === lastWeek) return false;
  const rows = leaderboard(lastWeek);
  if (rows.length) {
    const embed = new EmbedBuilder()
      .setTitle("Top helpers of last week")
      .setDescription(leaderboardLines(rows).join("\n"))
      .setColor(TOM_BROWN);
    const channel = await client.channels.fetch(STAFF_CHANNEL_ID);
    await channel.send({
      content: `🏆 **Request help, only for staff:** last week's top helper is <@${rows[0].userId}> with ${donationText(rows[0].donations)} and gets the BEM set (89 barn expansion materials). This isn't posted publicly, so please tell them yourselves.`,
      embeds: [embed],
      allowedMentions: { parse: [] },
    });
  }
  setLastPostedWeek(lastWeek);
  return rows.length > 0;
}

export function startSupplyScheduler(client) {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await checkWeeklyPost(client);
    } catch (error) {
      console.error("Weekly request leaderboard post failed:", error.message);
    } finally {
      running = false;
    }
    await closeCompleted(client).catch((error) => console.error("Closing completed requests failed:", error.message));
  };
  tick();
  return setInterval(tick, CHECK_INTERVAL_MS);
}
