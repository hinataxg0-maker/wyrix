'use strict';

const CATEGORIES = Object.freeze({
  updates: { label: 'Updates', color: 0x8294a8 },
  events: { label: 'Events', color: 0x9b86c8 },
  giveaways: { label: 'Giveaways', color: 0xc59b63 },
  news: { label: 'News', color: 0x7b9d91 },
  media: { label: 'Media', color: 0x9b9b9b }
});
const MANAGE_GUILD = 0x20, ADMINISTRATOR = 0x8, MANAGE_ROLES = 0x10000000;
const VIEW_CHANNEL = 0x400, SEND_MESSAGES = 0x800, READ_MESSAGE_HISTORY = 0x10000;
const idPattern = /^\d{17,20}$/;
const categoryChoices = Object.entries(CATEGORIES).map(([value, item]) => ({ name: item.label, value }));

const commands = [
  { name: 'wyrix-roles', description: 'Create the WYRIX notification role panel', type: 1,
    options: [{ type: 1, name: 'setup', description: 'Create the five self-service notification roles and panel' }] },
  { name: 'wyrix-watch', description: 'Relay announcements from other Discord servers to this server', type: 1,
    options: [
      { type: 1, name: 'add', description: 'Monitor a source channel and notify this server', options: [
        { type: 3, name: 'source_guild_id', description: 'Server ID from the source channel link', required: true, min_length: 17, max_length: 20 },
        { type: 3, name: 'source_channel_id', description: 'Channel ID from the source channel link', required: true, min_length: 17, max_length: 20 },
        { type: 3, name: 'category', description: 'Notification role to mention here', required: true, choices: categoryChoices },
        { type: 7, name: 'destination', description: 'Notification channel (defaults to this channel)', required: false, channel_types: [0, 5] }
      ]},
      { type: 1, name: 'remove', description: 'Stop relaying a source channel to this server', options: [
        { type: 3, name: 'source_guild_id', description: 'Source server ID', required: true, min_length: 17, max_length: 20 },
        { type: 3, name: 'source_channel_id', description: 'Source channel ID', required: true, min_length: 17, max_length: 20 }
      ]},
      { type: 1, name: 'list', description: 'List source channels relayed to this server' }
    ]}
];

function ensureSchema(db) {
  if (!db || typeof db.exec !== 'function' || typeof db.prepare !== 'function') throw new Error('database-required');
  db.exec(
    'CREATE TABLE IF NOT EXISTS wyrix_community_roles (' +
    'guild_id TEXT NOT NULL, category TEXT NOT NULL, role_id TEXT NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY (guild_id, category));' +
    'CREATE TABLE IF NOT EXISTS wyrix_channel_routes (' +
    'target_guild_id TEXT NOT NULL, source_guild_id TEXT NOT NULL, source_channel_id TEXT NOT NULL, target_channel_id TEXT NOT NULL, ' +
    'category TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL, ' +
    'PRIMARY KEY (target_guild_id, source_guild_id, source_channel_id));'
  );
}
function hasPermission(permissions, flag) { try { return Boolean(permissions?.has(flag)); } catch { return false; } }
function isGuildManager(i) {
  return hasPermission(i.memberPermissions, MANAGE_GUILD) || hasPermission(i.memberPermissions, ADMINISTRATOR);
}
function ephemeral(content) { return { content, flags: 64, allowedMentions: { parse: [] } }; }
async function reply(i, content) {
  const payload = ephemeral(content);
  return i.deferred || i.replied ? i.editReply(payload) : i.reply(payload);
}
function roleRecord(db, guildId, category) {
  return db.prepare('SELECT role_id FROM wyrix_community_roles WHERE guild_id = ? AND category = ?').get(guildId, category);
}
function saveRole(db, guildId, category, roleId) {
  db.prepare('INSERT INTO wyrix_community_roles (guild_id, category, role_id, updated_at) VALUES (?, ?, ?, ?) ' +
    'ON CONFLICT(guild_id, category) DO UPDATE SET role_id = excluded.role_id, updated_at = excluded.updated_at')
    .run(guildId, category, roleId, Date.now());
}
function channelPermissions(channel, member) { try { return channel.permissionsFor(member); } catch { return null; } }
async function fetchGuild(client, id) { return client.guilds.cache.get(id) || client.guilds.fetch(id); }
async function fetchChannel(guild, id) { return guild.channels.cache.get(id) || guild.channels.fetch(id); }

