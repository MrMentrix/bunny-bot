// The buttons of a ticket: "Close Ticket" and "I'll take this", with which staff show who takes care of it.
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags, PermissionFlagsBits } from "discord.js";
import { TICKET_TYPES } from "../config/ticketTypes.js";
import { getGuildConfig } from "./configStore.js";
import { refreshBoardSoon } from "./ticketBoard.js";
import { fetchConversation } from "./ticketLog.js";
import { getAllTickets, getTicket, updateTicket } from "./ticketStore.js";

const NO_PINGS = { parse: [] };
const flags = MessageFlags.Ephemeral;

const closeButton = () => new ButtonBuilder().setCustomId("ticket:close").setLabel("Close Ticket").setStyle(ButtonStyle.Danger);

// takenBy: display name of the staff member, or null.
export const claimButton = (takenBy = null) =>
  new ButtonBuilder()
    .setCustomId("ticket:claim")
    .setEmoji("🙋")
    .setLabel(takenBy ? `Taken by ${[...takenBy].slice(0, 35).join("")}` : "I'll take this")
    .setStyle(takenBy ? ButtonStyle.Success : ButtonStyle.Primary);

// The row under the first message of every ticket. more: further buttons (e.g. "Remove warning").
export const ticketRow = (...more) => new ActionRowBuilder().addComponents(closeButton(), claimButton(), ...more);

// The rows of a message with a new claim button; it is added after the close button if there is none yet. All other buttons stay.
export function withClaimButton(rows, button) {
  const ids = rows.flatMap((row) => row.components.map((c) => c.customId));
  const target = ids.includes("ticket:claim") ? "ticket:claim" : "ticket:close";
  return rows.map((row) =>
    new ActionRowBuilder().addComponents(
      row.components.flatMap((c) => {
        const same = ButtonBuilder.from(c.toJSON());
        if (c.customId !== target) return [same];
        return target === "ticket:claim" ? [button] : [same, button];
      })
    )
  );
}

export function isTicketStaff(member, ticket) {
  if (member.permissions.has(PermissionFlagsBits.Administrator) || member.permissions.has(PermissionFlagsBits.ManageMessages)) return true;
  const config = getGuildConfig(member.guild.id);
  return TICKET_TYPES[ticket.type].staffRoleSettings.some((key) => config[key] && member.roles.cache.has(config[key]));
}

// The ticket of this channel, or null after telling the person why they can't do that.
async function staffTicket(interaction) {
  const ticket = getTicket(interaction.channelId);
  if (ticket && isTicketStaff(interaction.member, ticket)) return ticket;
  await interaction.reply({ content: ticket ? "Only staff can take care of a ticket." : "This channel isn't a tracked ticket.", flags });
  return null;
}

const setClaim = (channelId, userId) => updateTicket(channelId, (t) => Object.assign(t, { claimedBy: userId, claimedAt: userId ? Date.now() : null }));
const say = (interaction, content) => interaction.channel.send({ content, allowedMentions: NO_PINGS });

export async function handleClaim(interaction) {
  const ticket = await staffTicket(interaction);
  if (!ticket) return;
  const me = interaction.user.id;
  if (ticket.claimedBy && ticket.claimedBy !== me) {
    const takeOver = new ButtonBuilder().setCustomId(`ticket:takeover:${interaction.message.id}`).setLabel("Take over").setEmoji("🙋").setStyle(ButtonStyle.Primary);
    return interaction.reply({
      content: `<@${ticket.claimedBy}> is already taking care of this ticket.`,
      components: [new ActionRowBuilder().addComponents(takeOver)],
      allowedMentions: NO_PINGS,
      flags,
    });
  }
  const release = ticket.claimedBy === me;
  setClaim(interaction.channelId, release ? null : me);
  refreshBoardSoon(interaction.guild, 2000);
  await interaction.update({ components: withClaimButton(interaction.message.components, claimButton(release ? null : interaction.member.displayName)) });
  await say(interaction, release ? `<@${me}> is no longer taking care of this ticket. Another staff member can take it.` : `🙋 <@${me}> will take care of this ticket.`);
}

export async function handleTakeover(interaction) {
  const ticket = await staffTicket(interaction);
  if (!ticket) return;
  const me = interaction.user.id;
  if (ticket.claimedBy === me) return interaction.update({ content: "You are already taking care of this ticket.", components: [] });
  setClaim(interaction.channelId, me);
  refreshBoardSoon(interaction.guild, 2000);
  await interaction.update({ content: "Done, this ticket is yours now.", components: [] });
  await say(interaction, `🙋 <@${me}> will take care of this ticket now.`);
  const message = await interaction.channel.messages.fetch(interaction.customId.split(":")[2]);
  await message.edit({ components: withClaimButton(message.components, claimButton(interaction.member.displayName)) });
}

// At start: tickets that were opened before the claim button existed get it too (once per ticket).
export async function addClaimButtons(guild) {
  for (const [channelId, ticket] of Object.entries(getAllTickets())) {
    const channel = guild.channels.cache.get(channelId);
    if (ticket.guildId !== guild.id || ticket.claimButton || !channel) continue;
    try {
      const has = (message, id) => message.components.some((row) => row.components?.some((c) => c.customId === id));
      const message = (await fetchConversation(channel)).find((m) => m.author.id === guild.client.user.id && has(m, "ticket:close"));
      if (message && !has(message, "ticket:claim")) await message.edit({ components: withClaimButton(message.components, claimButton()) });
      if (!message) console.error(`No close button found in ticket ${channelId}.`);
      updateTicket(channelId, (t) => (t.claimButton = true));
    } catch (error) {
      console.error(`Failed to add the claim button to ticket ${channelId}:`, error.message);
    }
  }
}
