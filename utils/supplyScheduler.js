// Every Monday (Sydney) posts last week's top helpers in the request forum, once per week.
import { EmbedBuilder } from "discord.js";
import { TOM_BROWN } from "../config/requestText.js";
import { closeCompleted, postInForum } from "./requestForum.js";
import { getLastPostedWeek, leaderboard, previousWeekKey, setLastPostedWeek, weekKey } from "./supplyDonations.js";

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
    await postInForum(client, "🏆 Top helpers of last week", {
      content: `Top helper of last week: <@${rows[0].userId}> with ${donationText(rows[0].donations)}, who wins a BEM set (89 barn expansion materials)! 🏆 Thank you to everyone who helped!`,
      embeds: [embed],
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
