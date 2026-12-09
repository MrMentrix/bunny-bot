// State of the derby registrations (data/derby.json). Every derby is keyed by guild, hood and start time.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const filePath = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data", "derby.json");
const KEEP_MS = 60 * 24 * 60 * 60 * 1000;

// Only a missing file counts as new, so a broken file is never overwritten (and nothing is posted twice).
export const readState = () =>
  fs.existsSync(filePath) ? JSON.parse(fs.readFileSync(filePath, "utf8")) : { types: {}, derbies: {} };

// Read, change and write in one synchronous step, so concurrent clicks can't overwrite each other.
export function mutate(change) {
  const state = readState();
  const result = change(state);
  for (const [key, derby] of Object.entries(state.derbies)) {
    if (derby.start < Date.now() - KEEP_MS) delete state.derbies[key];
  }
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(`${filePath}.tmp`, JSON.stringify(state, null, 2));
  fs.renameSync(`${filePath}.tmp`, filePath);
  return result;
}

export const derbyKey = (guildId, hoodKey, start) => `${guildId}:${hoodKey}:${start}`;

export const getDerby = (guildId, hoodKey, start) => readState().derbies[derbyKey(guildId, hoodKey, start)] ?? null;

export function updateDerby(guildId, hoodKey, start, change) {
  return mutate((state) => {
    const derby = (state.derbies[derbyKey(guildId, hoodKey, start)] ??= {
      guildId,
      hood: hoodKey,
      start,
      answers: {},
      verified: [],
      reminders: {},
    });
    change(derby);
    return derby;
  });
}

// Violation warnings, kept for good (unlike the derbies).
export const getWarnings = (guildId, userId) =>
  (readState().warnings ?? []).filter((w) => w.guildId === guildId && w.userId === userId);

export const getWarning = (id) => (readState().warnings ?? []).find((w) => w.id === id) ?? null;

export function addWarning(warning) {
  return mutate((state) => {
    state.warningCount = (state.warningCount ?? 0) + 1;
    const saved = { id: state.warningCount, ...warning };
    (state.warnings ??= []).push(saved);
    return saved;
  });
}

export function updateWarnings(ids, change) {
  mutate((state) => {
    for (const warning of state.warnings ?? []) if (ids.includes(warning.id)) change(warning);
  });
}
