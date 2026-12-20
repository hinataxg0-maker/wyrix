'use strict';

const CATEGORIES = Object.freeze({
  updates: { label: 'Updates', color: 0x8294a8 },
  events: { label: 'Events', color: 0x9b86c8 },
  giveaways: { label: 'Giveaways', color: 0xc59b63 },
  news: { label: 'News', color: 0x7b9d91 },
  media: { label: 'Media', color: 0x9b9b9b }
});

const MANAGE_GUILD = 0x20;
const ADMINISTRATOR = 0x8;
const MANAGE_ROLES = 0x10000000;
const VIEW_CHANNEL = 0x400;
const SEND_MESSAGES = 0x800;
const READ_MESSAGE_HISTORY = 0x10000;

const categoryChoices = Object.entries(CATEGORIES).map(([value, item]) => ({
  name: item.label,
  value
}));

const commands = [
  {
    name: 'wyrix-roles',
    description: 'Create the WYRIX notification role panel',
    type: 1,
    options: [{
      type: 1,
      name: 'setup',
      description: 'Create the five self-service notification roles and panel'
    }]
  },
  {
    name: 'wyrix-watch',
    description: 'Manage channels that trigger WYRIX notifications',
    type: 1,
    options: [
      {
        type: 1,
        name: 'add',
        description: 'Watch an announcement channel',
        options: [
          { type: 7, name: 'channel', description: 'Announcement channel to monitor', required: true, channel_types: [0, 5] },
          { type: 3, name: 'category', description: 'Notification role to mention', required: true, choices: categoryChoices }
        ]
      },
      {
        type: 1,
        name: 'remove',
        description: 'Stop watching a channel',
        options: [
          { type: 7, name: 'channel', description: 'Channel to stop monitoring', required: true, channel_types: [0, 5] }
        ]
      },
      {
        type: 1,
        name: 'list',
        description: 'List monitored channels in this server'
      }
    ]
  }
];

function ensureSchema(db) {
  if (!db || typeof db.exec !== 'function' || typeof db.prepare !== 'function') {
    throw new Error('database-required');
  }
  db.exec(
    'CREATE TABLE IF NOT EXISTS wyrix_community_roles (' +
    'guild_id TEXT NOT NULL, category TEXT NOT NULL, role_id TEXT NOT NULL, updated_at INTEGER NOT NULL, ' +
    'PRIMARY KEY (guild_id, category));' +
    'CREATE TABLE IF NOT EXISTS wyrix_watch_channels (' +
    'guild_id TEXT NOT NULL, channel_id TEXT NOT NULL, category TEXT NOT NULL, ' +
    'enabled INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL, ' +
    'PRIMARY KEY (guild_id, channel_id));'
  );
}

function hasPermission(permissions, flag) {
  try { return Boolean(permissions?.has(flag)); }
  catch { return false; }
}

function isGuildManager(interaction) {
  return hasPermission(interaction.memberPermissions, MANAGE_GUILD) ||
    hasPermission(interaction.memberPermissions, ADMINISTRATOR);
}

function ephemeral(content) {
  return { content, flags: 64, allowedMentions: { parse: [] } };
}

async function reply(interaction, content) {
  const payload = ephemeral(content);
  if (interaction.deferred || interaction.replied) return interaction.editReply(payload);
  return interaction.reply(payload);
}

function roleRecord(db, guildId, category) {
  return db.prepare(
    'SELECT role_id FROM wyrix_community_roles WHERE guild_id = ? AND category = ?'
  ).get(guildId, category);
}

function saveRole(db, guildId, category, roleId) {
  db.prepare(
    'INSERT INTO wyrix_community_roles (guild_id, category, role_id, updated_at) VALUES (?, ?, ?, ?) ' +
    'ON CONFLICT(guild_id, category) DO UPDATE SET role_id = excluded.role_id, updated_at = excluded.updated_at'
  ).run(guildId, category, roleId, Date.now());
}

