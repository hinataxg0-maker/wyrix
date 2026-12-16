import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags,
  ModalBuilder, TextInputBuilder, TextInputStyle,
} from 'discord.js';
import {db} from './db.js';

const addButton = 'wyrix:alt:add';
const addModal = 'wyrix:alt:form';

db.exec(`CREATE TABLE IF NOT EXISTS alt_accounts (
  guild TEXT NOT NULL,
  nick TEXT COLLATE NOCASE NOT NULL,
  unlock_at INTEGER NOT NULL,
  PRIMARY KEY (guild, nick)
)`);

function isOwner(interaction) {
  return interaction.user.id === process.env.OWNER_ID
    && Boolean(interaction.member?.roles?.cache?.has(process.env.OWNER_ROLE_ID));
}

function canUse(interaction) {
  if (interaction.guildId !== process.env.GUILD_ID) return false;
  return isOwner(interaction);
}

function input(id, label, maxLength, placeholder, required = true) {
  return new ActionRowBuilder().addComponents(
    new TextInputBuilder().setCustomId(id).setLabel(label)
      .setPlaceholder(placeholder).setStyle(TextInputStyle.Short)
      .setMaxLength(maxLength).setRequired(required),
  );
}

function panel(interaction, notice = '') {
  const guild = interaction.guildId;
  const accounts = db.prepare(
    'SELECT nick, unlock_at FROM alt_accounts WHERE guild=? ORDER BY unlock_at, nick LIMIT 21',
  ).all(guild);
  const lines = accounts.slice(0, 20).map(({nick, unlock_at}) => {
    const seconds = Math.floor(unlock_at / 1000);
    const status = unlock_at <= Date.now() ? 'Unlocked' : `Unlocks <t:${seconds}:R>`;
    return `**${nick}** · ${status}`;
  });
  if (accounts.length > 20) lines.push('Showing the first 20 accounts by unlock time.');
  return {
    embeds: [{
      title: 'Alt Accounts',
      description: [notice, lines.join('\n') || 'No alt accounts yet.'].filter(Boolean).join('\n\n'),
      color: 0xbfc2cc,
    }],
    components: [new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(addButton).setLabel('Add or Update Alt')
        .setStyle(ButtonStyle.Primary),
    )],
    allowedMentions: {parse: []},
  };
}

function parseRemaining(value) {
  let rest = value.trim().toLowerCase();
  if (rest === '0') return 0;
  if (!rest) return null;

  let total = 0;
  while (rest) {
    const part = /^(\d{1,5})\s*(days?|dias?|d|hours?|horas?|h|minutes?|minutos?|min|m)(?=\s|\d|$)/.exec(rest);
    if (!part) return null;
    total += Number(part[1]) * {d: 1440, h: 60, m: 1}[part[2][0]];
    if (total > 14400) return null;
    rest = rest.slice(part[0].length).trimStart();
  }
  return total;
}

export async function openAlt(interaction) {
  await interaction.editReply(canUse(interaction)
    ? panel(interaction)
    : {content: 'Owner only.'});
}

export function isAltComponent(interaction) {
  return (interaction.isButton() && interaction.customId === addButton)
    || (interaction.isModalSubmit() && interaction.customId === addModal);
}

export async function handleAltComponent(interaction) {
  if (!canUse(interaction)) {
    await interaction.reply({content: 'Owner only.', flags: MessageFlags.Ephemeral});
    return;
  }

  if (interaction.isButton()) {
    const modal = new ModalBuilder().setCustomId(addModal).setTitle('Add or Update Alt');
    modal.addComponents(
      input('nick', 'Account username', 20, 'Example: MyAltAccount'),
      input('remaining', 'Time remaining', 40, 'Example: 3 days, 12h or 2d 4h'),
    );
    await interaction.showModal(modal);
    return;
  }

  const nick = interaction.fields.getTextInputValue('nick').trim();
  const minutes = parseRemaining(interaction.fields.getTextInputValue('remaining'));
  if (!/^[A-Za-z0-9_]{3,20}$/.test(nick) || minutes === null) {
    await interaction.reply({
      content: 'Enter a 3–20 character username and a duration up to 10 days, such as 3 days, 12h, 2d 4h, or 0.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  db.prepare(`INSERT INTO alt_accounts (guild, nick, unlock_at) VALUES (?, ?, ?)
    ON CONFLICT(guild, nick) DO UPDATE SET unlock_at=excluded.unlock_at`)
    .run(interaction.guildId, nick, Date.now() + minutes * 60_000);

  await interaction.update(panel(interaction, 'Alt saved.'));
}
