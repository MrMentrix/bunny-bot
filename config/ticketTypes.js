export const TICKET_TYPES = {
  "support-services": {
    label: "Support Services",
    channelPrefix: "ticket",
    nameChannelAfterUser: true,
    // Own category; created on the first ticket and remembered under this config key.
    ownCategory: { setting: "support-tickets-category", name: "・ 𝑺𝑼𝑷𝑷𝑶𝑹𝑻 𝑻𝑰𝑪𝑲𝑬𝑻𝑺 ・" },
    staffRoleSettings: ["supporter-role", "moderator-role"],
    pingRoleSettings: ["supporter-role", "moderator-role"],
    logSetting: "ticket-log",
    autoMessageKey: "support-services",
  },
  application: {
    label: "Join Bunny Bakers",
    channelPrefix: "application",
    nameChannelAfterUser: true,
    staffRoleSettings: ["moderator-role"],
    pingRoleSettings: ["moderator-role"],
    usesModal: true,
    logSetting: "application-ticket-log",
    autoMessageKey: "application",
  },
  "join-our-staff": {
    label: "Join our staff",
    channelPrefix: "staff",
    staffRoleSettings: ["moderator-role"],
    pingRoleSettings: ["moderator-role"],
    logSetting: "ticket-log",
    autoMessageKey: "join-our-staff",
  },
  giveaway: {
    label: "Giveaway",
    channelPrefix: "giveaway",
    staffRoleSettings: ["moderator-role"],
    pingRoleSettings: ["moderator-role"],
    usesModal: true,
    logSetting: "ticket-log",
  },
};
