// Neighbourhoods with derby registration. Add an entry to switch it on for another hood.
export const HOODS = [
  {
    key: "cream",
    name: "CreamBunnies",
    roleId: "1544223386924753006",
    registrationChannel: "creambunnies-registration", // part of the channel name
    rulesChannelId: "1544218002000580648",
    taskLogChannel: "creambunnies-task-log", // part of the channel name
  },
];

export const STAFF_CATEGORY_ID = "1548676088341856396";
export const UPCOMING_CHANNEL = "upcoming-events"; // part of the channel name

// Existing server roles, found by name. The bot never creates them.
export const VIOLATIONS = {
  community: { label: "Community Violation", role: /community.*(violation|warning)/i },
  derby: { label: "Derby Violation", role: /derby.*(violation|warning)/i },
};

export const TYPES = {
  normal: "Normal",
  power: "Power",
  chill: "Chill",
  mystery: "Mystery",
  bingo: "Bingo",
  blossom: "Blossom",
  relax: "Relax",
};

// When tasks may be taken. Only a chill derby has no delayed start.
export const startNote = (type) => {
  if (type === "chill") return "🐇 **Chill derby:** you may take tasks as soon as the derby begins **or** wait for bunny time. It's up to you, waiting is not mandatory in this derby.";
  if (!type) return "⚠️ **Don't take any tasks when the derby starts**, unless it's a chill derby.";
  return "⚠️ **Don't take any tasks when the derby starts!** Wait for the official start announcement (14-hour delayed start).";
};

export const goalFor = (type) => {
  if (!type) return "to be announced";
  if (type === "power") return "18 tasks / 5,760 points (each task asks for half the amount of a normal derby task)";
  if (type === "chill") return "5 daily tasks";
  return "6 tasks / 1,920 points";
};
