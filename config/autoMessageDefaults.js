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
        form: "fishing",
        description: "- What level is your fishing?\n- How many fishing spots do you have available?",
      },
      {
        title: "Town (Level 34+)",
        form: "town",
        description: "- What is your current Town reputation level?",
      },
      {
        title: "Stacking",
        form: "stacking",
        description:
          "- Are you familiar with stacking for derby tasks?\n- If yes, please briefly explain how you would prepare and use a stack during the derby.",
      },
      {
        title: "Derby experience",
        form: "derby",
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

// Answer forms of the application ticket (modal fields; label max 45 chars).
export const APPLICATION_FORMS = {
  fishing: {
    title: "Fishing answers",
    fields: [
      { id: "level", label: "Fishing level", question: "What level is your fishing?" },
      { id: "spots", label: "Fishing spots available", question: "How many fishing spots do you have available?" },
    ],
  },
  town: {
    title: "Town answers",
    fields: [{ id: "rep", label: "Town reputation level", question: "What is your current Town reputation level?" }],
  },
  stacking: {
    title: "Stacking answers",
    fields: [
      { id: "familiar", label: "Familiar with stacking? (yes/no)", question: "Are you familiar with stacking for derby tasks?" },
      {
        id: "plan",
        label: "How would you prepare and use a stack?",
        question: "How would you prepare and use a stack during the derby?",
        paragraph: true,
        optional: true,
      },
    ],
  },
  derby: {
    title: "Derby experience answers",
    fields: [
      { id: "time", label: "Time to finish all derby tasks", question: "How long does it usually take you to complete all of your derby tasks?" },
      { id: "points", label: "Comfortable with 320-point tasks only?", question: "Are you comfortable completing only 320-point tasks?" },
      { id: "delay", label: "Comfortable with the 14-hour delayed start?", question: "Are you comfortable following our 14-hour delayed start?" },
    ],
  },
};

for (const type of Object.values(AUTO_MESSAGE_TYPES)) {
  if (type.embeds && type.default === undefined) {
    type.default = type.embeds.map((e) => [e.title && `**${e.title}**`, e.description].filter(Boolean).join("\n")).join("\n\n");
  }
}

// Messages for a ticket auto message: a staff override is one plain-text message,
// otherwise one message per embed (with an "Answer" button if the embed has a form) or the plain default.
export function buildAutoMessagePayloads(key, override) {
  if (override != null) return [{ content: override }];
  const type = AUTO_MESSAGE_TYPES[key];
  if (!type.embeds) return [{ content: type.default }];
  return type.embeds.map(({ form, ...embed }) => {
    const payload = { embeds: [{ ...embed, color: PANEL_COLOR }] };
    if (form) {
      payload.components = [
        {
          type: 1,
          components: [{ type: 2, style: 2, label: "Answer", custom_id: `ticket:answer:${form}` }],
        },
      ];
    }
    return payload;
  });
}
