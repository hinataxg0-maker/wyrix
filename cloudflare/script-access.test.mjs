import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {scriptsApi,rawScript} from './scripts.mjs';
import {scriptAccessApi} from './script-access.mjs';
import worker from './worker.mjs';
const base='https://wyrix.example',owner='111111111111111111',alice='222222222222222222',bob='333333333333333333';
const request=(path,body,origin=base)=>new Request(base+path,body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json',Origin:origin},body:JSON.stringify(body)});
function setup(migrate=false){
 const db=new DatabaseSync(':memory:');db.exec('PRAGMA foreign_keys=ON');
 for(const name of ['0001_initial.sql','0002_desktop_licenses.sql','0003_script_studio.sql',...(migrate?['0004_script_access.sql']:[])])db.exec(readFileSync(new URL('./migrations/'+name,import.meta.url),'utf8'));
 const DB={prepare(sql){return {bind(...args){const stmt=db.prepare(sql);return {all:async()=>({results:stmt.all(...args)}),first:async()=>stmt.get(...args),run:async()=>stmt.run(...args)}}}},async batch(stmts){db.exec('BEGIN');try{for(const stmt of stmts)await stmt.run();db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}}};
 const env={DB,OWNER_ID:owner,BASE_URL:base,OWNER_ROLE_ID:'owner-role',GUILD_ID:'guild',DISCORD_TOKEN:'test-only',CLIENT_ID:'test-app',CLIENT_SECRET:'test-secret'};
 const scripts=(path,body)=>scriptsApi(request('/api/scripts'+path,body),env,owner,'Owner',base);
 const access=(path,body,user=owner,role='Owner',origin=base)=>scriptAccessApi(request('/api/script-access'+path,body,origin),env,user,role,base);
 const library=(path,body,user=alice,origin=base)=>scriptAccessApi(request('/api/library'+path,body,origin),env,user,'Member',base);
 const raw=slug=>rawScript(request('/raw/'+slug+'.lua'),env);
 return {db,env,scripts,access,library,raw};
}
async function publish(s,slug='private-hub',mode='restricted'){
 const v=await (await s.scripts('',{slug,name:slug,source:'return 42',obfuscate:false,mode})).json();
 assert.equal((await s.scripts('/publish',{slug,id:v.id})).status,200);
 return v;
}
test('restricted publication, user redemption, hashed key, identity isolation, revoke, audit',async()=>{
 const s=setup();const slug='private-hub';await publish(s);
 assert.equal((await s.raw(slug)).status,404);
 const r=await s.access('/keys',{slug,label:'Test',days:30});assert.equal(r.status,201);
 const k=await r.json();assert.match(k.key,/^WX-S-[A-F0-9]{8}(?:-[A-F0-9]{8}){3}$/);
 const stored=s.db.prepare('SELECT * FROM wx_script_keys WHERE id=?').get(k.id);assert.notEqual(stored.key_hash,k.key);assert.equal(stored.key_hash.length,64);
 assert.equal((await s.library('/download/'+slug)).status,404);
 assert.equal((await s.library('/redeem',{key:k.key},alice,'https://other.example')).status,403);
 assert.equal((await s.library('/redeem',{key:k.key})).status,200);
 assert.equal((await s.library('/redeem',{key:k.key},bob)).status,400);
 assert.equal((await s.library('/download/'+slug,undefined,bob)).status,404);
 const d=await s.library('/download/'+slug);assert.equal(await d.text(),'return 42');assert.match(d.headers.get('Content-Disposition'),/attachment/);
 assert.equal((await (await s.library('')).json()).projects[0].access,1);
 const admin=await (await s.access('')).json();assert.equal('key_hash' in admin.keys[0],false);
 const detail=await (await s.access('?slug='+slug+'&search=active&page=0')).json();assert.equal(detail.total,1);assert.equal(detail.counts.active,1);assert.equal(detail.keys.length,1);assert.ok(detail.events.some(e=>e.action==='script.download'));
 assert.equal((await s.access('/revoke',{slug,id:k.id})).status,200);
 assert.equal((await s.library('/download/'+slug)).status,404);
 assert.equal(s.db.prepare("SELECT count(*) n FROM wx_desktop_audit WHERE action='script.download'").get().n,1);
});
test('public compatibility, permissions, block/unblock, expiry and direct grants',async()=>{
 const s=setup(true);const slug='public-hub';await publish(s,slug,'public');
 assert.equal(await (await s.raw(slug)).text(),'return 42');
 assert.equal((await s.access('/mode',{slug,mode:'restricted'},alice,'Owner')).status,403);
 assert.equal((await s.access('/mode',{slug,mode:'restricted'},owner,'Staff')).status,403);
 assert.equal((await s.access('/mode',{slug,mode:'restricted'},owner,'Owner','https://other.example')).status,403);
 assert.equal((await s.access('/mode',{slug,mode:'restricted'})).status,200);
 assert.equal((await s.raw(slug)).status,404);
 const k=await (await s.access('/keys',{slug,label:'Direct',days:1,userId:alice})).json();assert.equal(k.key,null);
 assert.equal((await s.library('/download/'+slug)).status,200);
 await s.access('/block',{slug,userId:alice,blocked:true});assert.equal((await s.library('/download/'+slug)).status,404);
 assert.equal((await s.access('/keys',{slug,label:'Blocked',days:0,userId:alice})).status,409);
 await s.access('/block',{slug,userId:alice,blocked:false});assert.equal((await s.library('/download/'+slug)).status,200);
 s.db.prepare('UPDATE wx_script_keys SET expires=? WHERE id=?').run(Date.now()-1,k.id);
 assert.equal((await s.library('/download/'+slug)).status,404);
 await s.access('/mode',{slug,mode:'public'});assert.equal((await s.raw(slug)).status,200);
 await s.scripts('/unpublish',{slug});assert.equal((await s.raw(slug)).status,404);assert.equal((await s.library('/download/'+slug)).status,404);
});
test('draft deletion cannot remove live version, rename preserves stable URL',async()=>{
 const s=setup();const slug='sample-hub',v=await publish(s,slug,'public');
 assert.equal((await s.scripts('/delete-draft',{slug,id:v.id})).status,409);
 const next=await (await s.scripts('',{slug,name:'Sample',source:'return 7',obfuscate:false})).json();
 assert.equal((await s.scripts('/delete-draft',{slug,id:next.id})).status,200);
 assert.equal((await s.scripts('/source/'+next.id)).status,404);
 assert.equal((await s.scripts('/rename',{slug,name:'Renamed'})).status,200);
 assert.equal((await (await s.scripts('')).json()).projects[0].name,'Renamed');
 assert.equal(await (await s.raw(slug)).text(),'return 42');
});
test('redeem rate limit, blocked redemption, permanent keys',async()=>{
 const s=setup();const slug='private-hub';await publish(s);
 const k=await (await s.access('/keys',{slug,label:'Permanent',days:0})).json();
 await s.access('/block',{slug,userId:alice,blocked:true});
 assert.equal((await s.library('/redeem',{key:k.key})).status,400);
 await s.access('/block',{slug,userId:alice,blocked:false});
 assert.equal((await s.library('/redeem',{key:k.key})).status,200);
 assert.equal(s.db.prepare('SELECT expires FROM wx_script_keys WHERE id=?').get(k.id).expires,null);
 for(let i=0;i<8;i++)assert.equal((await s.library('/redeem',{key:'invalid'})).status,400);
 assert.equal((await s.library('/redeem',{key:'invalid'})).status,429);
});
test('Worker routing: authenticated member library independent from Discord bot, staff denied',async()=>{
 const s=setup();await publish(s);
 const token='test-cookie';const hash=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token))).toString('hex');
 s.db.prepare('INSERT INTO sessions VALUES (?,?,?,?)').run(hash,alice,'Alice',Date.now()+60000);
 const orig=globalThis.fetch;globalThis.fetch=async()=>new Response('{}',{status:404});
 try{
  const call=path=>worker.fetch(new Request(base+path,{headers:{Cookie:'wx_session='+token}}),s.env);
  assert.equal((await (await call('/api/me')).json()).role,'Member');
  assert.equal((await call('/api/library')).status,200);
  assert.equal((await call('/api/script-access')).status,403);
  assert.equal((await call('/api/data')).status,403);
  assert.equal((await worker.fetch(request('/api/library'),s.env)).status,401);
  globalThis.fetch=async()=>new Response('{}',{status:503});
  assert.equal((await (await call('/api/me')).json()).roleStatus,'unavailable');
  assert.equal((await call('/api/library')).status,200);
 }finally{globalThis.fetch=orig;}
});
test('short public URL keeps old route, restricted source and license purposes isolated',async()=>{
 const s=setup();const publicSlug='public-demo',privateSlug='private-demo';
 await publish(s,publicSlug,'public');await publish(s,privateSlug,'restricted');
 const req=path=>worker.fetch(request(path),s.env);
 assert.equal(await (await req('/s/'+publicSlug)).text(),'return 42');
 assert.equal(await (await req('/raw/'+publicSlug+'.lua')).text(),'return 42');
 assert.equal((await req('/s/'+privateSlug)).status,404);
 assert.equal((await req('/s/'+publicSlug+'.lua')).status,404);
 const scriptKey=await (await s.access('/keys',{slug:privateSlug,label:'Script test',days:0})).json();
 assert.equal((await worker.fetch(request('/api/license/check',{key:scriptKey.key}),s.env)).status,400);
 // Desktop keys are not accepted in the script redemption endpoint.
 const desktopKey='WYRIX-ABCD-EFGH-JKLM-NPQR-X7Y8';
 const digest=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(desktopKey))).toString('hex');
 s.db.prepare('INSERT INTO wx_desktop_licenses(id,key_hash,label,days,created) VALUES(?,?,?,?,?)').run('a'.repeat(32),digest,'App test',0,Date.now());
 assert.equal((await s.library('/redeem',{key:desktopKey})).status,400);
 assert.equal((await s.library('/redeem',{key:scriptKey.key})).status,200);
 assert.equal((await req('/s/'+privateSlug)).status,404);
 await s.access('/mode',{slug:publicSlug,mode:'restricted'});
 assert.equal((await req('/s/'+publicSlug)).status,404);
 assert.equal((await req('/raw/'+publicSlug+'.lua')).status,404);
});
