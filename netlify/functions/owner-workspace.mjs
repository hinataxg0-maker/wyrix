import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { getStore } from '@netlify/blobs';
import auth from './_auth.js';

const MAX_FILE = 48 * 1024;
const MAX_STORE = 4 * 1024 * 1024;
const hash = value => createHash('sha256').update(value).digest('hex');
const json = (status, body) => Response.json(body, {
  status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
});
const failure = (status, error) => json(status, { error });
const discordId = value => typeof value === 'string' && /^\d{17,20}$/.test(value);
const initial = () => ({ scripts: [], licenses: [], audit: [], services: [], integrations: [], providers: [], publicPages: [], blocklist: [], settings: { brandName: 'WYRIX', keyPrefix: 'WYRIX-' }, liveSessions: [] });
const metadata = ({ scripts, licenses, audit, services = [], integrations = [], providers = [], publicPages = [], blocklist = [], settings = {}, liveSessions = [] }) => ({
  scripts: scripts.map(({ source, ...item }) => item),
  licenses: licenses.map(({ digest, ...item }) => item),
  audit: audit.slice(0, 120),
  services: services.filter(item => !item.removed),
  integrations: integrations.filter(item => !item.removed),
  providers: providers.filter(item => !item.removed),
  publicPages: publicPages.filter(item => !item.removed),
  blocklist: blocklist.filter(item => !item.removed),
  settings,
  liveSessions: liveSessions.filter(item => item.expiresAt > Date.now()),
});

const serviceFor = (data, id) => data.services.find(item => item.id === id && item.enabled && !item.removed);
const validLicense = (license, user, data, now = Date.now()) => Boolean(license && !license.revokedAt && license.redeemedAt && license.user === user && (!license.expiresAt || Date.parse(license.expiresAt) > now) && !data.blocklist.some(item => item.enabled !== false && item.discordId === user));

