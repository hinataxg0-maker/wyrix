import {isAllowedOrigin} from './origins.mjs';
import {desktopStatus as baseDesktopStatus} from './desktop-control.mjs';
import {currentRelease,compareVersions} from './release-manager.mjs';
import {ensureOwnerDb,accountBlocked,recordActivity} from './owner-db.mjs';
import {deviceHeader,verifyDevice,issueDownload,requestReset,listResets,dismissReset,resetDevice} from './license-devices.mjs';
async function desktopStatus(r,e){
 const policy=await baseDesktopStatus(r,e);
 return policy.enabled&&!deviceHeader(r)?{...policy,enabled:false,reason:'update-required',minVersion:'0.7.1'}:policy;
}
const random = (n = 32) => Array.from(crypto.getRandomValues(new Uint8Array(n)), x => x.toString(16).padStart(2, '0')).join('');
const hash = async s => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))), x => x.toString(16).padStart(2, '0')).join('');
const json = (data, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
const query = (env, sql, ...args) => env.DB.prepare(sql).bind(...args);
const alphabet='23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const legacyPattern=/^WYRIX-[a-f0-9]{48}$/i;
const keyPattern=/^WYRIX(?:-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{4}){5}$/;
export function normalizeKey(value){
  const key=String(value||'').replace(/[\u200B-\u200D\uFEFF]/g,'').replace(/[\u2010-\u2015\u2212]/g,'-').trim().replace(/^`+|`+$/g,'').trim();
  if(legacyPattern.test(key))return 'WYRIX-'+key.slice(6).toLowerCase();
  const upper=key.toUpperCase();return keyPattern.test(upper)?upper:'';
}
export function generateKey(){
  const chars=Array.from(crypto.getRandomValues(new Uint8Array(20)),b=>alphabet[b&31]).join('');
  return 'WYRIX-'+chars.match(/.{4}/g).join('-');
}
const hex32 = /^[a-f0-9]{32}$/;
const hex64 = /^[a-f0-9]{64}$/;
const idPattern = /^\d{16,22}$/;
// Keep existing desktop session schema compatible with older plain-name rows.
function publicDiscordProfile(user){const username=String(user.username||'').slice(0,100),displayName=String(user.global_name||user.username||'').slice(0,100);const avatar=/^(?:a_)?[a-f0-9]{32}$/.test(user.avatar||'')?user.avatar:null;const discriminator=/^\d{1,4}$/.test(user.discriminator||'')?user.discriminator:'0';return {username,displayName,avatar,discriminator};}
function packProfile(user){return 'wxprofile:v1:'+JSON.stringify(publicDiscordProfile(user));}
function unpackProfile(value){if(typeof value==='string'&&value.startsWith('wxprofile:v1:'))try{const p=JSON.parse(value.slice(13));if(typeof p.username==='string')return {username:p.username,displayName:p.displayName||p.username,avatar:p.avatar||null,discriminator:p.discriminator||'0'};}catch{}return {username:String(value||''),displayName:String(value||''),avatar:null,discriminator:'0'};}
const cookie = (value, age) => '__Host-wx-desktop=' + value + '; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=' + age;
export async function syncCredential(e) {
  if (hex64.test(e.SYNC_SECRET || '')) return e.SYNC_SECRET;
  return e.DISCORD_TOKEN ? hash('wyrix-sync-v1:' + e.DISCORD_TOKEN) : '';
}
const redirect = (url, cookies = []) => {
  const headers = new Headers({ Location: url, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
  cookies.forEach(c => headers.append('Set-Cookie', c));
  return new Response(null, { status: 302, headers });
};
const page = message => new Response('<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>WYRIX</title><p>' + message + '</p></html>', {
  headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'", 'Set-Cookie': cookie('', 0) }
});
async function body(r) {
  if (!r.headers.get('Content-Type')?.toLowerCase().startsWith('application/json')) throw Error('body');
  const raw = await r.text();
  if (raw.length > 4096) throw Error('body');
  return JSON.parse(raw);
}
async function audit(e, actor, action, target = '') {
  await query(e, 'INSERT INTO wx_desktop_audit(actor,action,target,created) VALUES(?,?,?,?)', actor, action, target, Date.now()).run();
}
async function active(e, user) {
  await ensureOwnerDb(e);
  return query(e, 'SELECT id,expires FROM wx_desktop_licenses WHERE claimed_by=? AND revoked IS NULL AND (expires IS NULL OR expires>?) AND NOT EXISTS(SELECT 1 FROM wx_desktop_blocks WHERE user_id=claimed_by) ORDER BY expires IS NULL DESC,expires DESC LIMIT 1', user, Date.now()).first();
}
async function redeem(e, user, key) {
  key=normalizeKey(key); if (!key||await accountBlocked(e,user)) return false;
  const digest = await hash(key), now = Date.now();
  const row = await query(e, 'UPDATE wx_desktop_licenses SET claimed_by=?,expires=CASE WHEN days=0 THEN NULL ELSE ?+days*86400000 END WHERE key_hash=? AND claimed_by IS NULL AND revoked IS NULL AND NOT EXISTS(SELECT 1 FROM wx_desktop_blocks WHERE user_id=?) RETURNING id', user, now, digest,user).first();
  if (row) { await audit(e, user, 'license.redeem', row.id); return true; }
  return !!await query(e, 'SELECT id FROM wx_desktop_licenses WHERE key_hash=? AND claimed_by=? AND revoked IS NULL AND (expires IS NULL OR expires>?)', digest, user, now).first();
}
async function keyFailure(e,user,value){
 const key=normalizeKey(value);
 if(!key)return /^WX-S-/i.test(String(value||'').trim().replace(/^`+/,''))?'wrong-key-type':'invalid-key';
 const row=await query(e,'SELECT claimed_by,revoked,expires FROM wx_desktop_licenses WHERE key_hash=?',await hash(key)).first();
 if(!row)return 'invalid-key';
 if(row.revoked!==null)return 'key-revoked';
 if(row.expires!==null&&row.expires<=Date.now())return 'key-expired';
 if(row.claimed_by&&row.claimed_by!==user)return 'key-already-linked';
 return 'invalid-key';
}
async function limited(r, e) {
  const minute = Math.floor(Date.now() / 60000);
  const id = await hash((e.SYNC_SECRET || e.CLIENT_SECRET) + '|' + (r.headers.get('CF-Connecting-IP') || 'local'));
  const row = await query(e, 'INSERT INTO wx_desktop_limits(id,minute,hits) VALUES(?,?,1) ON CONFLICT(id) DO UPDATE SET minute=excluded.minute,hits=CASE WHEN wx_desktop_limits.minute=excluded.minute THEN wx_desktop_limits.hits+1 ELSE 1 END RETURNING hits', id, minute).first();
  return row.hits > 90;
}
async function bot(r, e, trustedActor = null) {
  if (!trustedActor) {
    const token = (r.headers.get('Authorization') || '').match(/^Bearer ([a-f0-9]{64})$/)?.[1];
    const expected = await syncCredential(e);
    if (!token || !expected || await hash(token) !== await hash(expected)) return json({ error: 'unauthorized' }, 401);
  }
  const d = await body(r), actor = trustedActor || String(d.actorId || '');
  if (!idPattern.test(actor)) return json({ error: 'invalid-input' }, 400);
  if (['status','check','redeem','download','hwid-request'].includes(d.action)&&await accountBlocked(e,actor))return json({error:'account-blocked'},403);
  if (d.action === 'status') {
    const lic = await active(e, actor);
    return json({ license: lic ? { id: lic.id, expires_at: lic.expires === null ? null : Math.floor(lic.expires / 1000) } : null });
  }
  if (d.action === 'check') {
    const normalized=normalizeKey(d.key);
    const row=normalized&&await query(e,'SELECT id,claimed_by FROM wx_desktop_licenses WHERE key_hash=? AND revoked IS NULL AND (expires IS NULL OR expires>?)',await hash(normalized),Date.now()).first();
    return row?json({valid:true,usable:!row.claimed_by||row.claimed_by===actor,claimed:!!row.claimed_by}):json({error:await keyFailure(e,actor,d.key)},400);
  }
  if (d.action === 'redeem') return await redeem(e, actor, String(d.key || '').trim()) ? json({ ok: true }) : json({ error: await keyFailure(e,actor,d.key) }, 400);
  if(d.action==='download'){
    const release=await currentRelease(e);
    if(!release)return json({error:'service-unavailable'},503);
    const minute=Math.floor(Date.now()/60000);
    const attempt=await query(e,'INSERT INTO wx_desktop_limits(id,minute,hits) VALUES(?,?,1) ON CONFLICT(id) DO UPDATE SET minute=excluded.minute,hits=CASE WHEN wx_desktop_limits.minute=excluded.minute THEN wx_desktop_limits.hits+1 ELSE 1 END RETURNING hits',await hash('download:'+actor),minute).first();
    if(attempt.hits>8)return json({error:'rate-limit'},429);
    const key=normalizeKey(d.key);
    if(!key||!await redeem(e,actor,key))return json({error:await keyFailure(e,actor,d.key)},400);
    const lic=await query(e,'SELECT id FROM wx_desktop_licenses WHERE key_hash=? AND claimed_by=? AND revoked IS NULL AND (expires IS NULL OR expires>?)',await hash(key),actor,Date.now()).first();
    const grant=lic&&await issueDownload(e,actor,lic.id,new URL(r.url).origin,release.version);
    return grant?json({...grant,release:{version:release.version,name:release.name}}):json({error:'invalid-key'},400);
  }
  if(d.action==='hwid-request'){
    if(!await active(e,actor))return json({error:'license-required'},403);
    await requestReset(e,actor);
    return json({ok:true});
  }
  if (actor !== e.OWNER_ID) return json({ error: 'forbidden' }, 403);
  if(d.action==='hwid-list')return json({requests:await listResets(e,actor)});
  if(['hwid-reset','hwid-dismiss'].includes(d.action)){
    const target=String(d.userId||'');
    if(!idPattern.test(target))return json({error:'invalid-input'},400);
    const ok=await (d.action==='hwid-reset'?resetDevice:dismissReset)(e,actor,target);
    return ok?json({ok:true}):json({error:'not-found'},404);
  }
  if (d.action === 'list' || d.action === 'create') {
    await query(e, 'CREATE TABLE IF NOT EXISTS wx_desktop_license_hints (license_id TEXT PRIMARY KEY REFERENCES wx_desktop_licenses(id), suffix TEXT NOT NULL)').run();
  }
  if (d.action === 'list') {
    const rows=(await query(e, 'SELECT l.id,l.label,l.days AS duration_days,l.created AS created_at,l.claimed_by,l.expires AS expires_at,l.revoked AS revoked_at,h.suffix AS key_suffix,(SELECT s.username FROM wx_desktop_sessions s WHERE s.user_id=l.claimed_by ORDER BY s.expires DESC LIMIT 1) AS account_profile FROM wx_desktop_licenses l LEFT JOIN wx_desktop_license_hints h ON h.license_id=l.id ORDER BY l.created DESC LIMIT 100').all()).results;
    return json({ keys: rows.map(({account_profile,...row})=>({...row,account_name:account_profile?unpackProfile(account_profile).displayName:null})) });
  }
  if (d.action === 'create') {
    const label = String(d.label || '').trim().slice(0, 80), days = Number(d.days);
    if (!label || !Number.isInteger(days) || days < 0 || days > 3650) return json({ error: 'invalid-input' }, 400);
    const id = random(16), key = generateKey();
    await e.DB.batch([
      query(e, 'INSERT INTO wx_desktop_licenses(id,key_hash,label,days,created) VALUES(?,?,?,?,?)', id, await hash(key), label, days, Date.now()),
      query(e, 'INSERT INTO wx_desktop_license_hints(license_id,suffix) VALUES(?,?)', id, key.slice(-4))
    ]);
    await audit(e, actor, 'license.create', id);
    return json({ id, key }, 201);
  }
  if (d.action === 'revoke' && hex32.test(d.id || '')) {
    const row = await query(e, 'UPDATE wx_desktop_licenses SET revoked=COALESCE(revoked,?) WHERE id=? RETURNING id', Date.now(), d.id).first();
    if (!row) return json({ error: 'not-found' }, 404);
    await audit(e, actor, 'license.revoke', row.id);
    return json({ ok: true });
  }
  if (d.action === 'revoke-key' && normalizeKey(d.key)) {
    const row = await query(e, 'UPDATE wx_desktop_licenses SET revoked=COALESCE(revoked,?) WHERE key_hash=? RETURNING id', Date.now(), await hash(normalizeKey(d.key))).first();
    if (!row) return json({ error: 'not-found' }, 404);
    await audit(e, actor, 'license.revoke', row.id);
    return json({ ok: true });
  }
  return json({ error: 'invalid-input' }, 400);
}
export async function desktop(r, e) {
  try {
    const u = new URL(r.url), p = u.pathname, origin = u.origin;
    if (u.protocol !== 'https:' || !isAllowedOrigin(origin,e)) return json({ error: 'origin' }, 403);
    if (r.headers.get('Origin') && r.headers.get('Origin') !== origin) return json({ error: 'origin' }, 403);
    if (p === '/api/desktop/status' && r.method === 'GET') return json({desktop:await desktopStatus(r,e)});
    if (p === '/api/bot' && r.method === 'POST') return await bot(r, e);
    if (!e.CLIENT_ID || !e.CLIENT_SECRET) return json({ error: 'configuration' }, 503);
    if ((p === '/api/flow' || p === '/api/license/check') && r.method === 'POST' && await limited(r, e)) return json({ error: 'rate-limit' }, 429);
    if (p === '/api/license/check' && r.method === 'POST') {
      const key = normalizeKey((await body(r)).key);
      if (!key) return json({ error: 'invalid-key' }, 400);
      const row = await query(e, 'SELECT id FROM wx_desktop_licenses WHERE key_hash=? AND revoked IS NULL AND (expires IS NULL OR expires>?)', await hash(key), Date.now()).first();
      return row ? json({ valid: true }) : json({ error: 'invalid-key' }, 400);
    }
    if (p === '/api/flow' && r.method === 'POST') {
      const port = Number((await body(r)).port);
      if (!Number.isInteger(port) || port < 1024 || port > 65535) return json({ error: 'port' }, 400);
      const id = random(16), secret = random();
      await query(e, 'DELETE FROM wx_desktop_flows WHERE expires<=?', Date.now()).run();
      await query(e, 'DELETE FROM wx_desktop_sessions WHERE expires<=?', Date.now()).run();
      await query(e, 'INSERT INTO wx_desktop_flows(id,secret_hash,port,expires) VALUES(?,?,?,?)', id, await hash(secret), port, Date.now()+600000).run();
      return json({ id, secret });
    }
    if (p === '/oauth/start' && r.method === 'GET') {
      const id = u.searchParams.get('flow') || '', state = 'd_' + random();
      if (!hex32.test(id)) return page('Solicitação inválida.');
      const flow = await query(e, 'UPDATE wx_desktop_flows SET state_hash=? WHERE id=? AND state_hash IS NULL AND expires>? RETURNING id', await hash(state), id, Date.now()).first();
      if (!flow) return page('Solicitação expirada. Reinicie no aplicativo.');
      const target = new URL('https://discord.com/oauth2/authorize');
      target.search = new URLSearchParams({ client_id: e.CLIENT_ID, redirect_uri: origin+'/api/callback', response_type: 'code', scope: 'identify', state }).toString();
      return redirect(target.href, [cookie(state, 600)]);
    }
    if (p === '/api/callback' && r.method === 'GET') {
      const state = u.searchParams.get('state') || '', code = u.searchParams.get('code') || '';
      const cookies = Object.fromEntries((r.headers.get('Cookie') || '').split(';').map(x => x.trim().split('=')));
      if (!/^d_[a-f0-9]{64}$/.test(state) || cookies['__Host-wx-desktop'] !== state || !code) return page('Login inválido. Reinicie no aplicativo.');
      const flow = await query(e, 'UPDATE wx_desktop_flows SET state_hash=NULL WHERE state_hash=? AND expires>? RETURNING id,port', await hash(state), Date.now()).first();
      if (!flow) return page('Login expirado. Reinicie no aplicativo.');
      const token = await fetch('https://discord.com/api/oauth2/token', { method: 'POST', body: new URLSearchParams({ client_id: e.CLIENT_ID, client_secret: e.CLIENT_SECRET, grant_type: 'authorization_code', code, redirect_uri: origin+'/api/callback' }), signal: AbortSignal.timeout(10000) });
      if (!token.ok) return page('Discord recusou o login. Reinicie no aplicativo.');
      const access = (await token.json()).access_token;
      const me = await fetch('https://discord.com/api/v10/users/@me', { headers: { Authorization: 'Bearer '+access }, signal: AbortSignal.timeout(10000) });
      if (!me.ok) return page('Não foi possível consultar sua conta.');
      const user = await me.json(), receipt = random();
      if (!idPattern.test(user.id || '')) return page('Conta inválida.');
      await query(e, 'UPDATE wx_desktop_flows SET receipt_hash=?,user_id=?,username=? WHERE id=?', await hash(receipt), user.id, packProfile(user), flow.id).run();
      return redirect('http://127.0.0.1:'+flow.port+'/callback?receipt='+receipt, [cookie('', 0)]);
    }
    if (p === '/api/flow/poll' && r.method === 'POST') {
      const d = await body(r);
      if (!hex32.test(d.id || '') || !hex64.test(d.secret || '') || !hex64.test(d.receipt || '')) return json({ error: 'flow' }, 400);
      const flow = await query(e, 'DELETE FROM wx_desktop_flows WHERE id=? AND secret_hash=? AND receipt_hash=? AND expires>? RETURNING user_id,username', d.id, await hash(d.secret), await hash(d.receipt), Date.now()).first();
      if (!flow?.user_id) return json({ error: 'expired' }, 410);
      if(await accountBlocked(e,flow.user_id))return json({error:'account-blocked'},403);
      const session = random();
      await query(e, 'INSERT INTO wx_desktop_sessions(token_hash,user_id,username,expires) VALUES(?,?,?,?)', await hash(session), flow.user_id, flow.username, Date.now()+604800000).run();
      return json({ session });
    }
    const token = (r.headers.get('Authorization') || '').match(/^Bearer ([a-f0-9]{64})$/)?.[1];
    const session = token && await query(e, 'SELECT user_id,username FROM wx_desktop_sessions WHERE token_hash=? AND expires>?', await hash(token), Date.now()).first();
    if (!session) return json({ error: 'unauthorized' }, 401);
    if(p!=='/api/logout'&&await accountBlocked(e,session.user_id))return json({error:'account-blocked'},403);
    const ver=r.headers.get('X-Wyrix-Version')||'';
    const remember=feature=>recordActivity(e,session.user_id,unpackProfile(session.username),ver,feature).catch(()=>{});
    // No bot-based channel access: exchange only a user-approved native RPC OAuth code.
    if (p === '/api/desktop/rpc-config' && r.method === 'GET') {
      if (!(await desktopStatus(r,e)).enabled || !await verifyDevice(e,session.user_id,token,deviceHeader(r))) return json({error:'license-required'},403);
      await remember('discord-connection');
      return json({clientId:e.CLIENT_ID});
    }
    if (p === '/api/desktop/rpc-exchange' && r.method === 'POST') {
      if (!(await desktopStatus(r,e)).enabled || !await verifyDevice(e,session.user_id,token,deviceHeader(r))) return json({error:'license-required'},403);
      if (await limited(r,e)) return json({error:'rate-limit'},429);
      const {code}=await body(r);
      if(typeof code!=='string'||!/^[-A-Za-z0-9_]{8,512}$/.test(code))return json({error:'invalid-input'},400);
      const result=await fetch('https://discord.com/api/oauth2/token',{method:'POST',body:new URLSearchParams({client_id:e.CLIENT_ID,client_secret:e.CLIENT_SECRET,grant_type:'authorization_code',code}),signal:AbortSignal.timeout(10000)});
      if(!result.ok)return json({error:'rpc-denied'},403);
      const grant=await result.json(),scopes=String(grant.scope||'').split(/\s+/);
      if(!grant.access_token||!scopes.includes('identify')||!scopes.includes('rpc')||!scopes.includes('messages.read'))return json({error:'rpc-denied'},403);
      const me=await fetch('https://discord.com/api/v10/users/@me',{headers:{Authorization:'Bearer '+grant.access_token},signal:AbortSignal.timeout(10000)});
      if(!me.ok)return json({error:'account-mismatch'},403);const profile=await me.json();if(profile.id!==session.user_id)return json({error:'account-mismatch'},403);
      if(profile.username)await query(e,'UPDATE wx_desktop_sessions SET username=? WHERE token_hash=?',packProfile(profile),await hash(token)).run();
      return json({accessToken:grant.access_token,expiresIn:Math.min(Number(grant.expires_in)||3600,604800)});
    }
    if (['/api/desktop/sessions','/api/desktop/channel-check'].includes(p))return json({error:'upgrade-required'},410);
    if (p === '/api/desktop/update' && r.method === 'GET') {
      const lic=await active(e,session.user_id);
      if(!lic||!await verifyDevice(e,session.user_id,token,deviceHeader(r)))return json({error:'license-required'},403);
      const latest=await currentRelease(e);
      if(!latest||compareVersions(latest.version,ver)!==1)return json({update:null});
      const grant=await issueDownload(e,session.user_id,lic.id,origin,latest.version);
      return grant?json({update:{version:latest.version,name:latest.name,size:latest.size,sha:latest.sha,block:latest.block,notes:latest.notes,download:grant.url}}):json({error:'license-required'},403);
    }
    if (p === '/api/desktop/activity' && r.method === 'POST') {
      const lic=await active(e,session.user_id);
      if(!lic||!await verifyDevice(e,session.user_id,token,deviceHeader(r)))return json({error:'license-required'},403);
      const d=await body(r);
      if(!['app-open','app-close','join-server','auto-sessions-on','auto-sessions-off','open-roblox'].includes(d.action))return json({error:'invalid-input'},400);
      await remember(d.action);return json({ok:true});
    }
    if (p === '/api/me' && r.method === 'GET') {
      const policy=await desktopStatus(r,e);
      const activeLicense = policy.enabled ? await active(e, session.user_id) : null;
      const bound = activeLicense && await verifyDevice(e,session.user_id,token,deviceHeader(r));
      const lic = bound ? activeLicense : null;
      const owner=session.user_id === e.OWNER_ID;
      if(bound)await remember('license-check');
      const latest=await currentRelease(e).catch(()=>null);
      if(latest&&compareVersions(latest.version,ver)===1)policy.availableVersion=latest.version;
      return json({ id: session.user_id, ...unpackProfile(session.username), owner, desktop:policy, deviceStatus:activeLicense&&!bound?'device-mismatch':bound?'bound':null, license: lic ? { id: lic.id, expiresAt: lic.expires } : null });
    }
    if (p === '/api/logout' && r.method === 'POST') {
      await query(e, 'DELETE FROM wx_desktop_sessions WHERE token_hash=?', await hash(token)).run();
      return json({ ok: true });
    }
    if (p === '/api/license/redeem' && r.method === 'POST') return await redeem(e, session.user_id, String((await body(r)).key || '').trim()) ? json({ ok: true }) : json({ error: 'invalid-key' }, 400);
    if (p.startsWith('/api/admin/')) {
      if (session.user_id !== e.OWNER_ID) return json({ error: 'forbidden' }, 403);
      // The internal call uses the authenticated session identity, never a client-supplied actor.
      let input;
      if (p === '/api/admin/keys' && r.method === 'GET') input = { action: 'list' };
      else if (p === '/api/admin/keys' && r.method === 'POST') input = { ...await body(r), action: 'create' };
      else {
        const m = p.match(/^\/api\/admin\/keys\/([a-f0-9]{32})$/);
        if (m && r.method === 'DELETE') input = { action: 'revoke', id: m[1] };
      }
      if (!input) return json({ error: 'not-found' }, 404);
      return await bot(new Request(origin + '/api/bot', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) }), e, session.user_id);
    }
    return json({ error: 'not-found' }, 404);
  } catch { return json({ error: 'service-unavailable' }, 503); }
}

// Called only after the dashboard has validated the web session and owner role.
export async function webLicenses(r, e, actor) {
  try {
    const u = new URL(r.url);
    if (actor !== e.OWNER_ID) return json({ error: 'forbidden' }, 403);
    if (r.method !== 'GET' && r.headers.get('Origin') !== u.origin) return json({ error: 'origin' }, 403);
    let input;
    if (u.pathname === '/api/licenses' && r.method === 'GET') input = { action: 'list' };
    else if (u.pathname === '/api/licenses' && r.method === 'POST') input = { ...await body(r), action: 'create' };
    else {
      const m = u.pathname.match(/^\/api\/licenses\/([a-f0-9]{32})$/);
      if (m && r.method === 'DELETE') input = { action: 'revoke', id: m[1] };
    }
    if (!input) return json({ error: 'not-found' }, 404);
    return await bot(new Request(u.origin + '/api/bot', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) }), e, actor);
  } catch { return json({ error: 'service-unavailable' }, 503); }
}


