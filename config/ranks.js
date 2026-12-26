// LEVELS_ON: count the chat points and post a receipt for every new level. Switched on once the old level bot is off;
// the levels it announced are taken over then.
export const LEVELS_ON = false;
// RANKS_ON: rank roles and /rank. Paused until the names are chosen.
export const RANKS_ON = false;

// Chat ranks: from this level on a member has this rank (one role at a time). Change names or levels here;
// every rank has a bunny in assets/rank-bunnies/<name>.png.
export const RANKS = [
  { level: 1, name: "Crumb", emoji: "🍞" },
  { level: 3, name: "Cookie", emoji: "🍪" },
  { level: 5, name: "Muffin", emoji: "🫐" },
  { level: 10, name: "Cupcake", emoji: "🧁" },
  { level: 15, name: "Donut", emoji: "🍩" },
  { level: 20, name: "Cinnamon Roll", emoji: "🥐" },
  { level: 25, name: "Berry Pie", emoji: "🥧" },
  { level: 30, name: "Cheesecake", emoji: "🍰" },
  { level: 40, name: "Wedding Cake", emoji: "🎂" },
  { level: 50, name: "Master Baker", emoji: "👩‍🍳" },
];
