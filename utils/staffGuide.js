// The command overview in the staff category. Edit SECTIONS and the posts update on the next start.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ChannelType, EmbedBuilder, PermissionFlagsBits } from "discord.js";
import { PANEL_COLOR } from "../config/theme.js";

const STAFF_CATEGORY_ID = "1548676088341856396";
const CHANNEL_NAME = "👮🏼‍♀️∣│bunny-commands";
const filePath = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data", "staffGuide.json");

export const SECTIONS = [
  {
    title: "📌 Posting panels (admins)",
    lines: [
      "Run these in the channel where the post should appear.",
      "`/ticket panel` · ticket boxes (goes to the tickets channel)",
      "`/history` · all tickets and warnings of a member, only you see it",
      "**I'll take this** in a ticket shows who takes care of it. Press it again to give it back; another staff member can take over",
      "The open-tickets channel shows every open ticket and who is waiting. Closed tickets are saved in ticket-logs",
      "`/questions` · in a member's ticket: starts the 3-question derby start quiz; the member answers with buttons and every answer stays in the ticket",
      "`/bunnytime panel` · bunny time ping roles",
      "`/notifications panel` · events, announcements, news, freebies",
      "`/playtime panel` · how long they've played",
      "`/timezone panel` · UTC time zone menu",
      "`/birthday panel` · Set Birthday card",
      "`/farmtag panel` · Save my farm tag card",
    ],
  },
  {
    title: "🎉 Giveaways (founder only)",
    lines: [
      "`/giveaway start [host]` · pick another member as host (default: you). Form: prize, duration (up to 72h), winners (up to 5), who can enter",
      "`/giveaway end` · end it now (pick the giveaway from the list)",
      "`/giveaway reroll` · draw one new winner; `winner` is the one being replaced",
      "Winners get a claim thread. No reply in 24h: the host is reminded to reroll.",
      "Trade card in the thread: host presses **Items sent**; only the winner can press **I got everything** or **Something's missing**.",
      "Not sent 24h after the winner replied: host reminded (48h: noted in the log). Not confirmed 24h after sending: winner reminded (48h: host told to reroll).",
      "Staff can follow every winner in the giveaway-log channel.",
    ],
  },
  {
    title: "🏇 Derby registration (staff)",
    lines: [
      "`/registration upcoming type photo` · type of the upcoming derby; the photo goes to upcoming events",
      "`/tasklog check` · who opted in but has no task log image yet (declined members aren't counted). Use it before the derby ends; the final list with Warn buttons comes Monday 08:00 UTC",
      "`/tasklog header type` · post the derby header (e.g. Chill Bunny Derby | 8 – 14 December) in all task logs. Bunny does it by itself Monday after the derby ends, if the type was set",
      "`/registration missing` · who hasn't answered the registration for the next derby (only you see it)",
      "`/registration open` · post the registration for the next derby now",
      "`/reservation reset [neighborhood]` · after a derby: removes all reservations from the boards (fresh start)",
      "Opens by itself once the type is set with `/registration upcoming` (earliest Saturday 11:30 UTC; without a type it opens Monday 08:00 UTC), closes Tuesday 08:00 UTC. Reminders 24h and 3h before.",
      "Tick farms you've checked in-game in the derby-checklist channel.",
    ],
  },
  {
    title: "⚠️ Violation warnings (staff)",
    lines: [
      "Bunny never warns by itself; staff decide.",
      "In derby-checklist: at derby start a list of members who didn't answer; Monday 08:00 UTC a list of opted-in members with no task log image (check first).",
      "**Warn** gives the Community Violation role, DMs the member and opens a private ticket. **Excuse** is for breaks arranged with staff.",
      "`/derby warn member type reason` · manual Community or Derby warning",
      "`/derby unwarn member` · remove all their warnings and violation roles",
      "**Remove warning** in the ticket removes that one. Nothing is removed automatically.",
    ],
  },
  {
    title: "✍️ Messages and timers (admins)",
    lines: [
      "`/freebie picture [item]` · posts the daily freebie as Tilly in the freebies channel and tags the Hay Day Freebies role",
      "`/message send` · `/message edit` · post or edit a message as Bunny",
      "`/embed send` · `/embed edit` · the same with a boxed message",
      "`/auto-message` · change Bunny's automatic ticket and announcement texts",
      "`/timers` · schedule a derby announcement or request message. Time like `14:00 UTC+2`",
    ],
  },
  {
    title: "⚙️ Setup (admins)",
    lines: [
      "`/neighborhood create / edit / delete / list` · manage neighbourhoods and their channels",
      "`/config` · choose the channels, categories and roles Bunny uses",
      "`/todo add` · `/todo done` · the staff to-do list (staff)",
    ],
  },
  {
    title: "📝 Applications (staff)",
    lines: ["`/hoodtag` · post a neighbourhood tag when you accept an applicant (CreamBunnies unless you pick another)"],
  },
  {
    title: "🎓 Academy and 🎄 Festive Farm Contest (staff)",
    lines: [
      "`/academy add` · post a tip (title, text, picture, topic) as the Teacher webhook",
      "**Festive Farm Contest**",
      "`/contest open [log_channel] [opens_in] [closes_in] [force] [repost]` · in the entry channel: posts the card, entries open now or after `opens_in` (4d 3h) (review cards go to the log channel: use a private one); `repost:true` only posts the announcement again and keeps entries",
      "`/contest vote` · in the voting channel: posts all **approved** entries anonymously (picture only) with Vote buttons; entries still waiting are listed in the reply and not posted",
      "`/contest close` · ends voting, reveals the winner and top 3 (a tie starts a revote); `/contest status` · phase, entries, voters",
      "Members enter with the Submit entry button (picture upload only, no caption); one entry each, one secret vote each (not for their own entry).",
      "Each entry arrives as a review card in the log channel: **Approve** (one button per photo), **Upload cropped picture** (is approved right away) or **Reject**. Needs Manage Messages.",
    ],
  },
  {
    title: "🐇 What members can use",
    lines: [
      "`/bunnyreminder set` · tag CreamBunnies Bunny Time after a chosen time · `/bunnyreminder cancel`",
      "`/farmname` · set farm name and level · `/level` · level only",
      "`/farmtag save` · save own farm tag (staff can pick another member)",
      "`/tag` · post your own farm tag (or a member's) for everyone to see. Or press and hold a name > Apps > Farm tag",
      "`/birthday set` · `/birthday remove`",
      "`/request new` (or the panel button) · pick a category, choose items, set amounts and post (up to 5 items) · `/request leaderboard` · top helpers this week",
      "`/suggest` · send an idea to the suggestion box",
    ],
  },
  {
    title: "🤖 Happens by itself",
    lines: [
      "New members: welcome message and Unverified role (removed once they're a guest or in a hood)",
      "Guest and hood applications: name set to farm name and level, farm tag saved",
      "Leaving members are reported in the member-leaves channel",
      "Birthday wishes in general chat",
      "A new zodiac season: its birthday people are announced in general chat",
      "Role counter channels update every 10 minutes",
      "Supply requests: only the requester (or staff) can mark a card done and picks who helped; each helper picked gets 1 point per request (not per item). Every Monday (Sydney) the top helpers of last week are posted as a post in request-help",
    ],
  },
];

