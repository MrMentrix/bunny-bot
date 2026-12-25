// Brings the logs of the two old log channels into the log forum, oldest first. Runs once; after a restart it goes on where it stopped.
// Nothing in the old channels is changed. State: data/ticketImport.json, per server { done: [message ids], failed: { id: tries }, pending, finished }.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { TICKET_TYPES } from "../config/ticketTypes.js";
import { getGuildConfig } from "./configStore.js";
import { allMembers } from "./derbyRegistration.js";
import { getLogForum } from "./ticketForum.js";
import { addHistory } from "./ticketHistory.js";
import { buildLogCard, fetchConversation, postToForum, toPosts } from "./ticketLog.js";

const statePath = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data", "ticketImport.json");
const OLD_TITLE = "Ticket closed: ";
const OLD_LABELS = { Support: "support-services", Report: "support-services" }; // both are Support Services today
const MAX_TRIES = 3;

const readAll = () => (fs.existsSync(statePath) ? JSON.parse(fs.readFileSync(statePath, "utf8")) : {});
function save(guildId, state) {
  fs.mkdirSync(path.dirname(statePath), { recursive: true });
  fs.writeFileSync(`${statePath}.tmp`, JSON.stringify({ ...readAll(), [guildId]: state }));
  fs.renameSync(`${statePath}.tmp`, statePath);
}

// --- pure helpers (tested in scripts/smoke-test.js) ---
// "[ISO time] username: text", the text may go on over several lines -> [{ at, username, text }]
export function parseTranscript(text) {
  const messages = [];
  for (const line of text.split("\n")) {
    const start = line.match(/^\[(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z)\] (.+?): ?(.*)$/);
    if (start) messages.push({ at: Date.parse(start[1]), username: start[2], text: start[3] });
    else if (messages.length) messages.at(-1).text += `\n${line}`;
  }
  // The bot's own last words are not part of the conversation.
  if (messages.at(-1)?.text.startsWith("Closing ticket and saving transcript")) messages.pop();
  return messages;
}

// In the old files only bots have a name with "#1234".
export const countPeople = (messages) => messages.filter((m) => !/#\d{4}$/.test(m.username)).length;

// Labels that no longer exist are old names of the application.
export const typeOfLabel = (label) => Object.keys(TICKET_TYPES).find((key) => TICKET_TYPES[key].label === label) ?? OLD_LABELS[label] ?? "application";

export function isOldLog(message, botId) {
  return message.author.id === botId && Boolean(message.embeds[0]?.title?.startsWith(OLD_TITLE)) && !JSON.stringify(message.embeds).includes("(EXAMPLE)");
}

// --- import ---
const nameOnly = (tag) => tag.replace(/#\d{1,4}$/, "").toLowerCase();

async function importOne({ guild, forum, message, byName, onCreated }) {
  const embed = message.embeds[0];
  const field = (name) => embed.fields.find((f) => f.name === name)?.value ?? "";
  // The old log wrote the id if the account could not be loaded.
  const find = (name) => (/^\d{17,20}$/.test(name) ? guild.members.cache.get(name) : byName.get(nameOnly(name)));
  const idOf = (name) => find(name)?.id ?? (/^\d{17,20}$/.test(name) ? name : null);

  const file = message.attachments.first();
  let text = "";
  if (file) {
    const response = await fetch(file.url);
    if (!response.ok) throw new Error(`the text file could not be loaded (${response.status})`);
    text = (await response.text()).trim();
  }
  const messages = parseTranscript(text);
  const typeKey = typeOfLabel(field("Type"));
  const typeLabel = field("Type") || TICKET_TYPES[typeKey].label;
  const creatorTag = field("Creator") || "unknown";
  const closedByTag = field("Closed by") || "unknown";
  const creator = find(creatorTag);
  const closedAt = embed.timestamp ? Date.parse(embed.timestamp) : message.createdTimestamp;
  const openedAt = messages[0]?.at ?? closedAt; // the old log has no opening time
  const people = {
    creatorId: idOf(creatorTag),
    closedById: idOf(closedByTag),
    closedByName: closedByTag,
  };

  const thread = await postToForum(forum, {
    typeKey,
    name: creator?.displayName ?? creatorTag,
    embed: buildLogCard({ ...people, typeKey, typeLabel, creator: creator?.user, creatorName: creator?.displayName ?? creatorTag, openedAt, closedAt, messages: countPeople(messages) }),
    posts: toPosts(
      messages.map((m) => ({
        author: { id: m.username, username: m.username, displayAvatarURL: (options) => find(m.username)?.user.displayAvatarURL(options) },
        content: m.text,
        createdTimestamp: m.at,
        embeds: [],
        attachments: new Map(),
      }))
    ),
    // A file in an unknown format is attached as it is.
    text: messages.length || !/^(\[|\(no messages\)$)/.test(text) ? text : "",
    fileName: file?.name ?? "conversation.txt",
    onCreated,
  });
  addHistory({
    guildId: guild.id,
    ...people,
    creatorName: creator?.user.username ?? nameOnly(creatorTag),
    type: typeKey,
    label: typeLabel,
    openedAt,
    closedAt,
    claimedBy: null,
    messages: countPeople(messages),
    logUrl: thread.url,
    importedFrom: message.id,
  });
}

export async function importOldLogs(client, guild) {
  const state = { done: [], failed: {}, pending: null, ...readAll()[guild.id] };
  const forum = getLogForum(guild);
  if (state.finished || !forum) return;
  const config = getGuildConfig(guild.id);
  const channels = [...new Set([config["application-ticket-log"], config["ticket-log"]])].map((id) => guild.channels.cache.get(id)).filter(Boolean);
  if (!channels.length) return;

  // A post that was being written when the bot stopped is made again from the start.
  const removeHalfPost = async () => {
    if (!state.pending) return;
    const thread = await forum.threads.fetch(state.pending).catch((error) => {
      if (error.code === 10003) return null;
      throw error;
    });
    await thread?.delete("Unfinished import");
    state.pending = null;
    save(guild.id, state);
  };
  await removeHalfPost();

  const logs = [];
  for (const channel of channels) logs.push(...(await fetchConversation(channel)).filter((m) => isOldLog(m, client.user.id)));
  logs.sort((a, b) => a.createdTimestamp - b.createdTimestamp);
  const members = await allMembers(guild, true);
  if (!members) throw new Error("the members could not be loaded, trying again at the next start");
  const byName = new Map([...members.values()].map((m) => [nameOnly(m.user.tag), m]));

  for (const message of logs) {
    if (state.done.includes(message.id) || state.failed[message.id] >= MAX_TRIES) continue;
    const onCreated = (thread) => {
      state.pending = thread.id;
      save(guild.id, state);
    };
    try {
      await importOne({ guild, forum, message, byName, onCreated });
      state.done.push(message.id);
      state.pending = null;
    } catch (error) {
      console.error(`Ticket log import: message ${message.id} skipped:`, error.message);
      state.failed[message.id] = (state.failed[message.id] ?? 0) + 1;
      await removeHalfPost();
    }
    save(guild.id, state);
  }
  const open = logs.filter((m) => !state.done.includes(m.id) && state.failed[m.id] < MAX_TRIES).length;
  state.finished = !open;
  save(guild.id, state);
  console.log(`Ticket log import: ${state.done.length} of ${logs.length} old logs are in the forum${open ? `, ${open} are tried again at the next start` : ""}.`);
}