async function setupRolePanel(interaction, db) {
  if (!interaction.guild || !interaction.channel) return reply(interaction, 'Run this command inside a Discord server text channel.');
  if (!isGuildManager(interaction)) return reply(interaction, 'You need Manage Server permission to configure WYRIX roles.');

  await interaction.deferReply({ flags: 64 });
  const guild = interaction.guild;
  const me = guild.members.me || await guild.members.fetchMe();
  if (!hasPermission(me.permissions, MANAGE_ROLES) && !hasPermission(me.permissions, ADMINISTRATOR)) {
    return interaction.editReply(ephemeral('The bot needs Manage Roles permission. Move its highest role above the notification roles.'));
  }

  try {
    for (const [category, item] of Object.entries(CATEGORIES)) {
      let role = guild.roles.cache.find(r => r.name.toLowerCase() === item.label.toLowerCase());
      if (!role) {
        role = await guild.roles.create({
          name: item.label,
          color: item.color,
          permissions: [],
          mentionable: true,
          reason: 'WYRIX self-service notification roles'
        });
      } else {
        if (me.roles.highest.comparePositionTo(role) <= 0) {
          throw new Error('role-hierarchy');
        }
        if (!role.mentionable) await role.setMentionable(true, 'WYRIX notification role');
      }
      saveRole(db, guild.id, category, role.id);
    }

    const components = [{
      type: 1,
      components: Object.entries(CATEGORIES).map(([category, item]) => ({
        type: 2,
        style: 2,
        custom_id: 'wyrix:role:' + category,
        label: item.label
      }))
    }];
    const panel = await interaction.channel.send({
      embeds: [{
        title: 'WYRIX · Notification roles',
        description: 'Choose the notifications you want to receive. Press a button again to remove that role.\n\nYour choices are saved to your Discord account.',
        color: 0x929ba8,
        footer: { text: 'WYRIX · Community preferences' }
      }],
      components,
      allowedMentions: { parse: [] }
    });
    await interaction.editReply(ephemeral('Notification panel created: ' + panel.url));
  } catch (error) {
    const message = error.message === 'role-hierarchy'
      ? 'A notification role is above the bot role. Move the bot role higher, then run /wyrix-roles setup again.'
      : 'Could not create the role panel. Check Manage Roles and channel permissions, then try again.';
    await interaction.editReply(ephemeral(message));
  }
}

function channelPermissions(channel, member) {
  try { return channel.permissionsFor(member); }
  catch { return null; }
}

async function handleWatchCommand(interaction, db) {
  if (!interaction.guild) return reply(interaction, 'Run this command inside a Discord server.');
  if (!isGuildManager(interaction)) return reply(interaction, 'You need Manage Server permission to configure monitored channels.');

  const action = interaction.options.getSubcommand();
  if (action === 'add') {
    const channel = interaction.options.getChannel('channel', true);
    const category = interaction.options.getString('category', true);
    if (!CATEGORIES[category]) return reply(interaction, 'Invalid notification category.');
    const role = roleRecord(db, interaction.guildId, category);
    if (!role) return reply(interaction, 'Run /wyrix-roles setup first to create the notification roles.');
    const me = interaction.guild.members.me || await interaction.guild.members.fetchMe();
    const perms = channelPermissions(channel, me);
    if (!channel.isTextBased?.() || !perms ||
      !hasPermission(perms, VIEW_CHANNEL) ||
      !hasPermission(perms, SEND_MESSAGES) ||
      !hasPermission(perms, READ_MESSAGE_HISTORY)) {
      return reply(interaction, 'The bot needs View Channel, Read Message History and Send Messages in that channel.');
    }
    db.prepare(
      'INSERT INTO wyrix_watch_channels (guild_id, channel_id, category, enabled, created_at) VALUES (?, ?, ?, 1, ?) ' +
      'ON CONFLICT(guild_id, channel_id) DO UPDATE SET category = excluded.category, enabled = 1'
    ).run(interaction.guildId, channel.id, category, Date.now());
    return reply(interaction, 'Monitoring enabled for #' + channel.name + '. New posts will notify the ' + CATEGORIES[category].label + ' role.');
  }

  if (action === 'remove') {
    const channel = interaction.options.getChannel('channel', true);
    const result = db.prepare(
      'DELETE FROM wyrix_watch_channels WHERE guild_id = ? AND channel_id = ?'
    ).run(interaction.guildId, channel.id);
    return reply(interaction, result.changes
      ? 'Monitoring disabled for #' + channel.name + '.'
      : 'That channel was not being monitored.');
  }

  const rows = db.prepare(
    'SELECT channel_id, category FROM wyrix_watch_channels WHERE guild_id = ? AND enabled = 1 ORDER BY created_at'
  ).all(interaction.guildId);
  if (!rows.length) return reply(interaction, 'No monitored channels configured in this server.');
  const lines = rows.map(row =>
    '<#' + row.channel_id + '> → ' + (CATEGORIES[row.category]?.label || row.category)
  );
  return reply(interaction, ('**WYRIX monitored channels**\n' + lines.join('\n')).slice(0, 1900));
}

