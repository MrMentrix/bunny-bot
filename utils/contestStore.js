// Festive Farm Contest: state and pure logic (phases idle -> entries -> voting -> closed). Data: data/contest.json + data/contest/ (pictures).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dataDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data");
export const imageDir = path.join(dataDir, "contest");
const filePath = path.join(dataDir, "contest.json");

export const emptyContest = () => ({ phase: "idle", opensAt: null, closesAt: null, entryChannelId: null, logChannelId: null, voteChannelId: null, nextNo: 1, entries: {}, votes: {}, finalists: null });

export function loadContest() {
  try {
    return { ...emptyContest(), ...JSON.parse(fs.readFileSync(filePath, "utf8")) };
  } catch {
    return emptyContest();
  }
}

export function saveContest(state) {
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(state, null, 1));
}

export const imagePath = (file) => path.join(imageDir, file);

// Starts a new contest. A running one (entries/voting) needs force.
export function openContest(state, { entryChannelId, logChannelId, opensAt = null, closesAt = null, force = false }) {
  if ((state.phase === "entries" || state.phase === "voting") && !force) return { error: `A contest is already in progress (phase: ${state.phase}). Use force:true to start a new one.` };
  return { state: { ...emptyContest(), phase: "entries", opensAt, closesAt, entryChannelId, logChannelId } };
}

// Announced early: the contest is on, but pictures are only accepted from opensAt (ms) on.
export const notYetOpen = (state, now = Date.now()) => state.phase === "entries" && Boolean(state.opensAt) && now < state.opensAt;

// After closesAt no new pictures are accepted; staff can still review until they start the voting.
export const entriesOver = (state, now = Date.now()) => state.phase === "entries" && Boolean(state.closesAt) && now >= state.closesAt;

// "4d 3h 6m", "4 days 3 hours", "90m" -> milliseconds (as shown on the countdown in the game); null if it is not a time.
export function parseCountdown(text) {
  const units = { d: 86400000, h: 3600000, m: 60000 };
  const clean = String(text).toLowerCase().replace(/\band\b|,/g, " ").trim();
  if (!/^(\d+\s*(d|h|m)[a-z]*\s*)+$/.test(clean)) return null;
  const ms = [...clean.matchAll(/(\d+)\s*(d|h|m)/g)].reduce((sum, [, n, u]) => sum + Number(n) * units[u], 0);
  return ms > 0 && ms <= 60 * 86400000 ? ms : null;
}

// Adds or replaces the member's entry (the number stays on replace; a new picture always starts as pending review). Returns { entry, previous }.
// files: the member's photos; file: the one that is used (the first until staff pick another); crop: a picture cropped by staff.
export function addEntry(state, { userId, files, at = Date.now() }) {
  if (state.phase !== "entries" || notYetOpen(state, at)) return { error: "Entries are not open right now." };
  if (entriesOver(state, at)) return { error: "Entries are closed. The voting starts soon!" };
  const existing = Object.values(state.entries).find((e) => e.userId === userId);
  const no = existing?.no ?? state.nextNo++;
  const entry = { no, userId, files, file: files[0], crop: null, at, status: "pending", logMsgId: null };
  state.entries[no] = entry;
  return { entry, previous: existing ?? null };
}

export const entryList = (state) => Object.values(state.entries).sort((a, b) => a.no - b.no);
export const STATUSES = ["pending", "approved", "rejected"];
export const statusOfEntry = (entry) => (STATUSES.includes(entry.status) ? entry.status : "pending");
export const approvedList = (state) => entryList(state).filter((e) => statusOfEntry(e) === "approved");
export const pendingCount = (state) => entryList(state).filter((e) => statusOfEntry(e) === "pending").length;

// Staff review: approve, reject, or send back to pending (after a picture replacement). Only while entries are open.
export function setEntryStatus(state, no, status) {
  if (state.phase !== "entries") return { error: "Entries are closed, so reviewing is over." };
  if (!STATUSES.includes(status)) return { error: "Unknown status." };
  const entry = state.entries[no];
  if (!entry) return { error: "That entry does not exist (anymore)." };
  entry.status = status;
  return { entry };
}

