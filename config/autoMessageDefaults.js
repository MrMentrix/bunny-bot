import { PANEL_COLOR } from "./theme.js";

export const AUTO_MESSAGE_TYPES = {
  "support-services": {
    label: "Support Services",
    default:
      "Welcome to Support Services — let us know what you need a hand with and we’ll take it from there.\n\nWhether it’s a question, something you’re unsure about, or something you’d like to report, tell us a little about what’s going on so we know how best to help.\n\nIf your ticket is about another member or a specific situation, please include any relevant details or screenshots so our staff can look into it properly.\n\nSomeone from the team will get back to you as soon as they can.",
  },
  guest: {
    label: "Guest Application",
    default:
      "Welcome to Bunny Bakers!\n\nWe’d love to have you hop in as a guest! You’re welcome to join our games, giveaways and competitions, chat with fellow farmers and enjoy the community without joining one of our neighbourhoods.\n\nA staff member will be along to help you settle in!",
  },
  application: {
    label: "Join our neighbourhood",
    // Default is sent as embeds (one per area); `default` is the plain-text
    // equivalent shown in /auto-message when editing. A staff override wins as plain text.
    embeds: [
      {
        title: "Thank you for applying!",
        description:
          "We'd love to learn a little more about your farm and derby experience so we can find the best neighbourhood for you. Please answer the questions in each box below.",
      },
      {
        title: "Fishing (Level 27+)",
        description: "- What level is your fishing?\n- How many fishing spots do you have available?",
      },
      {
        title: "Town (Level 34+)",
        description: "- What is your current Town reputation level?",
      },
      {
        title: "Stacking",
        description:
          "- Are you familiar with stacking for derby tasks?\n- If yes, please briefly explain how you would prepare and use a stack during the derby.",
      },
      {
        title: "Derby experience",
        description:
          "- How long does it usually take you to complete all of your derby tasks?\n- Are you comfortable completing only 320-point tasks?\n- Are you comfortable following our 14-hour delayed start?",
      },
      {
        description:
          "We look forward to speaking with you soon! Feel free to ask us any questions about our neighbourhoods or derby requirements in the meantime.",
      },
    ],
  },
  "join-our-staff": {
    label: "Join our staff",
    default:
      "Thanks for your interest in joining our staff team! Someone from the team will review your answers and follow up with you soon.",
  },
  "derby-announcement": {
    label: "Derby Announcement",
    default:
      "DERBY DELAY REMINDER\n\nThe derby may be open, but our wait begins now!\n\nPlease hold off on taking any tasks while our 14-hour derby delay is in place.\n\nUntil then, sit tight — we’ll see you at {time}",
  },
  "request-message": {
    label: "Request Message",
    default:
      "24 hours to go until we start our derby!!\n\nIf you’re getting your stacks ready and need a little help, pop your requests below for any ingredients, crops or products you’re missing\n\nHelp out with other requests where you can so everyone can go into derby stocked up and ready! 🐰🧺",
  },
};

for (const type of Object.values(AUTO_MESSAGE_TYPES)) {
  if (type.embeds && type.default === undefined) {
    type.default = type.embeds.map((e) => [e.title && `**${e.title}**`, e.description].filter(Boolean).join("\n")).join("\n\n");
  }
}

// Build the message payload for a ticket auto message: a staff override is plain text,
// otherwise embeds (if the type defines them) or the plain default.
export function buildAutoMessagePayload(key, override) {
  if (override != null) return { content: override };
  const type = AUTO_MESSAGE_TYPES[key];
  if (type.embeds) {
    return { embeds: type.embeds.map((e) => ({ ...e, color: PANEL_COLOR })) };
  }
  return { content: type.default };
}
