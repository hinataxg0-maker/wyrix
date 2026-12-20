'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const community = require('./community.cjs');

function makeDb(route, role) {
  return {
    prepare(sql) {
      if (sql.includes('SELECT target_guild_id')) return { all: () => route ? [route] : [] };
      if (sql.includes('SELECT role_id')) return { get: () => role ? { role_id: role } : undefined };
      throw new Error('Unexpected SQL in test: ' + sql);
    }
  };
}

test('exports the self-role and channel-watch slash commands', () => {
  assert.deepEqual(community.commands.map(command => command.name), ['wyrix-roles', 'wyrix-watch']);
  assert.deepEqual(Object.keys(community.categories), ['updates', 'events', 'giveaways', 'news', 'media']);
});

test('relays a watched source post and explicitly mentions only its selected role', async () => {
  const sent = [];
  const targetChannel = {
    id: '900000000000000001',
    isTextBased: () => true,
    permissionsFor: () => ({ has: () => true }),
    send: async payload => { sent.push(payload); }
  };
  const targetGuild = {
    id: '900000000000000002',
    name: 'WYRIX Community',
    channels: { cache: new Map([[targetChannel.id, targetChannel]]) },
    members: { me: {} }
  };
  const client = {
    guilds: {
      cache: new Map([[targetGuild.id, targetGuild]]),
      fetch: async () => targetGuild
    }
  };
  const route = {
    target_guild_id: targetGuild.id,
    target_channel_id: targetChannel.id,
    category: 'events'
  };
  const db = makeDb(route, '900000000000000003');
  const message = {
    guild: { id: '800000000000000001', name: 'Game News' },
    channel: { id: '800000000000000002' },
    author: { id: '800000000000000004' },
    client,
    url: 'https://discord.com/channels/800000000000000001/800000000000000002/800000000000000005'
  };

  const result = await community.handleMessageCreate(message, db, '700000000000000001');
  assert.equal(result, true);
  assert.equal(sent.length, 1);
  assert.match(sent[0].content, /New Events post/);
  assert.match(sent[0].content, /discord\.com\/channels/);
  assert.deepEqual(sent[0].allowedMentions, { parse: [], roles: ['900000000000000003'] });
});

test('does not relay the bot own messages', async () => {
  const db = makeDb({ target_guild_id: '1', target_channel_id: '2', category: 'events' }, '3');
  const result = await community.handleMessageCreate({
    guild: { id: '4' }, channel: { id: '5' }, author: { id: 'bot' }
  }, db, 'bot');
  assert.equal(result, false);
});