export const photosOf = (entry) => entry.files ?? [entry.file];
export const allFilesOf = (entry) => [...new Set([entry.crop, ...photosOf(entry), entry.file].filter(Boolean))];

// Approves the entry with one of the member's photos.
export function approvePhoto(state, no, index = 0) {
  const file = state.entries[no] && photosOf(state.entries[no])[index];
  if (state.entries[no] && !file) return { error: "That photo does not exist (anymore)." };
  const result = setEntryStatus(state, no, "approved");
  if (!result.error) result.entry.file = file;
  return result;
}

// Uses a picture cropped by staff; it counts as approved. The member's photos stay, so it can be cropped again. Returns the old crop.
export function useCrop(state, no, file) {
  const result = setEntryStatus(state, no, "approved");
  if (result.error) return result;
  const oldCrop = result.entry.crop ?? null;
  result.entry.files = photosOf(result.entry);
  result.entry.crop = file;
  result.entry.file = file;
  return { ...result, oldCrop };
}

// In the gallery the farms are mixed and get new numbers, so nobody can tell who entered first.
export const shownNo = (entry) => entry.shownNo ?? entry.no;
export const galleryList = (state) => approvedList(state).sort((a, b) => shownNo(a) - shownNo(b));
export function mixGallery(state, random = Math.random) {
  const list = approvedList(state);
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  list.forEach((entry, i) => (entry.shownNo = i + 1));
}

export function startVoting(state, voteChannelId) {
  if (state.phase !== "entries") return { error: "Voting can only start from the entries phase." };
  if (notYetOpen(state)) return { error: "Entries haven't even opened yet, so there is nothing to vote on." };
  const pending = pendingCount(state);
  if (!approvedList(state).length) return { error: `There are no approved entries yet.${pending ? ` ${pending} ${pending === 1 ? "entry is" : "entries are"} still waiting for review.` : ""}` };
  mixGallery(state);
  state.phase = "voting";
  state.voteChannelId = voteChannelId;
  return { pending };
}

// During a revote only the tied entries take part (state.finalists: their numbers).
export const inRound = (state, entry) => !state.finalists || state.finalists.includes(entry.no);

// One vote per member; voting again moves it. Own entry is blocked.
export function castVote(state, userId, no) {
  if (state.phase !== "voting") return { error: "Voting is not open." };
  const entry = state.entries[no];
  if (!entry || statusOfEntry(entry) !== "approved") return { error: "That entry does not exist." };
  if (!inRound(state, entry)) return { error: "This farm is not in the revote. Please vote on the new cards further down." };
  if (entry.userId === userId) return { error: "Ah ah ah! 👀 Baptiste knows this one is yours. Pick another farm!" };
  const moved = state.votes[userId] !== undefined && state.votes[userId] !== no;
  state.votes[userId] = no;
  return { moved };
}

// Entries sorted by votes (ties keep the same rank). Winners = all entries with the top count (if > 0).
export function tally(state) {
  const counts = {};
  for (const no of Object.values(state.votes)) counts[no] = (counts[no] ?? 0) + 1;
  const rows = approvedList(state).filter((e) => inRound(state, e)).map((e) => ({ ...e, votes: counts[e.no] ?? 0 })).sort((a, b) => b.votes - a.votes || a.no - b.no);
  let rank = 0;
  let last = null;
  rows.forEach((row, i) => {
    if (row.votes !== last) rank = i + 1;
    row.rank = rank;
    last = row.votes;
  });
  const winners = rows.length && rows[0].votes > 0 ? rows.filter((r) => r.votes === rows[0].votes) : [];
  return { rows, winners, top: rows.filter((r) => r.rank <= 3 && r.votes > 0) };
}

// A tie for first place starts a revote between those entries, unless share is true (then they all win).
export function closeVoting(state, { share = false } = {}) {
  if (state.phase !== "voting") return { error: "There is no voting to close." };
  const result = tally(state);
  if (result.winners.length > 1 && !share) {
    state.finalists = result.winners.map((w) => w.no);
    state.votes = {};
    return { result, revote: state.finalists };
  }
  state.phase = "closed";
  return { result };
}

export const statusOf = (state) => ({ phase: state.phase, entries: Object.keys(state.entries).length, votes: Object.keys(state.votes).length });
