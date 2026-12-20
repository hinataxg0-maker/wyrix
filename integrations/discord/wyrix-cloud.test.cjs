'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const cloud = require('./wyrix-cloud.cjs');

test('/download publishes the shared announcement in the channel', async () => {
  let response;
  const interaction = {
    isChatInputCommand: () => true,
    commandName: 'download',
    reply: async payload => { response = payload; }
  };

  assert.equal(await cloud.handleDownload(interaction), true);
  assert.equal(response.flags, undefined, 'the public announcement must not use the ephemeral flag');
  assert.equal(response.embeds[0].title, 'WYRIX Desktop');
  assert.equal(response.components[0].components[0].custom_id, 'wyrix:download:key');
});

test('the key submission and signed download link remain private', async () => {
  let deferred;
  let edited;
  const key = 'private-test-key';
  const grant = 'a'.repeat(64);
  const interaction = {
    isChatInputCommand: () => false,
    isButton: () => false,
    isModalSubmit: () => true,
    customId: 'wyrix:download:modal',
    user: { id: '12345678901234567' },
    fields: { getTextInputValue: name => name === 'key' ? key : '' },
    deferReply: async payload => { deferred = payload; },
    editReply: async payload => { edited = payload; }
  };

  assert.equal(await cloud.handleDownload(
    interaction,
    async payload => {
      assert.equal(payload.action, 'download');
      assert.equal(payload.key, key);
      return {
        url: 'https://wyrix.online/download?grant=' + grant + '&version=0.7.0',
        expires_at: 1900000000,
        release: { version: '0.7.0' }
      };
    },
    () => 'https://wyrix.online'
  ), true);

  assert.equal(deferred.flags, 64, 'the personal key result must remain ephemeral');
  assert.match(edited.content, /Download privado/);
  assert.equal(edited.content.includes(key), false);
  assert.equal(edited.components[0].components[0].url, 'https://wyrix.online/download?grant=' + grant + '&version=0.7.0');
});