export const buildEmbeds = () =>
  SECTIONS.map(({ title, lines }) => new EmbedBuilder().setTitle(title).setDescription(lines.join("\n")).setColor(PANEL_COLOR));

export async function setupStaffGuide(guild) {
  const category = guild.channels.cache.get(STAFF_CATEGORY_ID);
  if (!category) return;
  const saved = fs.existsSync(filePath) ? JSON.parse(fs.readFileSync(filePath, "utf8")) : {};
  let channel =
    guild.channels.cache.get(saved.channelId) ??
    guild.channels.cache.find((c) => c.parentId === category.id && c.name.endsWith("bunny-commands"));
  if (!channel) {
    channel = await guild.channels.create({ name: CHANNEL_NAME, type: ChannelType.GuildText, parent: category, reason: "Command overview" });
    if (channel.permissionsFor(guild.roles.everyone).has(PermissionFlagsBits.ViewChannel)) {
      await channel.permissionOverwrites.edit(guild.roles.everyone, { ViewChannel: false });
    }
    console.log(`Created the staff guide channel ${channel.id}.`);
  }
  const payload = { embeds: buildEmbeds(), allowedMentions: { parse: [] } };
  const old = saved.messageId ? await channel.messages.fetch(saved.messageId).catch(() => null) : null;
  const message = old ? await old.edit(payload) : await channel.send(payload);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify({ channelId: channel.id, messageId: message.id }));
}
