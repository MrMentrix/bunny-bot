// Neighbourhoods with derby registration. Add an entry to switch it on for another hood.
export const HOODS = [
  {
    key: "cream",
    name: "CreamBunnies",
    roleId: "1544223386924753006",
    registrationChannel: "creambunnies-registration", // part of the channel name
    rulesChannelId: "1544218002000580648",
  },
];

export const STAFF_CATEGORY_ID = "1548676088341856396";
export const UPCOMING_CHANNEL = "upcoming-events"; // part of the channel name

export const TYPES = {
  normal: "Normal",
  power: "Power",
  chill: "Chill",
  mystery: "Mystery",
  bingo: "Bingo",
  blossom: "Blossom",
  relax: "Relax",
};

export const goalFor = (type) => {
  if (!type) return "to be announced";
  if (type === "power") return "12 tasks / 3,840 points";
  if (type === "chill") return "5 daily tasks, no 14-hour delayed start";
  return "6 tasks / 1,920 points";
};
