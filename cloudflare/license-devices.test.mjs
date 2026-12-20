import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { issueDownload, authorizeDownload } from './license-devices.mjs';

const db = new DatabaseSync(':memory:');
db.exec(readFileSync(new URL('./migrations/0002_desktop_licenses.sql', import.meta.url), 'utf8'));
const DB = {
  async batch(stmts) {
    db.exec('BEGIN');
    try { for (const stmt of stmts) await stmt.run(); db.exec('COMMIT'); }
    catch (error) { db.exec('ROLLBACK'); throw error; }
  },
  prepare(sql) {
    return { bind(...args) {
      const stmt = db.prepare(sql);
      return {
        first: async () => stmt.get(...args),
        all: async () => ({ results: stmt.all(...args) }),
        run: async () => stmt.run(...args)
      };
    }};
  }
};
const env = { DB, OWNER_ID: '123456789012345678' };
const user = '223456789012345678';
const licenseId = 'a'.repeat(32);
db.prepare('INSERT INTO wx_desktop_licenses(id,key_hash,label,days,created,claimed_by,expires,revoked) VALUES(?,?,?,?,?,?,?,?)')
  .run(licenseId, 'b'.repeat(64), 'Test', 0, Date.now(), user, null, null);

try {
  const grant = await issueDownload(env, user, licenseId, 'https://wyrix.online', '0.8.2');
  assert.ok(grant);
  const url = new URL(grant.url);
  assert.equal(url.origin, 'https://wyrix.online');
  assert.equal(url.pathname, '/download');
  assert.equal(url.searchParams.get('version'), '0.8.2');
  assert.match(url.searchParams.get('grant') || '', /^[a-f0-9]{64}$/);
  assert.equal(await authorizeDownload(new Request(grant.url), env), true);
  assert.equal(await issueDownload(env, user, licenseId, 'https://wyrix.online', 'latest'), null);
} finally {
  db.close();
}
console.log('Pinned private download grant tests passed.');
