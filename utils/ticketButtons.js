// The buttons under the first message of every ticket.
import { ActionRowBuilder, ButtonBuilder, ButtonStyle } from "discord.js";
import { fetchConversation } from "./ticketLog.js";
import { getAllTickets, updateTicket } from "./ticketStore.js";

const OLD_BUTTON = "ticket:claim"; // "I'll take this", no longer used

// more: further buttons (e.g. "Remove warning").
export const ticketRow = (...more) =>
  new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId("ticket:close").setLabel("Close Ticket").setStyle(ButtonStyle.Danger), ...more);

// The rows of a message without the old button; rows that would be empty are left out.
export const withoutOldButton = (rows) =>
  rows
    .map((row) => row.components.filter((c) => c.customId !== OLD_BUTTON))
    .filter((buttons) => buttons.length)
    .map((buttons) => new ActionRowBuilder().addComponents(buttons.map((c) => ButtonBuilder.from(c.toJSON()))));

// At start, once per ticket: takes the old button out of tickets that were opened with it.
export async function removeOldButtons(guild) {
  for (const [channelId, ticket] of Object.entries(getAllTickets())) {
    const channel = guild.channels.cache.get(channelId);
    if (ticket.guildId !== guild.id || ticket.oldButtonGone || !channel) continue;
    try {
      const old = (await fetchConversation(channel)).filter((m) => m.author.id === guild.client.user.id && m.components.some((row) => row.components?.some((c) => c.customId === OLD_BUTTON)));
      for (const message of old) await message.edit({ components: withoutOldButton(message.components) });
      updateTicket(channelId, (t) => (t.oldButtonGone = true));
    } catch (error) {
      console.error(`Failed to update the buttons of ticket ${channelId}:`, error.message);
    }
  }
}
