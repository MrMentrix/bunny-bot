// Neighbourhoods with derby registration. Add an entry to switch it on for another hood.
export const HOODS = [
  {
    key: "cream",
    name: "CreamBunnies",
    color: 0x2ea8ff, // same as the role colour
    roleId: "1544223386924753006",
    registrationChannel: "creambunnies-registration", // part of the channel name
    rulesChannelId: "1544218002000580648",
    taskLogChannel: "creambunnies-task-log", // part of the channel name
  },
  {
    key: "butter",
    name: "ButterBunnies",
    color: 0xa855f7,
    roleId: "1544223178467835944",
    registrationChannel: "butterbunnies-registration",
    rulesChannelId: "1544218002000580648",
    taskLogChannel: "butterbunnies-task-log",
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

// Extra text in the registration post for a derby type.
export const typeInfo = (type) => {
  if (type !== "mystery") return null;
  return [
    "**What is a Mystery derby?** You won't know what a Mystery task needs until you accept it. Mystery tasks have a purple question mark on the board and earn **400 points** each. They can be anything: harvesting crops, making products, fishing or serving town visitors. Check the requirements and time limit as soon as you accept.",
    "",
    "**Our plan**",
    "• We follow a **14-hour delayed start**, so we're more likely to be paired with less active neighbourhoods. It's not guaranteed, but it gives us a high chance of a calmer week.",
    "• Take **400-point Mystery tasks** unless staff advises otherwise.",
    "• Tasks match your farm level, but you can get a task for a machine you've unlocked and haven't bought yet. If that's you, tell staff **before the derby**: we'll help you buy it with coins or ask you to sit this one out.",
    "• Keep town visitors ready, fishing spots free and mining tools stocked.",
    "• Only take a task when you have time for it, you could get a short time limit.",
    "• Ask for help early if you're struggling, so the neighbourhood can help you finish.",
  ].join("\n");
};

// No goal line for a Mystery derby (null): members aim for the full 9 tasks.
export const goalFor = (type) => {
  if (!type) return "to be announced";
  if (type === "mystery") return null;
  if (type === "power") return "18 tasks / 5,760 points (each task asks for half the amount of a normal derby task)";
  if (type === "chill") return "5 daily tasks";
  return "6 tasks / 1,920 points";
};
