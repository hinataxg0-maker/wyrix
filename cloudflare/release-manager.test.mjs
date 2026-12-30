import test from 'node:test';
import assert from 'node:assert/strict';
import {releaseFileName,validPackageHeader,compareVersions} from './release-manager.mjs';

test('portable ZIP releases use a stable Windows portable filename',()=>{
  assert.equal(releaseFileName('0.8.2','zip'),'WYRIX-0.8.2-Windows-Portable.zip');
  assert.equal(releaseFileName('0.8.2','exe'),'WYRIX-0.8.2.exe');
});

test('only matching package signatures are accepted',()=>{
  const zip=new Uint8Array([0x50,0x4b,0x03,0x04,0x00]);
  const exe=new Uint8Array([0x4d,0x5a,0x00,0x00]);
  assert.equal(validPackageHeader('WYRIX-0.8.2-Windows-Portable.zip',zip),true);
  assert.equal(validPackageHeader('WYRIX-0.8.2.exe',exe),true);
  assert.equal(validPackageHeader('WYRIX-0.8.2.exe',zip),false);
  assert.equal(validPackageHeader('WYRIX-0.8.2-Windows-Portable.zip',exe),false);
  assert.equal(validPackageHeader('WYRIX-0.8.2-Windows-Portable.zip',new Uint8Array([0x50,0x4b])),false);
});

test('release versions must be newer than the legacy installer',()=>{
  assert.equal(compareVersions('0.8.2','0.7.1'),1);
  assert.equal(compareVersions('0.7.1','0.7.1'),0);
  assert.equal(compareVersions('0.8.2','invalid'),null);
  assert.throws(()=>releaseFileName('../0.8.2','zip'));
  assert.throws(()=>releaseFileName('0.8.2','msi'));
});

test('small fragments reconstruct and verify an immutable release chunk without touching existing data',async()=>{
 const {DatabaseSync}=await import('node:sqlite');
 const {releaseAdmin,FRAGMENT,digest,releaseChunk}=await import('./release-manager.mjs');
 const db=new DatabaseSync(':memory:');
 const adapter={prepare(sql){return {bind(...args){return {first:async()=>db.prepare(sql).get(...args),all:async()=>({results:db.prepare(sql).all(...args)}),run:async()=>db.prepare(sql).run(...args)}}}},async batch(qs){db.exec('BEGIN');try{for(const q of qs)await q.run();db.exec('COMMIT')}catch(e){db.exec('ROLLBACK');throw e}}};
 const env={OWNER_ID:'owner',DESKTOP_FILES:adapter};
 const data=new Uint8Array(FRAGMENT+37);data.set([0x4d,0x5a]);data[100]=77;
 const hash=await digest(data);const base='https://example.test/api/desktop/releases';
 const call=(path,method='GET',body,actor='owner')=>releaseAdmin(new Request(base+path,{method,headers:{Origin:'https://example.test','Content-Type':body instanceof Uint8Array?'application/octet-stream':'application/json'},...(body===undefined?{}:{body:body instanceof Uint8Array?body:JSON.stringify(body)})}),env,actor);
 assert.equal((await call('','POST',{version:'0.8.2',size:data.length,sha:hash,hashes:[hash]})).status,201);
 assert.equal((await call('/0.8.2/fragment/0/0','PUT',data.slice(0,FRAGMENT),'other')).status,403);
 assert.equal((await call('/0.8.2/fragment/0/0','PUT',data.slice(0,FRAGMENT))).status,200);
 assert.equal((await call('/0.8.2/assemble/0','POST',{})).status,409);
 const wrong=data.slice(FRAGMENT);wrong[0]=1;
 assert.equal((await call('/0.8.2/fragment/0/1','PUT',wrong)).status,200);
 assert.equal((await call('/0.8.2/assemble/0','POST',{})).status,400);
 assert.equal((await call('/0.8.2/fragment/0/1','PUT',data.slice(FRAGMENT))).status,200);
 assert.equal((await call('/0.8.2/assemble/0','POST',{})).status,200);
 assert.deepEqual(await releaseChunk(env,{version:'0.8.2',block:1048576,size:data.length},0),data);
 assert.equal(db.prepare('SELECT count(*) n FROM wx_release_fragments').get().n,0);
 assert.equal((await call('/0.8.2/complete','POST',{})).status,200);
 assert.equal((await call('/0.8.2/fragment/0/0','PUT',data.slice(0,FRAGMENT))).status,409);
 db.close();
});