async function handleRoleButton(interaction, db) {
  const category = interaction.customId.slice('wyrix:role:'.length);
  if (!CATEGORIES[category] || !interaction.guild) {
    await reply(interaction, 'This WYRIX role panel is not valid in this server.');
    return true;
  }
  const row = roleRecord(db, interaction.guildId, category);
  if (!row) {
    await reply(interaction, 'The role panel needs to be recreated with /wyrix-roles setup.');
    return true;
  }
  try {
    const member = await interaction.guild.members.fetch(interaction.user.id);
    const role = interaction.guild.roles.cache.get(row.role_id) ||
      await interaction.guild.roles.fetch(row.role_id);
    if (!role) throw new Error('role-missing');
    if (member.roles.cache.has(role.id)) {
      await member.roles.remove(role, 'WYRIX notification preference');
      await reply(interaction, 'Removed the ' + CATEGORIES[category].label + ' role.');
    } else {
      await member.roles.add(role, 'WYRIX notification preference');
      await reply(interaction, 'You will now receive ' + CATEGORIES[category].label + ' notifications.');
    }
  } catch {
    await reply(interaction, 'Could not update your role. Ask a server administrator to check the bot role hierarchy and Manage Roles permission.');
  }
  return true;
}

async function handleInteraction(interaction, db) {
  const isRoleButton = interaction.isButton?.() &&
    interaction.customId?.startsWith('wyrix:role:');
  const isRoleCommand = interaction.isChatInputCommand?.() &&
    interaction.commandName === 'wyrix-roles';
  const isWatchCommand = interaction.isChatInputCommand?.() &&
    interaction.commandName === 'wyrix-watch';
  if (!isRoleButton && !isRoleCommand && !isWatchCommand) return false;

  try {
    ensureSchema(db);
    if (isRoleButton) return handleRoleButton(interaction, db);
    if (isRoleCommand) {
      if (interaction.options.getSubcommand() !== 'setup') {
        await reply(interaction, 'Unknown WYRIX roles action.');
        return true;
      }
      await setupRolePanel(interaction, db);
      return true;
    }
    await handleWatchCommand(interaction, db);
    return true;
  } catch (error) {
    console.warn('[WYRIX community] interaction failed:', error.message);
    await reply(interaction, 'WYRIX community settings are temporarily unavailable. Check the bot database and permissions.');
    return true;
  }
}

async function handleMessageCreate(message, db, clientUserId) {
  if (!message?.guild || !message.channel || !message.author || message.author.id === clientUserId) return false;
  const watch = db.prepare(
    'SELECT category FROM wyrix_watch_channels WHERE guild_id = ? AND channel_id = ? AND enabled = 1'
  ).get(message.guild.id, message.channel.id);
  if (!watch || !CATEGORIES[watch.category]) return false;
  const role = roleRecord(db, message.guild.id, watch.category);
  if (!role) return false;

  try {
    await message.channel.send({
      content: '<@&' + role.role_id + '> **New ' + CATEGORIES[watch.category].label + ' post**\n' + message.url,
      allowedMentions: { parse: [], roles: [role.role_id] }
    });
    return true;
  } catch (error) {
    console.warn('[WYRIX community] notification failed:', error.message);
    return false;
  }
}

function attach(client, db) {
  ensureSchema(db);
  const listener = message => {
    void handleMessageCreate(message, db, client.user?.id);
  };
  client.on('messageCreate', listener);
  return () => client.off('messageCreate', listener);
}

module.exports = {
  commands,
  categories: CATEGORIES,
  ensureSchema,
  handleInteraction,
  handleMessageCreate,
  attach
};
