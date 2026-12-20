import test from 'node:test';import assert from 'node:assert/strict';import {DatabaseSync} from 'node:sqlite';import {readFileSync} from 'node:fs';
import {ownerDatabase,recordActivity,accountBlocked} from './owner-db.mjs';
import {releaseAdmin,currentRelease,publishedRelease,releaseChunk,digest,compareVersions,BLOCK} from './release-manager.mjs';
import {desktop} from './desktop.mjs';import {issueDownload,authorizeDownload,verifyDevice} from './license-devices.mjs';
const owner='123456789012345678',user='223456789012345678', origin='https://example.test';
const wrapper=db=>({prepare(sql){return {bind(...args){return {run:async()=>db.prepare(sql).run(...args),first:async()=>db.prepare(sql).get(...args),all:async()=>({results:db.prepare(sql).all(...args)})}}}},async batch(stmts){db.exec('BEGIN');try{for(const s of stmts)await s.run();db.exec('COMMIT')}catch(e){db.exec('ROLLBACK');throw e;}}});
function fixture(){const db=new DatabaseSync(':memory:'),files=new DatabaseSync(':memory:');db.exec(readFileSync(new URL('./migrations/0002_desktop_licenses.sql',import.meta.url),'utf8'));const e={DB:wrapper(db),DESKTOP_FILES:wrapper(files),OWNER_ID:owner,CLIENT_ID:'1',CLIENT_SECRET:'test',BASE_URL:origin,SYNC_SECRET:'a'.repeat(64)};return {db,files,e};}
const req=(p,method='GET',data,headers={})=>new Request(origin+p,{method,headers:{...(data?{'Content-Type':'application/json'}:{}),...(method!=='GET'?{Origin:origin}:{}),...headers},...(data?{body:JSON.stringify(data)}:{})});
test('database is owner only, records access without credentials, block and unblock preserve keys, block revokes sessions and grants',async()=>{
 const {db,files,e}=fixture();try{
 const now=Date.now(),session='c'.repeat(64),id='f'.repeat(32),secret='b'.repeat(64);
 const sessionHash=await digest(new TextEncoder().encode(session));
 db.prepare('INSERT INTO wx_desktop_sessions(token_hash,user_id,username,expires) VALUES(?,?,?,?)').run(sessionHash,user,'Test customer',now+600000);
 db.prepare('INSERT INTO wx_desktop_licenses(id,key_hash,label,days,created,claimed_by) VALUES(?,?,?,?,?,?)').run(id,secret,'Premium',0,now,user);
 assert.equal(await verifyDevice(e,user,session,'d'.repeat(64)),true);
 const grant=await issueDownload(e,user,id,origin,'0.8.2');assert(grant.url);
 await recordActivity(e,user,{displayName:'Test customer',avatar:'a'.repeat(32)},'0.7.2','license-check',now-200000);
 await recordActivity(e,user,{displayName:'Test customer'},'0.7.2','license-check',now);
 assert.equal((await ownerDatabase(req('/api/owner/database'),e,user)).status,403);
 const response=await ownerDatabase(req('/api/owner/database?q=Test'),e,owner);assert.equal(response.status,200);const data=await response.json();assert.equal(data.total,1);assert.equal(data.rows[0].launches,2);assert.equal(data.rows[0].version,'0.7.2');
 const detail=await (await ownerDatabase(req('/api/owner/database/'+user),e,owner)).json();const json=JSON.stringify(detail);assert(!json.includes(secret)&&!json.includes(sessionHash)&&!json.includes(session));assert.equal(detail.keys.length,1);assert.equal(detail.events.length,2);assert.equal(detail.sessions.n,1);
 assert.equal((await ownerDatabase(req('/api/owner/database/'+user,'POST',{action:'block',reason:'Test'},{Origin:'https://evil.test'}),e,owner)).status,403);
 assert.equal((await ownerDatabase(req('/api/owner/database/'+user,'POST',{action:'block',reason:'Test'}),e,owner)).status,200);
 assert(await accountBlocked(e,user));assert.equal(await authorizeDownload(new Request(grant.url),e),false);assert.equal(await issueDownload(e,user,id,origin,'0.8.2'),null);assert.equal(db.prepare('SELECT count(*) n FROM wx_desktop_sessions').get().n,0);
 assert.equal(db.prepare('SELECT revoked FROM wx_desktop_licenses WHERE id=?').get(id).revoked,null);
 assert.equal((await desktop(req('/api/bot','POST',{action:'status',actorId:user},{Authorization:'Bearer '+e.SYNC_SECRET}),e)).status,403);
 assert.equal((await ownerDatabase(req('/api/owner/database/'+user,'POST',{action:'unblock'}),e,owner)).status,200);assert.equal(await accountBlocked(e,user),false);assert(await issueDownload(e,user,id,origin,'0.8.2'));
 }finally{db.close();files.close()}
});
test('owner-only resumable private releases enforce chunk digest, complete, publish, immutable file metadata',async()=>{
 const {db,files,e}=fixture();try{
 const version='0.7.2',binary=new Uint8Array(128);binary[0]=77;binary[1]=90;const hash=await digest(binary),manifest={version,size:binary.length,sha:hash,hashes:[hash],notes:'Test only'};
 assert.equal((await releaseAdmin(req('/api/desktop/releases','POST',manifest),e,user)).status,403);
 assert.equal((await releaseAdmin(req('/api/desktop/releases','POST',manifest),e,owner)).status,201);
 assert.equal(await currentRelease(e),null);
 assert.equal((await releaseAdmin(req('/api/desktop/releases/'+version+'/publish','POST',{}),e,owner)).status,409);
 const put=body=>new Request(origin+'/api/desktop/releases/'+version+'/chunk/0',{method:'PUT',headers:{Origin:origin,'Content-Type':'application/octet-stream'},body});
 assert.equal((await releaseAdmin(put(new Uint8Array(128)),e,owner)).status,400);
 assert.equal((await releaseAdmin(put(binary),e,owner)).status,200);
 assert.equal((await releaseAdmin(req('/api/desktop/releases/'+version+'/complete','POST',{}),e,owner)).status,200);
 assert.equal(await publishedRelease(e,version),null);
 assert.equal((await releaseAdmin(req('/api/desktop/releases/'+version+'/publish','POST',{}),e,owner)).status,200);
 const r=await currentRelease(e);assert.equal(r.version,version);assert.equal(r.sha,hash);assert.deepEqual(await releaseChunk(e,r,0),binary);
 assert.equal((await releaseAdmin(put(binary),e,owner)).status,409);
 assert.equal((await releaseAdmin(req('/api/desktop/releases','POST',{...manifest,sha:'a'.repeat(64)}),e,owner)).status,409);
 assert.equal(compareVersions('0.10.0','0.9.9'),1);
 }finally{db.close();files.close()}
});
