import { createHash, randomBytes } from 'node:crypto';
import { getStore } from '@netlify/blobs';

const hash = value => createHash('sha256').update(value).digest('hex');
const json = (status, body) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'X-Content-Type-Options': 'nosniff' } });
const fail = (status, error) => json(status, { error });
const initial = () => ({ scripts: [], licenses: [], audit: [], services: [], integrations: [], providers: [], publicPages: [], blocklist: [], settings: {}, liveSessions: [] });
const uuid = value => typeof value === 'string' && /^[a-f0-9-]{36}$/i.test(value);

export default async request => {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type' } });
  if (request.method !== 'POST') return fail(405, 'Use POST.');
  try {
    const raw = await request.text();
    if (Buffer.byteLength(raw) > 8192) return fail(413, 'Request too large.');
    const input = JSON.parse(raw), action = String(input.action || '');
    const store = getStore({ name: 'wyrix-owner-v1', consistency: 'strong' });
    const entry = await store.getWithMetadata('workspace', { type: 'json' });
    const data = { ...initial(), ...(entry?.data || {}) };
    for (const key of ['scripts', 'licenses', 'services', 'blocklist', 'audit', 'liveSessions']) if (!Array.isArray(data[key])) data[key] = [];
    const now = Date.now();
    const cors = { 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*', 'X-Content-Type-Options': 'nosniff' };

    if (action === 'load') {
      const scriptId = input.scriptId, key = input.key;
      if (!uuid(scriptId) || typeof key !== 'string' || !/^WYRIX-[\w-]{32}$/.test(key)) return fail(400, 'Invalid request.');
      const license = data.licenses.find(item => item.digest === hash(key));
      if (!license || license.revokedAt || !license.redeemedAt || (license.expiresAt && Date.parse(license.expiresAt) <= now) || data.blocklist.some(item => item.enabled !== false && item.discordId === license.user)) return fail(403, 'License unavailable.');
      const script = data.scripts.find(item => item.id === scriptId && item.state === 'published');
      if (!script || (license.serviceIds?.length && script.serviceId && !license.serviceIds.includes(script.serviceId))) return fail(404, 'Script unavailable.');
      if (script.serviceId && !data.services.some(item => item.id === script.serviceId && item.enabled && !item.removed)) return fail(404, 'Service unavailable.');
      const run = randomBytes(32).toString('hex');
      data.liveSessions.unshift({ id: randomBytes(16).toString('hex'), tokenHash: hash(run), user: license.user, scriptId: script.id, licenseId: license.id, createdAt: now, lastSeen: now, expiresAt: now + 90000 });
      data.liveSessions = data.liveSessions.filter(item => item.expiresAt > now - 86400000).slice(0, 2000);
      data.audit.unshift({ at: new Date(now).toISOString(), actor: license.user, action: 'script.load', target: script.id });
      data.audit = data.audit.slice(0, 750);
      const saved = await store.setJSON('workspace', data, entry ? { onlyIfMatch: entry.etag } : { onlyIfNew: true });
      if (!saved.modified) return fail(409, 'Retry the request.');
      return new Response(script.source, { headers: { ...cors, 'Content-Type': 'text/plain; charset=utf-8', 'X-WYRIX-Run': run } });
    }

    if (!['heartbeat', 'close'].includes(action) || typeof input.run !== 'string' || !/^[a-f0-9]{64}$/.test(input.run)) return fail(400, 'Invalid request.');
    const runHash = hash(input.run), session = data.liveSessions.find(item => item.tokenHash === runHash && !item.closedAt && item.expiresAt > now);
    if (!session) return fail(401, 'Session expired.');
    const license = data.licenses.find(item => item.id === session.licenseId);
    const script = data.scripts.find(item => item.id === session.scriptId && item.state === 'published');
    const stillValid = license && !license.revokedAt && (!license.expiresAt || Date.parse(license.expiresAt) > now) && !data.blocklist.some(item => item.enabled !== false && item.discordId === session.user) && script && (!script.serviceId || data.services.some(item => item.id === script.serviceId && item.enabled && !item.removed));
    if (!stillValid) { session.closedAt = now; session.expiresAt = now; }
    else if (action === 'heartbeat') { session.lastSeen = now; session.expiresAt = Math.min(now + 90000, session.createdAt + 43200000); }
    else { session.closedAt = now; session.expiresAt = now; }
    const saved = await store.setJSON('workspace', data, entry ? { onlyIfMatch: entry.etag } : { onlyIfNew: true });
    if (!saved.modified) return fail(409, 'Retry the request.');
    return stillValid ? json(200, { ok: true }) : fail(401, 'License unavailable.');
  } catch {
    return fail(400, 'Invalid request.');
  }
};