async function setupRolePanel(i, db) {
  if (!i.guild || !i.channel) return reply(i, 'Run this command inside a Discord server text channel.');
  if (!isGuildManager(i)) return reply(i, 'You need Manage Server permission to configure WYRIX roles.');
  await i.deferReply({ flags: 64 });
  const guild = i.guild;
  const me = guild.members.me || await guild.members.fetchMe();
  if (!hasPermission(me.permissions, MANAGE_ROLES) && !hasPermission(me.permissions, ADMINISTRATOR))
    return i.editReply({ content: 'The bot needs Manage Roles permission. Move its highest role above the notification roles.' });

  try {
    for (const [category, item] of Object.entries(CATEGORIES)) {
      let role = guild.roles.cache.find(r => r.name.toLowerCase() === item.label.toLowerCase());
      if (!role) role = await guild.roles.create({
        name: item.label, color: item.color, permissions: [], mentionable: true,
        reason: 'WYRIX self-service notification roles'
      });
      else {
        if (me.roles.highest.comparePositionTo(role) <= 0) throw new Error('role-hierarchy');
        if (!role.mentionable) await role.setMentionable(true, 'WYRIX notification role');
      }
      saveRole(db, guild.id, category, role.id);
    }
    const components = [{ type: 1, components: Object.entries(CATEGORIES).map(([category, item]) => ({
      type: 2, style: 2, custom_id: 'wyrix:role:' + category, label: item.label
    })) }];
    const panel = await i.channel.send({
      embeds: [{
        title: 'WYRIX · Notification roles',
        description: 'Choose the notifications you want to receive. Press a button again to remove that role.\n\nYour choices are saved to your Discord account.',
        color: 0x929ba8, footer: { text: 'WYRIX · Community preferences' }
      }],
      components, allowedMentions: { parse: [] }
    });
    await i.editReply({ content: 'Notification panel created: ' + panel.url, allowedMentions: { parse: [] } });
  } catch (error) {
    const message = error.message === 'role-hierarchy'
      ? 'A notification role is above the bot role. Move the bot role higher, then run /wyrix-roles setup again.'
      : 'Could not create the role panel. Check Manage Roles and channel permissions, then try again.';
    await i.editReply({ content: message, allowedMentions: { parse: [] } });
  }
}

async function handleWatchCommand(i, db) {
  if (!i.guild) return reply(i, 'Run this command inside the server that should receive notifications.');
  if (!isGuildManager(i)) return reply(i, 'You need Manage Server permission to configure monitored channels.');
  const action = i.options.getSubcommand();

  if (action === 'add') {
    const sourceGuildId = i.options.getString('source_guild_id', true);
    const sourceChannelId = i.options.getString('source_channel_id', true);
    const category = i.options.getString('category', true);
    const destination = i.options.getChannel('destination') || i.channel;
    if (!idPattern.test(sourceGuildId) || !idPattern.test(sourceChannelId) || !CATEGORIES[category])
      return reply(i, 'Invalid source server, channel or category.');
    if (!roleRecord(db, i.guildId, category))
      return reply(i, 'Run /wyrix-roles setup first in this server to create the notification roles.');

    let sourceGuild, sourceChannel;
    try {
      sourceGuild = await fetchGuild(i.client, sourceGuildId);
      sourceChannel = await fetchChannel(sourceGuild, sourceChannelId);
    } catch {
      return reply(i, 'The bot cannot access that source server or channel. Invite the bot to the source server and grant View Channel + Read Message History.');
    }
    if (sourceChannel.guildId !== sourceGuildId || !sourceChannel.isTextBased?.())
      return reply(i, 'The source channel ID does not belong to that server or is not a text/announcement channel.');
    const sourceMember = sourceGuild.members.me || await sourceGuild.members.fetchMe();
    const sourcePerms = channelPermissions(sourceChannel, sourceMember);
    if (!sourcePerms || !hasPermission(sourcePerms, VIEW_CHANNEL) || !hasPermission(sourcePerms, READ_MESSAGE_HISTORY))
      return reply(i, 'The bot needs View Channel and Read Message History in the source channel.');

    const targetMember = i.guild.members.me || await i.guild.members.fetchMe();
    const targetPerms = channelPermissions(destination, targetMember);
    if (destination.guildId !== i.guild.id || !destination.isTextBased?.() ||
      !targetPerms || !hasPermission(targetPerms, VIEW_CHANNEL) || !hasPermission(targetPerms, SEND_MESSAGES))
      return reply(i, 'Choose a text channel in this server where the bot can View Channel and Send Messages.');

    db.prepare('INSERT INTO wyrix_channel_routes (target_guild_id, source_guild_id, source_channel_id, target_channel_id, category, enabled, created_at) ' +
      'VALUES (?, ?, ?, ?, ?, 1, ?) ON CONFLICT(target_guild_id, source_guild_id, source_channel_id) DO UPDATE SET ' +
      'target_channel_id = excluded.target_channel_id, category = excluded.category, enabled = 1')
      .run(i.guild.id, sourceGuildId, sourceChannelId, destination.id, category, Date.now());

    return reply(i, 'Watching #' + sourceChannel.name + ' in **' + sourceGuild.name + '**. New posts will be relayed to <#' +
      destination.id + '> and notify the ' + CATEGORIES[category].label + ' role.');
  }

  if (action === 'remove') {
    const sourceGuildId = i.options.getString('source_guild_id', true);
    const sourceChannelId = i.options.getString('source_channel_id', true);
    if (!idPattern.test(sourceGuildId) || !idPattern.test(sourceChannelId)) return reply(i, 'Invalid source server or channel ID.');
    const result = db.prepare('DELETE FROM wyrix_channel_routes WHERE target_guild_id = ? AND source_guild_id = ? AND source_channel_id = ?')
      .run(i.guildId, sourceGuildId, sourceChannelId);
    return reply(i, result.changes ? 'Source channel relay removed.' : 'That source channel was not configured for this server.');
  }

  const rows = db.prepare('SELECT source_guild_id, source_channel_id, target_channel_id, category FROM wyrix_channel_routes ' +
    'WHERE target_guild_id = ? AND enabled = 1 ORDER BY created_at').all(i.guildId);
  if (!rows.length) return reply(i, 'No external source channels are configured.');
  const lines = rows.map(row => row.source_guild_id + '/' + row.source_channel_id + ' → <#' + row.target_channel_id +
    '> · ' + (CATEGORIES[row.category]?.label || row.category));
  return reply(i, ('**WYRIX notification sources**\n' + lines.join('\n')).slice(0, 1900));
}

