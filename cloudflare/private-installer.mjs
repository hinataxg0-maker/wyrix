import {hashes} from './installer-chunks.mjs';
export const meta={name:'WYRIX-0.7.1.exe',version:'0.7.1',size:110221824,block:1048576,sha:'c5865cb3ab4096420c5a498b11c7019b430fb5214a615a9ff107104a3f410a76'};
const q=(e,sql,...args)=>e.DESKTOP_FILES.prepare(sql).bind(...args);
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const digest=async data=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),x=>x.toString(16).padStart(2,'0')).join('');
const encode=data=>{let s='';const a=new Uint8Array(data);if(typeof a.toBase64==='function')return a.toBase64();for(let i=0;i<a.length;i+=16384)s+=String.fromCharCode(...a.subarray(i,i+16384));return btoa(s);};
const decode=s=>{if(typeof Uint8Array.fromBase64==='function')return Uint8Array.fromBase64(s);const raw=atob(s),out=new Uint8Array(raw.length);for(let i=0;i<raw.length;i++)out[i]=raw.charCodeAt(i);return out;};
async function schema(e){await e.DESKTOP_FILES.batch([q(e,'CREATE TABLE IF NOT EXISTS installer_071_chunks (n INTEGER PRIMARY KEY, bytes INTEGER NOT NULL, data TEXT NOT NULL)'),q(e,'CREATE TABLE IF NOT EXISTS installer_071_ready (id INTEGER PRIMARY KEY CHECK(id=1),hash TEXT NOT NULL)')]);}
export async function installerReady(e){try{return !!await q(e,'SELECT id FROM installer_071_ready WHERE hash=?',meta.sha).first();}catch{return false;}}
const html=()=>new Response(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>WYRIX • Private installer</title><style>body{background:#101319;color:#e1e5ec;font:16px system-ui;margin:6vw}main{max-width:620px;margin:auto;border:1px solid #454b55;background:#191d24;padding:32px;border-radius:16px}button,input{display:block;margin:18px 0;padding:12px;color:inherit;background:#272d37;border:1px solid #5f6875;border-radius:8px}progress{width:100%}h1{font-size:26px}</style></head><body><main><h1>WYRIX • Private installer</h1><p>Owner-only upload · ${meta.name} · verified SHA-256</p><input type=file id=file accept=".exe"><button id=upload>Upload verified installer</button><progress id=progress max="${hashes.length}" value=0></progress><p id=status>Choose the signed-off installer to begin.</p></main><script>
const file=document.getElementById('file'),upload=document.getElementById('upload'),status=document.getElementById('status'),progress=document.getElementById('progress');
const base='/api/desktop/files',block=${meta.block},total=${hashes.length},size=${meta.size};
async function state(){const r=await fetch(base+'/status');if(!r.ok)throw Error('Session unavailable');return r.json();}
async function push(f,n){for(let retry=0;retry<3;retry++){try{const r=await fetch(base+'/'+n,{method:'PUT',headers:{'Content-Type':'application/octet-stream'},body:f.slice(n*block,Math.min(size,(n+1)*block))});if(!r.ok)throw Error('Chunk '+n+' rejected ('+r.status+')');return;}catch(e){if(retry===2)throw e;await new Promise(r=>setTimeout(r,600*(retry+1)));}}}
state().then(s=>{progress.value=s.chunks.length;status.textContent=s.ready?'Installer verified and stored privately.':s.chunks.length+' of '+total+' chunks stored.';}).catch(e=>status.textContent=e.message);
upload.onclick=async()=>{const f=file.files[0];if(!f||f.name!=='${meta.name}'||f.size!==size){status.textContent='Choose the exact ${meta.name} installer.';return;}upload.disabled=true;try{let s=await state();let done=new Set(s.chunks);progress.value=done.size;let pending=Array.from({length:total},(_,i)=>i).filter(n=>!done.has(n));let cursor=0;await Promise.all(Array.from({length:3},async()=>{while(cursor<pending.length){const n=pending[cursor++];await push(f,n);done.add(n);progress.value=done.size;status.textContent='Verified '+done.size+' of '+total+' chunks';}}));let r=await fetch(base+'/complete',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});if(!r.ok)throw Error('Final verification failed '+r.status);status.textContent='Installer verified and stored privately.';}catch(e){status.textContent=e.message+' — retry to resume.';}finally{upload.disabled=false;}};
</script></body></html>`,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",'Referrer-Policy':'no-referrer'}});
export async function installerAdmin(r,e,actor){
 if(!e.OWNER_ID||actor!==e.OWNER_ID)return json({error:'forbidden'},403);
 const url=new URL(r.url),suffix=url.pathname.slice('/api/desktop/files'.length);
 if(r.method==='GET'&&!suffix)return html();
 if(r.method!=='GET'&&r.headers.get('Origin')!==url.origin)return json({error:'origin'},403);
 await schema(e);
 if(suffix==='/status'&&r.method==='GET'){const rows=(await q(e,'SELECT n FROM installer_071_chunks ORDER BY n').all()).results;return json({chunks:rows.map(x=>x.n),ready:await installerReady(e)});}
 if(suffix==='/complete'&&r.method==='POST'){
  const row=await q(e,'SELECT COUNT(*) AS n,SUM(bytes) AS bytes FROM installer_071_chunks').first();
  if(row.n!==hashes.length||row.bytes!==meta.size)return json({error:'incomplete'},409);
  await q(e,'INSERT OR REPLACE INTO installer_071_ready(id,hash) VALUES(1,?)',meta.sha).run();return json({ok:true});
 }
 if(r.method==='PUT'&&/^\/\d{1,3}$/.test(suffix)){
  const n=Number(suffix.slice(1)),bytes=Math.min(meta.block,meta.size-n*meta.block);
  if(n<0||n>=hashes.length||r.headers.get('Content-Type')!=='application/octet-stream'||Number(r.headers.get('Content-Length'))>bytes)return json({error:'invalid-chunk'},400);
  const data=await r.arrayBuffer();
  if(data.byteLength!==bytes||await digest(data)!==hashes[n])return json({error:'digest'},400);
  await q(e,'INSERT INTO installer_071_chunks(n,bytes,data) VALUES(?,?,?) ON CONFLICT(n) DO NOTHING',n,bytes,encode(data)).run();
  return json({ok:true});
 }
 return json({error:'not-found'},404);
}
export function parseRange(value){
 if(!value)return [0,meta.size-1];
 const m=value.match(/^bytes=(\d*)-(\d*)$/);if(!m||(!m[1]&&!m[2]))return null;
 const a=m[1]?Number(m[1]):Math.max(0,meta.size-Number(m[2]));
 const b=m[1]?(m[2]?Math.min(meta.size-1,Number(m[2])):meta.size-1):meta.size-1;
 return Number.isSafeInteger(a)&&Number.isSafeInteger(b)&&a>=0&&a<meta.size&&b>=a?[a,b]:null;
}
export function installerStream(e,a,b){
 let n=Math.floor(a/meta.block),last=Math.floor(b/meta.block),rows=[];
 return new ReadableStream({async pull(controller){
  try{
   if(n>last){controller.close();return;}
   if(!rows.length)rows=(await q(e,'SELECT n,bytes,data FROM installer_071_chunks WHERE n BETWEEN ? AND ? ORDER BY n',n,Math.min(last,n+3)).all()).results;
   const row=rows.shift();if(!row||row.n!==n)throw Error('missing chunk');
   const bytes=decode(row.data);
   if(bytes.length!==row.bytes)throw Error('corrupt chunk');
   controller.enqueue(bytes.subarray(Math.max(0,a-n*meta.block),Math.min(bytes.length,b-n*meta.block+1)));n++;
  }catch(e){controller.error(e);}
 }});
}
