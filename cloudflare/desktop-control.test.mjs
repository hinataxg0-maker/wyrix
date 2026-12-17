import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {desktopControl,readDesktopPolicy,desktopStatus,versionAllows} from './desktop-control.mjs';
const origin='https://wyrix.example';
function fixture(){
  const db=new DatabaseSync(':memory:');
  db.exec('CREATE TABLE wx_desktop_audit(actor TEXT,action TEXT,target TEXT,created INTEGER)');
  const wrapper={prepare(sql){return {bind(...args){return {run:async()=>db.prepare(sql).run(...args),first:async()=>db.prepare(sql).get(...args)};}};},async batch(stmts){db.exec('BEGIN');try{for(const stmt of stmts)await stmt.run();db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}}};
  return {env:{OWNER_ID:'owner',DB:wrapper},db};
}
const request=(data,host=origin)=>new Request(origin+'/api/desktop/control',{method:'PUT',headers:{'Content-Type':'application/json',Origin:host},body:JSON.stringify(data)});
test('owner only, strict origin, valid input, persists policy and audits',async()=>{
  const {env,db}=fixture();
  assert.equal((await readDesktopPolicy(env)).mode,'online');
  const data={mode:'maintenance',message:'Updating',minVersion:'0.7.0'};
  assert.equal((await desktopControl(request(data),env,'staff')).status,403);
  assert.equal((await desktopControl(request(data,'https://evil.test'),env,'owner')).status,403);
  assert.equal((await desktopControl(request({...data,mode:'unknown'}),env,'owner')).status,400);
  const res=await desktopControl(request(data),env,'owner');assert.equal(res.status,200);
  assert.equal((await res.json()).policy.mode,'maintenance');
  assert.equal(db.prepare('SELECT count(*) AS n FROM wx_desktop_audit').get().n,1);
  assert.equal((await desktopStatus(new Request(origin,{headers:{'X-Wyrix-Version':'0.7.0'}}),env)).enabled,false);
  await desktopControl(request({...data,mode:'online'}),env,'owner');
  assert.equal((await desktopStatus(new Request(origin,{headers:{'X-Wyrix-Version':'0.6.3'}}),env)).reason,'update-required');
  assert.equal((await desktopStatus(new Request(origin,{headers:{'X-Wyrix-Version':'0.7.0'}}),env)).enabled,true);
  await desktopControl(request({...data,mode:'stopped'}),env,'owner');
  assert.equal((await desktopStatus(new Request(origin,{headers:{'X-Wyrix-Version':'9.9.9'}}),env)).reason,'stopped');
  db.close();
});
test('minimum version is numeric and unknown versions are rejected only when a minimum is set',()=>{
  assert(versionAllows('0.10.0','0.9.9'));assert(!versionAllows('0.6.9','0.7.0'));assert(!versionAllows('','0.7.0'));assert(versionAllows('',''));
});
