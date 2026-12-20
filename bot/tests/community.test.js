import test from 'node:test';
import assert from 'node:assert/strict';
import community from '../community.cjs';

function makeDb(route, roleId) {
  return {
    prepare(sql) {
      if (sql.includes('SELECT target_guild_id')) return { all: () => route ? [route] : [] };
      if (sql.includes('SELECT role_id')) return { get: () => roleId ? { role_id: roleId } : undefined };
      throw new Error('Unexpected SQL in test: ' + sql);
    }
  };
}

test('exports WYRIX self-role and cross-server watch commands', () => {
  assert.deepEqual(community.commands.map(command => command.name), ['wyrix-roles', 'wyrix-watch']);
  assert.deepEqual(Object.keys(community.categories), ['updates', 'events', 'giveaways', 'news', 'media']);
  const setup = community.commands.find(command => command.name === 'wyrix-roles');
  assert.equal(setup.options[0].name, 'setup');
  const watch = community.commands.find(command => command.name === 'wyrix-watch');
  assert.deepEqual(watch.options.map(option => option.name), ['add', 'remove', 'list']);
});

test('relays a watched post and only pings the configured category role', async () => {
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
    source_guild_id: '800000000000000001',
    source_channel_id: '800000000000000002',
    target_channel_id: targetChannel.id,
    category: 'events'
  };
  const db = makeDb(route, '900000000000000003');
  const message = {
    guild: { id: route.source_guild_id, name: 'Game News' },
    channel: { id: route.source_channel_id },
    author: { id: '800000000000000004' },
    client,
    content: 'Private message text must not be relayed',
    url: 'https://discord.com/channels/800000000000000001/800000000000000002/800000000000000005'
  };

  const result = await community.handleMessageCreate(message, db, '700000000000000001');
  assert.equal(result, true);
  assert.equal(sent.length, 1);
  assert.match(sent[0].content, /New Events post/);
  assert.match(sent[0].content, /discord\.com\/channels/);
  assert.doesNotMatch(sent[0].content, /Private message text/);
  assert.deepEqual(sent[0].allowedMentions, { parse: [], roles: ['900000000000000003'] });
});

test('does not relay messages sent by the bot itself', async () => {
  const db = makeDb({
    target_guild_id: '900000000000000002',
    source_guild_id: '800000000000000001',
    source_channel_id: '800000000000000002',
    target_channel_id: '900000000000000001',
    category: 'events'
  }, '900000000000000003');
  const result = await community.handleMessageCreate({
    guild: { id: '800000000000000001' },
    channel: { id: '800000000000000002' },
    author: { id: 'bot' }
  }, db, 'bot');
  assert.equal(result, false);
});
