import {meta as legacy,installerReady,installerStream} from './private-installer.mjs';
const q=(e,sql,...args)=>e.DESKTOP_FILES.prepare(sql).bind(...args);
const out=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const version=/^(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,2})$/,sha=/^[a-f0-9]{64}$/;
export const BLOCK=1048576,MAX_SIZE=150*BLOCK,FRAGMENT=262144;
export function releaseFileName(value,format='exe'){
 if(!version.test(value))throw Error('Invalid release version');
 if(format==='zip')return 'WYRIX-'+value+'-Windows-Portable.zip';
 if(format==='exe')return 'WYRIX-'+value+'.exe';
 throw Error('Invalid release format');
}
export function validPackageHeader(name,data){
 if(!(data instanceof Uint8Array))return false;
 if(name.endsWith('.zip'))return data.length>=4&&data[0]===0x50&&data[1]===0x4b&&data[2]===0x03&&data[3]===0x04;
 return name.endsWith('.exe')&&data.length>=2&&data[0]===0x4d&&data[1]===0x5a;
}
export const compareVersions=(a,b)=>{if(!version.test(a||'')||!version.test(b||''))return null;const x=a.split('.').map(Number),y=b.split('.').map(Number);for(let i=0;i<3;i++)if(x[i]!==y[i])return Math.sign(x[i]-y[i]);return 0;};
export const digest=async data=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),x=>x.toString(16).padStart(2,'0')).join('');
const encode=data=>{let s='';const a=new Uint8Array(data);for(let i=0;i<a.length;i+=16384)s+=String.fromCharCode(...a.subarray(i,i+16384));return btoa(s);};
const decode=s=>{const raw=atob(s),a=new Uint8Array(raw.length);for(let i=0;i<raw.length;i++)a[i]=raw.charCodeAt(i);return a;};
async function schema(e){
 await e.DESKTOP_FILES.batch([
 q(e,"CREATE TABLE IF NOT EXISTS wx_releases (version TEXT PRIMARY KEY, name TEXT NOT NULL, size INTEGER NOT NULL, sha TEXT NOT NULL, hashes TEXT NOT NULL, notes TEXT NOT NULL, created INTEGER NOT NULL, ready INTEGER, published INTEGER)"),
 q(e,"CREATE TABLE IF NOT EXISTS wx_release_chunks (version TEXT NOT NULL REFERENCES wx_releases(version), n INTEGER NOT NULL, bytes INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY(version,n))"),
 q(e,"CREATE TABLE IF NOT EXISTS wx_release_fragments (version TEXT NOT NULL REFERENCES wx_releases(version), n INTEGER NOT NULL, part INTEGER NOT NULL, bytes INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY(version,n,part))"),
 q(e,"CREATE TABLE IF NOT EXISTS wx_release_current (id INTEGER PRIMARY KEY CHECK(id=1), version TEXT NOT NULL REFERENCES wx_releases(version))")
 ]);
}
function publicMeta(row){return {version:row.version,name:row.name,size:row.size,block:BLOCK,sha:row.sha,notes:row.notes||'',created:row.created||null,ready:row.ready||null,published:row.published||null};}
const legacyMeta=()=>({...legacy,notes:'',legacy:true,ready:true,published:true});
export async function currentRelease(e){
 if(!e.DESKTOP_FILES)return null;
 try{const row=await q(e,'SELECT r.* FROM wx_release_current c JOIN wx_releases r ON c.version=r.version WHERE c.id=1 AND r.ready IS NOT NULL AND r.published IS NOT NULL').first();if(row)return publicMeta(row);}
 catch(error){if(!/no such table/i.test(String(error?.message)))throw error;}
 return await installerReady(e)?legacyMeta():null;
}
export async function publishedRelease(e,v){
 if(!version.test(v||''))return null;
 if(v===legacy.version)return await installerReady(e)?legacyMeta():null;
 const row=await q(e,'SELECT * FROM wx_releases WHERE version=? AND ready IS NOT NULL AND published IS NOT NULL',v).first();
 return row?publicMeta(row):null;
}
export async function releaseChunk(e,m,n){
 const a=n*m.block,b=Math.min(m.size-1,a+m.block-1);
 if(m.legacy)return installerStream(e,a,b);
 const row=await q(e,'SELECT bytes,data FROM wx_release_chunks WHERE version=? AND n=?',m.version,n).first();
 if(!row)throw Error('Missing chunk');const data=decode(row.data);
 if(data.length!==b-a+1||data.length!==row.bytes)throw Error('Corrupt chunk');
 return data;
}
export async function releaseAdmin(r,e,actor){
 if(!e.OWNER_ID||actor!==e.OWNER_ID)return out({error:'Product owner only'},403);
 if(!e.DESKTOP_FILES)return out({error:'Private storage unavailable'},503);
 const u=new URL(r.url),p=u.pathname;
 if(r.method!=='GET'&&r.headers.get('Origin')!==u.origin)return out({error:'Invalid origin'},403);
 await schema(e);
 if(p==='/api/desktop/releases'&&r.method==='GET'){
  const rows=(await q(e,'SELECT version,name,size,sha,notes,created,ready,published,(SELECT COUNT(*) FROM wx_release_chunks c WHERE c.version=r.version) AS chunks FROM wx_releases r ORDER BY created DESC LIMIT 100').all()).results;
  return out({current:await currentRelease(e),releases:rows.map(x=>({...publicMeta(x),chunks:x.chunks})),maxSize:MAX_SIZE,block:BLOCK,fragment:FRAGMENT});
 }
 if(p==='/api/desktop/releases'&&r.method==='POST'){
  if(!r.headers.get('Content-Type')?.startsWith('application/json'))return out({error:'JSON required'},400);
  let x;try{const raw=await r.text();if(raw.length>24000)throw Error();x=JSON.parse(raw)}catch{return out({error:'Invalid manifest'},400)}
  const v=x?.version,size=x?.size,h=x?.hashes,notes=String(x?.notes||'').trim(),format=x?.format===undefined?'exe':x.format;
  let name;try{name=releaseFileName(v,format)}catch{return out({error:'Invalid release format'},400)}
  if(compareVersions(v,legacy.version)!==1||!Number.isSafeInteger(size)||size<64||size>MAX_SIZE||!sha.test(x?.sha||'')||!Array.isArray(h)||h.length!==Math.ceil(size/BLOCK)||h.some(y=>!sha.test(y))||notes.length>2000)return out({error:'Invalid version, file size or digest manifest'},400);
  const old=await q(e,'SELECT * FROM wx_releases WHERE version=?',v).first();
  if(old){if(old.name!==name||old.sha!==x.sha||old.size!==size||old.hashes!==JSON.stringify(h))return out({error:'Version already reserved for a different file'},409);return out({ok:true,release:publicMeta(old)});}
  await q(e,'INSERT INTO wx_releases(version,name,size,sha,hashes,notes,created) VALUES(?,?,?,?,?,?,?)',v,name,size,x.sha,JSON.stringify(h),notes,Date.now()).run();
  return out({ok:true},201);
 }
 if(p==='/api/desktop/releases/fallback'&&r.method==='POST'){
  if(!await installerReady(e))return out({error:'Fallback unavailable'},409);
  await q(e,'DELETE FROM wx_release_current WHERE id=1').run();await audit(e,actor,'release.fallback',legacy.version);return out({ok:true});
 }
 const m=p.match(/^\/api\/desktop\/releases\/([0-9.]+)\/(status|complete|publish|chunk\/(\d{1,3})|fragment\/(\d{1,3})\/(\d{1,2})|assemble\/(\d{1,3}))$/);
 if(!m||!version.test(m[1]))return out({error:'Not found'},404);
 const v=m[1],action=m[2],row=await q(e,'SELECT * FROM wx_releases WHERE version=?',v).first();
 if(!row)return out({error:'Release not found'},404);
 const total=Math.ceil(row.size/BLOCK);
 if(action==='status'&&r.method==='GET'){
  const chunks=(await q(e,'SELECT n FROM wx_release_chunks WHERE version=? ORDER BY n',v).all()).results.map(x=>x.n);
  return out({release:publicMeta(row),chunks,total});
 }
 if(m[4]!==undefined&&r.method==='PUT'){
  if(row.ready)return out({error:'Verified release is immutable'},409);
  const n=Number(m[4]),part=Number(m[5]),length=Math.min(BLOCK,row.size-n*BLOCK),expected=Math.min(FRAGMENT,length-part*FRAGMENT);
  if(n<0||n>=total||part<0||part>=Math.ceil(length/FRAGMENT)||expected<1||r.headers.get('Content-Type')!=='application/octet-stream'||Number(r.headers.get('Content-Length'))>expected)return out({error:'Invalid fragment'},400);
  const reader=r.body?.getReader();if(!reader)return out({error:'Missing data'},400);
  const data=new Uint8Array(expected);let offset=0;
  try{while(true){const {done,value}=await reader.read();if(done)break;if(offset+value.length>expected){await reader.cancel();return out({error:'Oversized fragment'},413)}data.set(value,offset);offset+=value.length;}}finally{reader.releaseLock()}
  if(offset!==expected)return out({error:'Invalid fragment size'},400);
  if(await q(e,'SELECT n FROM wx_release_chunks WHERE version=? AND n=?',v,n).first())return out({ok:true});
  await q(e,'INSERT INTO wx_release_fragments(version,n,part,bytes,data) VALUES(?,?,?,?,?) ON CONFLICT(version,n,part) DO UPDATE SET bytes=excluded.bytes,data=excluded.data',v,n,part,expected,encode(data)).run();
  return out({ok:true});
 }
 if(m[6]!==undefined&&r.method==='POST'){
  if(row.ready)return out({error:'Verified release is immutable'},409);
  const n=Number(m[6]),length=Math.min(BLOCK,row.size-n*BLOCK);
  if(n<0||n>=total)return out({error:'Invalid chunk'},400);
  if(await q(e,'SELECT n FROM wx_release_chunks WHERE version=? AND n=?',v,n).first())return out({ok:true});
  const pieces=(await q(e,'SELECT part,bytes,data FROM wx_release_fragments WHERE version=? AND n=? ORDER BY part',v,n).all()).results;
  if(pieces.length!==Math.ceil(length/FRAGMENT))return out({error:'Fragments incomplete'},409);
  const data=new Uint8Array(length);let offset=0;
  for(let i=0;i<pieces.length;i++){const p=pieces[i],b=decode(p.data),expected=Math.min(FRAGMENT,length-offset);if(p.part!==i||p.bytes!==expected||b.length!==expected)return out({error:'Invalid fragment'},400);data.set(b,offset);offset+=b.length;}
  if(offset!==length||await digest(data)!==JSON.parse(row.hashes)[n]||n===0&&!validPackageHeader(row.name,data))return out({error:'Chunk digest or package signature failed verification'},400);
  await e.DESKTOP_FILES.batch([q(e,'INSERT INTO wx_release_chunks(version,n,bytes,data) VALUES(?,?,?,?) ON CONFLICT(version,n) DO NOTHING',v,n,length,encode(data)),q(e,'DELETE FROM wx_release_fragments WHERE version=? AND n=?',v,n)]);
  return out({ok:true});
 }
 if(m[3]!==undefined&&r.method==='PUT'){
  if(row.ready)return out({error:'Verified release is immutable'},409);
  const n=Number(m[3]),length=Math.min(BLOCK,row.size-n*BLOCK);
  if(n<0||n>=total||r.headers.get('Content-Type')!=='application/octet-stream'||Number(r.headers.get('Content-Length'))>length)return out({error:'Invalid chunk'},400);
  const reader=r.body?.getReader();if(!reader)return out({error:'Missing data'},400);
  const data=new Uint8Array(length);let offset=0;
  try{while(true){const {done,value}=await reader.read();if(done)break;if(offset+value.length>length){await reader.cancel();return out({error:'Oversized chunk'},413)}data.set(value,offset);offset+=value.length;}}finally{reader.releaseLock()}
  if(offset!==length||await digest(data)!==JSON.parse(row.hashes)[n]||n===0&&!validPackageHeader(row.name,data))return out({error:'Chunk digest or package signature failed verification'},400);
  await q(e,'INSERT INTO wx_release_chunks(version,n,bytes,data) VALUES(?,?,?,?) ON CONFLICT(version,n) DO NOTHING',v,n,length,encode(data)).run();return out({ok:true});
 }
 if(action==='complete'&&r.method==='POST'){
  const counts=await q(e,'SELECT COUNT(*) AS n,SUM(bytes) AS bytes FROM wx_release_chunks WHERE version=?',v).first();
  if(counts.n!==total||counts.bytes!==row.size)return out({error:'Upload incomplete'},409);
  await q(e,'UPDATE wx_releases SET ready=COALESCE(ready,?) WHERE version=?',Date.now(),v).run();return out({ok:true});
 }
 if(action==='publish'&&r.method==='POST'){
  if(!row.ready)return out({error:'Verify upload before publishing'},409);
  await e.DESKTOP_FILES.batch([q(e,'UPDATE wx_releases SET published=COALESCE(published,?) WHERE version=?',Date.now(),v),q(e,'INSERT INTO wx_release_current(id,version) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET version=excluded.version',v)]);
  await audit(e,actor,'release.publish',v);return out({ok:true});
 }
 return out({error:'Method not allowed'},405);
}
async function audit(e,actor,action,target){try{await e.DB.prepare('INSERT INTO wx_desktop_audit(actor,action,target,created) VALUES(?,?,?,?)').bind(actor,action,target,Date.now()).run()}catch{}}
