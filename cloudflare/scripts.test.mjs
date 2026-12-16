import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {scriptsApi,rawScript,packLua} from './scripts.mjs';
const base='https://wyrixx.example';
function setup(){
 const db=new DatabaseSync(':memory:');
 for(const name of ['0001_initial.sql','0002_desktop_licenses.sql','0003_script_studio.sql'])db.exec(readFileSync(new URL('./migrations/'+name,import.meta.url),'utf8'));
 const DB={prepare(sql){return {bind(...args){const stmt=db.prepare(sql);return {all:async()=>({results:stmt.all(...args)}),first:async()=>stmt.get(...args),run:async()=>stmt.run(...args)}}}},async batch(stmts){db.exec('BEGIN');try{for(const stmt of stmts)await stmt.run();db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}}};
 const env={DB,OWNER_ID:'owner',BASE_URL:base};
 const call=(path,body,role='Owner',actor='owner',origin=base)=>scriptsApi(new Request(base+path,body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json',Origin:origin},body:JSON.stringify(body)}),env,actor,role,base);
 const raw=slug=>rawScript(new Request(base+'/raw/'+slug+'.lua'),env);
 return {db,call,raw};
}
test('Owner-only, same-origin writes, no source available before publication',async()=>{
 const {call,raw}=setup();
 const draft={slug:'test-hub',name:'Test Hub',source:'return 123',obfuscate:false};
 assert.equal((await call('/api/scripts',draft,'Staff')).status,403);
 assert.equal((await call('/api/scripts',draft,'Owner','not-owner')).status,403);
 assert.equal((await call('/api/scripts',draft,'Owner','owner','https://other.example')).status,403);
 assert.equal((await call('/api/scripts',{...draft,slug:'../bad'})).status,400);
 assert.equal((await call('/api/scripts',{...draft,source:'x'.repeat(128*1024+1)})).status,400);
 assert.equal((await raw('test-hub')).status,404);
 const first=await call('/api/scripts',draft);assert.equal(first.status,201);const {id}=await first.json();
 assert.equal((await raw('test-hub')).status,404);
 assert.equal((await call('/api/scripts/source/'+id,undefined,'Staff')).status,403);
 assert.equal((await (await call('/api/scripts/source/'+id)).json()).source,draft.source);
 assert.equal((await call('/api/scripts/publish',{slug:'different',id})).status,404);
 assert.equal((await call('/api/scripts/publish',{slug:draft.slug,id})).status,200);
 const published=await raw(draft.slug);assert.equal(await published.text(),draft.source);assert.equal(published.headers.get('Cache-Control'),'no-store');
 const data=await (await call('/api/scripts')).json();assert.equal(data.versions.length,1);assert.equal('source' in data.versions[0],false);
 assert.equal((await call('/api/scripts/unpublish',{slug:draft.slug})).status,200);assert.equal((await raw(draft.slug)).status,404);
});
test('Version rollback, reversible byte packaging, audit entries',async()=>{
 const {db,call,raw}=setup();const slug='demo-hub';
 const source='-- café 😀\nreturn "ok"\n';
 const packed=packLua(source);
 const encoded=Array.from(packed.matchAll(/\\(\d{3})/g),m=>Number(m[1]));
 assert.equal(new TextDecoder().decode(Uint8Array.from(encoded)),source);
 const v1=await (await call('/api/scripts',{slug,name:'Demo',source,obfuscate:true})).json();
 const v2=await (await call('/api/scripts',{slug,name:'Demo',source:'return 2',obfuscate:false})).json();
 await call('/api/scripts/publish',{slug,id:v2.id});assert.equal(await (await raw(slug)).text(),'return 2');
 await call('/api/scripts/publish',{slug,id:v1.id});assert.equal(await (await raw(slug)).text(),packed);
 const data=await (await call('/api/scripts')).json();assert.deepEqual(data.versions.map(v=>v.version).sort(),[1,2]);
 assert.equal(db.prepare('SELECT COUNT(*) AS n FROM wx_desktop_audit').get().n,4);
});