async function handleRoleButton(i, db) {
  const category = i.customId.slice('wyrix:role:'.length);
  if (!CATEGORIES[category] || !i.guild) { await reply(i, 'This WYRIX role panel is not valid in this server.'); return true; }
  const row = roleRecord(db, i.guildId, category);
  if (!row) { await reply(i, 'The role panel needs to be recreated with /wyrix-roles setup.'); return true; }
  try {
    const member = await i.guild.members.fetch(i.user.id);
    const role = i.guild.roles.cache.get(row.role_id) || await i.guild.roles.fetch(row.role_id);
    if (!role) throw new Error('role-missing');
    if (member.roles.cache.has(role.id)) {
      await member.roles.remove(role, 'WYRIX notification preference');
      await reply(i, 'Removed the ' + CATEGORIES[category].label + ' role.');
    } else {
      await member.roles.add(role, 'WYRIX notification preference');
      await reply(i, 'You will now receive ' + CATEGORIES[category].label + ' notifications.');
    }
  } catch {
    await reply(i, 'Could not update your role. Ask a server administrator to check the bot role hierarchy and Manage Roles permission.');
  }
  return true;
}

async function handleInteraction(i, db) {
  const isRoleButton = i.isButton?.() && i.customId?.startsWith('wyrix:role:');
  const isRoleCommand = i.isChatInputCommand?.() && i.commandName === 'wyrix-roles';
  const isWatchCommand = i.isChatInputCommand?.() && i.commandName === 'wyrix-watch';
  if (!isRoleButton && !isRoleCommand && !isWatchCommand) return false;
  try {
    ensureSchema(db);
    if (isRoleButton) return handleRoleButton(i, db);
    if (isRoleCommand) {
      if (i.options.getSubcommand() !== 'setup') { await reply(i, 'Unknown WYRIX roles action.'); return true; }
      await setupRolePanel(i, db);
      return true;
    }
    await handleWatchCommand(i, db);
    return true;
  } catch (error) {
    console.warn('[WYRIX community] interaction failed:', error.message);
    await reply(i, 'WYRIX community settings are temporarily unavailable. Check the bot database and permissions.');
    return true;
  }
}

async function handleMessageCreate(message, db, clientUserId) {
  if (!message?.guild || !message.channel || !message.author || message.author.id === clientUserId) return false;
  const routes = db.prepare('SELECT target_guild_id, target_channel_id, category FROM wyrix_channel_routes ' +
    'WHERE source_guild_id = ? AND source_channel_id = ? AND enabled = 1').all(message.guild.id, message.channel.id);
  if (!routes.length) return false;
  let sent = 0;
  for (const route of routes) {
    if (!CATEGORIES[route.category]) continue;
    try {
      const targetGuild = await fetchGuild(message.client, route.target_guild_id);
      const targetChannel = await fetchChannel(targetGuild, route.target_channel_id);
      const role = roleRecord(db, route.target_guild_id, route.category);
      if (!role || !targetChannel?.isTextBased?.()) continue;
      const targetMember = targetGuild.members.me || await targetGuild.members.fetchMe();
      const perms = channelPermissions(targetChannel, targetMember);
      if (!perms || !hasPermission(perms, VIEW_CHANNEL) || !hasPermission(perms, SEND_MESSAGES)) continue;
      await targetChannel.send({
        content: '<@&' + role.role_id + '> **New ' + CATEGORIES[route.category].label + ' post** from **' +
          message.guild.name + '**\n' + message.url,
        allowedMentions: { parse: [], roles: [role.role_id] }
      });
      sent++;
    } catch (error) {
      console.warn('[WYRIX community] relay failed:', error.message);
    }
  }
  return sent > 0;
}

function attach(client, db) {
  ensureSchema(db);
  const listener = message => { void handleMessageCreate(message, db, client.user?.id); };
  client.on('messageCreate', listener);
  return () => client.off('messageCreate', listener);
}

module.exports = { commands, categories: CATEGORIES, ensureSchema, handleInteraction, handleMessageCreate, attach };