function change(data, input, user) {
  const action = input.action;
  const script = data.scripts.find(item => item.id === input.id);
  const license = data.licenses.find(item => item.id === input.id);
  const now = new Date().toISOString();

  switch (action) {
    case 'upload': {
      const { name, source, project, serviceId = '', description = '' } = input;
      if (typeof name !== 'string' || !/^[\w .-]{1,90}\.(lua|luau)$/i.test(name) ||
          typeof source !== 'string' || !source.trim() || source.includes('\0') ||
          Buffer.byteLength(source) > MAX_FILE) return [422, { error: 'Envie um arquivo Lua/Luau UTF-8 de até 48 KB.' }];
      if (project && !data.scripts.some(item => item.project === project)) return [404, { error: 'Script original não encontrado.' }];
      if (serviceId && !serviceFor(data, serviceId)) return [422, { error: 'Serviço inválido ou arquivado.' }];
      const group = project || randomUUID();
      const version = Math.max(0, ...data.scripts.filter(item => item.project === group).map(item => item.version)) + 1;
      const item = { id: randomUUID(), project: group, serviceId: serviceId || data.scripts.find(s => s.project === group)?.serviceId || '', description: String(description).slice(0, 400), name, source, version, state: 'draft', createdAt: now };
      data.scripts.unshift(item);
      return [201, { id: item.id }];
    }
    case 'publish':
    case 'unpublish':
    case 'remove': {
      if (!script || script.state === 'removed') return [404, { error: 'Versão não encontrada.' }];
      if (action === 'publish') {
        for (const item of data.scripts) {
          if (item.project === script.project && item.state === 'published') item.state = 'draft';
        }
      }
      script.state = { publish: 'published', unpublish: 'draft', remove: 'removed' }[action];
      if (action === 'remove') delete script.source;
      return [200, { id: script.id }];
    }
    case 'issue': {
      if (input.user && !discordId(input.user)) return [422, { error: 'Discord ID inválido.' }];
      if (data.licenses.length >= 2000) return [409, { error: 'Limite de licenças atingido.' }];
      const days = input.days === undefined ? 0 : Number(input.days);
      const serviceIds = Array.isArray(input.serviceIds) ? [...new Set(input.serviceIds)] : [];
      if (!Number.isInteger(days) || days < 0 || days > 3650 || serviceIds.some(id => !serviceFor(data, id))) return [422, { error: 'Validade ou serviço inválido.' }];
      const key = 'WYRIX-' + randomBytes(24).toString('base64url');
      const item = { id: randomUUID(), digest: hash(key), user: input.user || null, serviceIds, days, expiresAt: null, redeemedAt: null, revokedAt: null, createdAt: now };
      data.licenses.unshift(item);
      return [201, { id: item.id, key }];
    }
    case 'assign': {
      const serviceIds = Array.isArray(input.serviceIds) ? [...new Set(input.serviceIds)] : [];
      if (!license || serviceIds.some(id => !serviceFor(data, id))) return [422, { error: 'Licença ou serviço inválido.' }];
      license.serviceIds = serviceIds;
      return [200, { id: license.id }];
    }
    case 'revoke':
      if (!license) return [404, { error: 'Licença não encontrada.' }];
      license.revokedAt ||= now;
      return [200, { id: license.id }];
    case 'redeem': {
      if (typeof input.key !== 'string' || !/^WYRIX-[\w-]{32}$/.test(input.key)) {
        return [403, { error: 'Licença inválida ou indisponível.' }];
      }
      const digest = hash(input.key);
      const item = data.licenses.find(entry => entry.digest === digest);
      if (!item || item.revokedAt || (item.expiresAt && Date.parse(item.expiresAt) <= Date.now()) || (item.user && item.user !== user) || data.blocklist.some(record => record.enabled !== false && record.discordId === user)) return [403, { error: 'Licença inválida ou indisponível.' }];
      item.user = user;
      if (!item.redeemedAt) { item.redeemedAt = now; if (item.days) item.expiresAt = new Date(Date.now() + item.days * 86400000).toISOString(); }
      return [200, { id: item.id }];
    }
    case 'create-service': {
      const name = String(input.name || '').trim().slice(0, 80);
      if (!name || data.services.some(item => !item.removed && item.name.toLowerCase() === name.toLowerCase())) return [422, { error: 'Nome de serviço inválido ou duplicado.' }];
      const item = { id: randomUUID(), name, enabled: true, createdAt: now };
      data.services.unshift(item); return [201, { id: item.id }];
    }
    case 'toggle-service': {
      const item = data.services.find(entry => entry.id === input.id && !entry.removed);
      if (!item) return [404, { error: 'Serviço não encontrado.' }];
      item.enabled = Boolean(input.enabled); return [200, { id: item.id }];
    }
    case 'create-record': {
      const kind = input.kind, name = String(input.name || '').trim().slice(0, 80), payload = input.data;
      const buckets = { integration: 'integrations', provider: 'providers', publicPage: 'publicPages', block: 'blocklist' };
      if (!buckets[kind] || !name || !payload || typeof payload !== 'object' || Array.isArray(payload) || JSON.stringify(payload).length > 5000) return [422, { error: 'Dados inválidos.' }];
      if (kind === 'integration' && payload.targetUrl && !/^https:\/\//i.test(String(payload.targetUrl))) return [422, { error: 'Use uma URL HTTPS.' }];
      if (kind === 'publicPage' && (!/^[a-z0-9-]{3,48}$/.test(String(payload.slug || '')) || !String(payload.description || '').trim() || data.publicPages.some(item => !item.removed && item.slug === payload.slug))) return [422, { error: 'Slug inválido, duplicado ou sem descrição.' }];
      if (kind === 'block' && !discordId(String(payload.discordId || ''))) return [422, { error: 'Informe um Discord ID válido.' }];
      if (kind === 'publicPage' && Array.isArray(payload.scriptIds) && payload.scriptIds.some(id => !data.scripts.some(s => s.id === id && s.state === 'published'))) return [422, { error: 'Selecione apenas scripts publicados.' }];
      const item = { id: randomUUID(), name, ...payload, enabled: true, createdAt: now, updatedAt: now };
      data[buckets[kind]].unshift(item); return [201, { id: item.id }];
    }
    case 'toggle-record': {
      const buckets = { integration: 'integrations', provider: 'providers', publicPage: 'publicPages', block: 'blocklist' };
      const item = data[buckets[input.kind]]?.find(entry => entry.id === input.id && !entry.removed);
      if (!item) return [404, { error: 'Registro não encontrado.' }];
      item.enabled = Boolean(input.enabled); item.updatedAt = now; return [200, { id: item.id }];
    }
    case 'remove-record': {
      const buckets = { integration: 'integrations', provider: 'providers', publicPage: 'publicPages', block: 'blocklist' };
      const item = data[buckets[input.kind]]?.find(entry => entry.id === input.id && !entry.removed);
      if (!item) return [404, { error: 'Registro não encontrado.' }];
      item.removed = true; item.updatedAt = now; return [200, { id: item.id }];
    }
    case 'save-setting': {
      const key = String(input.key || '');
      if (!['brandName', 'keyPrefix', 'supportUrl', 'supportEmail'].includes(key)) return [422, { error: 'Preferência desconhecida.' }];
      const value = String(input.value || '').trim().slice(0, 160);
      if (key === 'keyPrefix' && !/^[A-Za-z0-9_-]{2,16}-$/.test(value)) return [422, { error: 'Prefixo inválido.' }];
      if (key === 'supportUrl' && value && !/^https:\/\//i.test(value)) return [422, { error: 'Use uma URL HTTPS.' }];
      data.settings[key] = value; return [200, { id: key }];
    }
    default:
      return [400, { error: 'Ação inválida.' }];
  }
}

export default async request => {
  const url = new URL(request.url);
  const session = auth.decode(auth.getCookie({ headers: { cookie: request.headers.get('cookie') } }, 'wyrix_session'));
  if (!discordId(session?.id)) return failure(401, 'Entre com Discord.');
  const user = session.id;
  const owner = user === auth.ownerId;
  const view = url.searchParams.get('view');

  if (request.method === 'POST' && request.headers.get('origin') !== url.origin) return failure(403, 'Origem não autorizada.');
  if (!['GET', 'POST'].includes(request.method)) return failure(405, 'Método não permitido.');

  try {
    let input;
    if (request.method === 'POST') {
      if (!request.headers.get('content-type')?.startsWith('application/json')) return failure(415, 'Envie JSON.');
      const body = await request.text();
      if (Buffer.byteLength(body) > 320 * 1024) return failure(413, 'Envio muito grande.');
      try { input = JSON.parse(body); } catch { return failure(400, 'JSON inválido.'); }
    }

    const memberView = request.method === 'GET' && ['library', 'download'].includes(view);
    if (!owner && !memberView && input?.action !== 'redeem') {
      console.warn(JSON.stringify({ event: 'owner_access_denied', actor: user }));
      return failure(403, 'Acesso reservado ao Owner.');
    }

    const store = getStore({ name: 'wyrix-owner-v1', consistency: 'strong' });
    const entry = await store.getWithMetadata('workspace', { type: 'json' });
    const stored = entry?.data ?? {};
    const data = { ...initial(), ...stored };
    for (const key of ['scripts', 'licenses', 'audit', 'services', 'integrations', 'providers', 'publicPages', 'blocklist', 'liveSessions']) if (!Array.isArray(data[key])) data[key] = [];
    if (!data.settings || typeof data.settings !== 'object') data.settings = initial().settings;

    if (request.method === 'GET') {
      const userLicense = data.licenses.find(item => validLicense(item, user, data));
      const licensed = Boolean(userLicense);
      if (view === 'library') {
        const { scripts } = metadata(data);
        const allowed = item => owner || !item.serviceId || !userLicense?.serviceIds?.length || userLicense.serviceIds.includes(item.serviceId);
        return json(200, { licensed, scripts: owner || licensed ? scripts.filter(item => item.state === 'published' && allowed(item)) : [] });
      }
      if (view === 'download') {
        const item = data.scripts.find(script => script.id === url.searchParams.get('id'));
        const scoped = owner || !item?.serviceId || !userLicense?.serviceIds?.length || userLicense.serviceIds.includes(item.serviceId);
        if (!item || item.state === 'removed' || (!owner && (item.state !== 'published' || !scoped || !licensed))) {
          return failure(404, 'Versão indisponível.');
        }
        return new Response(item.source, { headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          'Content-Disposition': 'attachment; filename="' + item.name + '"',
          'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store',
        } });
      }
      if (view === 'overview') return json(200, {
        services: data.services.filter(item => item.enabled && !item.removed).length,
        scripts: new Set(data.scripts.filter(item => item.state !== 'removed').map(item => item.project)).size,
        licenses: data.licenses.filter(item => !item.revokedAt && (!item.expiresAt || Date.parse(item.expiresAt) > Date.now())).length,
        integrations: data.integrations.filter(item => item.enabled && !item.removed).length,
        publicPages: data.publicPages.filter(item => item.enabled && item.published && !item.removed).length,
        live: data.liveSessions.filter(item => item.expiresAt > Date.now() && !item.closedAt).length,
      });
      if (view === 'sessions') return json(200, { sessions: data.liveSessions.filter(item => item.expiresAt > Date.now() && !item.closedAt).map(({ tokenHash, ...item }) => item) });
      return json(200, metadata(data));
    }

    if (!input || typeof input !== 'object') return failure(400, 'Ação inválida.');
    const [status, result] = change(data, input, user);
    if (status >= 400) {
      if (input.action === 'redeem') console.warn(JSON.stringify({ event: 'license_redeem_denied', actor: user }));
      return json(status, result);
    }
    data.audit.unshift({ at: new Date().toISOString(), actor: user, action: input.action, target: result.id });
    data.audit.length = Math.min(data.audit.length, 750);
    if (Buffer.byteLength(JSON.stringify(data)) > MAX_STORE) return failure(409, 'Armazenamento cheio.');
    const options = entry ? { onlyIfMatch: entry.etag } : { onlyIfNew: true };
    const saved = await store.setJSON('workspace', data, options);
    if (!saved.modified) return failure(409, 'Outra ação foi salva primeiro. Atualize e tente novamente.');
    return json(status, result);
  } catch (error) {
    console.error(JSON.stringify({ event: 'owner_storage_error', name: error?.name }));
    return failure(503, 'Armazenamento temporariamente indisponível.');
  }
};

