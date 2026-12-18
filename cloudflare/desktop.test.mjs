import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { desktop, webLicenses, normalizeKey, generateKey } from './desktop.mjs';
const db = new DatabaseSync(':memory:');
db.exec(readFileSync(new URL('./migrations/0002_desktop_licenses.sql', import.meta.url), 'utf8'));
const DB = { async batch(stmts){db.exec('BEGIN');try{for(const stmt of stmts)await stmt.run();db.exec('COMMIT');}catch(err){db.exec('ROLLBACK');throw err;}}, prepare(sql) { return { bind(...args) {
  const stmt = db.prepare(sql);
  return { first: async () => stmt.get(...args), all: async () => ({ results: stmt.all(...args) }), run: async () => stmt.run(...args) };
} }; } };
const env = { DB, CLIENT_ID:'123', CLIENT_SECRET:'test', OWNER_ID:'123456789012345678', SYNC_SECRET:'a'.repeat(64), BASE_URL:'https://example.test' };
const origin = env.BASE_URL;
const request = (path, method='GET', data, headers={}) => new Request(origin+path, {
  method, headers: { ...(data ? {'Content-Type':'application/json'} : {}), ...headers },
  ...(data ? {body:JSON.stringify(data)} : {})
});
const call = async (...args) => desktop(request(...args), env);
const auth = {Authorization:'Bearer '+env.SYNC_SECRET};
const create = await call('/api/bot','POST',{action:'create',actorId:env.OWNER_ID,label:'Test',days:1},auth);
assert.equal(create.status,201);
const {key,id} = await create.json();
assert.match(key,/^WYRIX(?:-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{4}){5}$/);
assert.equal(normalizeKey(key.toLowerCase()),key);
assert.equal(new Set(Array.from({length:500},generateKey)).size,500);
const legacy='WYRIX-'+'b'.repeat(48);
const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(legacy))),x=>x.toString(16).padStart(2,'0')).join('');
db.prepare('INSERT INTO wx_desktop_licenses(id,key_hash,label,days,created) VALUES(?,?,?,?,?)').run('f'.repeat(32),digest,'Legacy',0,Date.now());
assert.equal((await call('/api/license/check','POST',{key:legacy})).status,200);
const keyList=await (await webLicenses(request('/api/licenses'),env,env.OWNER_ID)).json();
assert.equal(keyList.keys.find(k=>k.id===id).key_suffix,key.slice(-4));
assert.equal(keyList.keys.find(k=>k.label==='Legacy').key_suffix,null);
assert.equal(JSON.stringify(keyList).includes(key),false);
assert.equal('key_hash' in keyList.keys[0],false);
assert.equal((await call('/api/license/check','POST',{key:key.toLowerCase()})).status,200);
assert.equal((await call('/api/license/check','POST',{key:'WYRIX-AAAA'})).status,400);
assert.equal((await call('/api/bot','POST',{action:'create',actorId:'223456789012345678',label:'No',days:0},auth)).status,403);
assert.equal((await call('/api/license/check','POST',{key})).status,200);
const flow = await (await call('/api/flow','POST',{port:12345})).json();
const start = await call('/oauth/start?flow='+flow.id);
const state = new URL(start.headers.get('Location')).searchParams.get('state');
const originalFetch = globalThis.fetch;
globalThis.fetch = async url => String(url).includes('/oauth2/token')
  ? Response.json({access_token:'test',scope:'identify rpc messages.read'}) : Response.json({id:env.OWNER_ID,username:'test',global_name:'Test Display',avatar:'a'.repeat(32),discriminator:'0'});
try {
  const callback = await call('/api/callback?code=test&state='+state,'GET',null,{Cookie:'__Host-wx-desktop='+state});
  const receipt = new URL(callback.headers.get('Location')).searchParams.get('receipt');
  const poll = await call('/api/flow/poll','POST',{...flow,receipt});
  const {session} = await poll.json();
  assert.ok(session);
  assert.equal((await call('/api/flow/poll','POST',{...flow,receipt})).status,410);
  const sessionAuth = {Authorization:'Bearer '+session,'X-Wyrix-Device':'d'.repeat(64),'X-Wyrix-Version':'0.7.1'};
  assert.equal((await call('/api/license/redeem','POST',{key},sessionAuth)).status,200);
  assert.equal((await call('/api/desktop/rpc-config','GET',null,sessionAuth)).status,200);
  assert.equal((await call('/api/desktop/rpc-exchange','POST',{code:'test-code'},sessionAuth)).status,200);
  assert.equal((await call('/api/desktop/sessions','POST',{channels:[]},sessionAuth)).status,410);
  globalThis.fetch=async url=>String(url).includes('/oauth2/token')?Response.json({access_token:'test',scope:'identify rpc messages.read'}):Response.json({id:'223456789012345678'});
  assert.equal((await call('/api/desktop/rpc-exchange','POST',{code:'test-code'},sessionAuth)).status,403);
  globalThis.fetch=async url=>String(url).includes('/oauth2/token')?Response.json({access_token:'test',scope:'identify'}):Response.json({id:env.OWNER_ID});
  assert.equal((await call('/api/desktop/rpc-exchange','POST',{code:'test-code'},sessionAuth)).status,403);
  const linkedList=await (await webLicenses(request('/api/licenses'),env,env.OWNER_ID)).json();
  assert.equal(linkedList.keys.find(k=>k.id===id).account_name,'Test Display');
  const me = await (await call('/api/me','GET',null,sessionAuth)).json();
  assert.equal(me.license.id,id);assert.equal(me.username,'test');assert.equal(me.displayName,'Test Display');assert.equal(me.avatar,'a'.repeat(32));
  assert.equal((await webLicenses(request('/api/licenses','POST',{label:'X',days:0}),env,env.OWNER_ID)).status,403);
  assert.equal((await webLicenses(request('/api/licenses/'+id,'DELETE',null,{Origin:origin}),env,env.OWNER_ID)).status,200);
  assert.equal((await (await call('/api/me','GET',null,sessionAuth)).json()).license,null);
  assert.equal((await call('/api/logout','POST',null,sessionAuth)).status,200);
  assert.equal((await call('/api/me','GET',null,sessionAuth)).status,401);
} finally { globalThis.fetch=originalFetch; db.close(); }
console.log('Desktop license and OAuth integration tests passed.');
