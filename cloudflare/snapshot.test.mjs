import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import worker from './worker.mjs';
import {normalizeSnapshot} from './snapshot.mjs';
const data={overview:[{bot:'WYRIX',members:5,token:'secret'}],tickets:[{channel:'123456789012345678',user:'223456789012345678'}],scripts:[],giveaways:[],audit:[{actor:'223456789012345678',action:'warn',detail:'WYRIX-'+'a'.repeat(48),time:'2026-01-01'}]};
test('snapshot allowlists fields and redacts license secrets',()=>{
 const d=normalizeSnapshot(data);
 assert.equal(d.overview[0].token,undefined);
 assert.equal(d.audit[0].detail,'[redacted]');
 assert.throws(()=>normalizeSnapshot({}));
});
test('worker authenticates and validates sync; role-filtered read',async()=>{
 const db=new DatabaseSync(':memory:');
 for(const f of ['0001_initial.sql','0002_desktop_licenses.sql'])db.exec(readFileSync(new URL('./migrations/'+f,import.meta.url),'utf8'));
 const DB={prepare(sql){return {bind(...args){const stmt=db.prepare(sql);return {first:async()=>stmt.get(...args),run:async()=>stmt.run(...args),all:async()=>({results:stmt.all(...args)})}},first:async()=>db.prepare(sql).get(),all:async()=>({results:db.prepare(sql).all()})}}};
 const e={DB,BASE_URL:'https://example.test',SYNC_SECRET:'b'.repeat(64),OWNER_ID:'223456789012345678',OWNER_ROLE_ID:'owner',STAFF_ROLE_ID:'staff',GUILD_ID:'guild',DISCORD_TOKEN:'test'};
 const call=(body,token=e.SYNC_SECRET)=>worker.fetch(new Request(e.BASE_URL+'/api/sync',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify(body)}),e);
 assert.equal((await call(data,'wrong')).status,401);
 assert.equal((await call({})).status,400);
 assert.equal((await call(data)).status,200);
 const stored=JSON.parse(db.prepare('SELECT data FROM snapshot').get().data);
 assert.equal(stored.overview[0].token,undefined);
 const sid='abc';
 const hash=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(sid))).toString('hex');
 db.prepare('INSERT INTO sessions VALUES(?,?,?,?)').run(hash,e.OWNER_ID,'test',Date.now()+60000);
 const real=globalThis.fetch;
 try{
  globalThis.fetch=async()=>Response.json({roles:['staff']});
  let resp=await worker.fetch(new Request(e.BASE_URL+'/api/data',{headers:{Cookie:'wx_session='+sid}}),e);
  assert.deepEqual(Object.keys((await resp.json()).data),['tickets']);
  globalThis.fetch=async()=>Response.json({roles:['owner']});
  resp=await worker.fetch(new Request(e.BASE_URL+'/api/data',{headers:{Cookie:'wx_session='+sid}}),e);
  assert.equal(resp.status,200);
  assert.ok((await resp.json()).data.audit);
 }finally{globalThis.fetch=real;db.close();}
});
