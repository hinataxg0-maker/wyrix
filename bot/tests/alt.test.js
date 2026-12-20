import test from 'node:test';
import assert from 'node:assert/strict';
process.env.WYRIX_DB_PATH=':memory:';
process.env.ALT_ENCRYPTION_KEY='ab'.repeat(32);
const alt=await import('../alt.js');
test('Alt passwords are encrypted and decrypt with the configured key',()=>{const enc=alt.encryptPassword('secret-password');assert.notEqual(enc,'secret-password');assert.match(enc,/^v1:/);assert.equal(alt.decryptPassword(enc),'secret-password');});
test('Alt duration parser accepts at most ten days',()=>{assert.equal(alt.parseRemaining('10 days'),14400);assert.equal(alt.parseRemaining('2d 4h'),3120);assert.equal(alt.parseRemaining('0'),0);assert.equal(alt.parseRemaining('11 days'),null);assert.equal(alt.parseRemaining('not a duration'),null);});
