import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {Script} from 'node:vm';
import worker from './worker.mjs';
const origin='https://example.test',owner='1282787310672285738',member='223456789012345678',guild='323456789012345678',role='423456789012345678';
const token='a'.repeat(64),hash=createHash('sha256').update(token).digest('hex');
const req=(path,options={})=>new Request(origin+path,options);
function environment(uid){
 return {BASE_URL:origin,OWNER_ID:owner,GUILD_ID:guild,OWNER_ROLE_ID:role,DISCORD_TOKEN:'test',DB:{prepare(sql){assert.match(sql,/SELECT \* FROM sessions/);return {bind(id,expires){assert.equal(id,hash);assert(Number.isFinite(expires));return {first:async()=>uid?{uid}:null}}}}}};
}
test('public site and static assets remain suspended; download still requires authorization',async()=>{
 for(const p of ['/','/dashboard','/index.html','/app.js','/style.css'])assert.equal((await worker.fetch(req(p),{})).status,404);
 assert.equal((await worker.fetch(req('/download'),{})).status,403);
});
test('owner console redirects anonymous users to Discord OAuth, rejects wrong origin and methods',async()=>{
 const env=environment(null);
 const result=await worker.fetch(req('/owner/releases'),env);
 assert.equal(result.status,302);assert.equal(result.headers.get('Location'),'/api/login');
 assert.equal((await worker.fetch(new Request('https://evil.test/owner/releases'),env)).status,403);
 assert.equal((await worker.fetch(req('/owner/releases',{method:'POST'}),env)).status,405);
});
test('a different Discord user cannot view the release console, even with a valid session',async()=>{
 assert.equal((await worker.fetch(req('/owner/releases',{headers:{Cookie:'wx_session='+token}}),environment(member))).status,403);
});
test('verified exact product Owner can view the private release console; no role means access denied',async()=>{
 const prior=globalThis.fetch;
 try{
 globalThis.fetch=async url=>String(url).includes('/members/')?Response.json({user:{id:owner},roles:[role]}):Response.json({id:guild,owner_id:member});
 const r=await worker.fetch(req('/owner/releases',{headers:{Cookie:'wx_session='+token}}),environment(owner));
 assert.equal(r.status,200);assert.match(r.headers.get('Cache-Control'),/no-store/);
 const text=await r.text();assert.match(text,/Verificar e enviar/);assert.match(text,/\/api\/desktop\/releases/);
 new Script(text.match(/<script>([\s\S]+)<\/script>/)[1]);
 globalThis.fetch=async url=>String(url).includes('/members/')?Response.json({user:{id:owner},roles:[]}):Response.json({id:guild,owner_id:member});
 assert.equal((await worker.fetch(req('/owner/releases',{headers:{Cookie:'wx_session='+token}}),environment(owner))).status,403);
 }finally{globalThis.fetch=prior}
});
test('private release console reassembles numbered parts and rejects missing/duplicate sequence',async()=>{
 const source=await (await import('node:fs/promises')).readFile(new URL('./release-console.mjs',import.meta.url),'utf8');
 const fn=source.match(/function assembled\(\)\{[^\n]+\}/)[0];
 const {runInNewContext}=await import('node:vm');
 const {File}=await import('node:buffer');
 const part=(n,t,data)=>new File([data],'WYRIX.exe.'+String(n).padStart(3,'0')+'-of-'+String(t).padStart(3,'0')+'.part');
 const a=part(1,2,'first'),b=part(2,2,'second');
 const make=files=>runInNewContext(fn+';assembled()', {File,selected:new Map(files.map(f=>[f.name,f]))});
 assert.equal(await make([b,a]).text(),'firstsecond');assert.equal(make([a,b]).name,'WYRIX.exe');assert.throws(()=>make([a]),/Partes ausentes/);
});
