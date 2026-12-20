import {isAllowedOrigin} from './origins.mjs';
import {ensureScriptAccess} from './script-access.mjs';
const json=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const query=(env,sql,...args)=>env.DB.prepare(sql).bind(...args);
const slugPattern=/^[a-z0-9][a-z0-9-]{2,63}$/;
const idPattern=/^[a-f0-9]{32}$/;
const encoder=new TextEncoder();
const MAX_SOURCE=128*1024;
const MAX_BODY=800*1024;
const randomId=()=>crypto.randomUUID().replaceAll('-','');

// Reversible byte-escape packaging; no encryption or anti-analysis claims.
// Preserves UTF-8 bytes exactly and uses a server-side Lua/Luau compatible loader.
export function packLua(source) {
  const bytes=encoder.encode(source);
  const parts=[];
  for(let i=0;i<bytes.length;i+=512) {
    const chunk=Array.from(bytes.subarray(i,i+512),b=>'\\'+String(b).padStart(3,'0')).join('');
    parts.push('"'+chunk+'"');
  }
  return '-- WYRIX | Escaped source package (reversible)\nlocal source = table.concat({\n'+parts.join(',\n')+'\n})\nlocal fn, err = loadstring(source)\nassert(fn, err)\nreturn fn()\n';
}

async function readJson(request) {
  if(!request.headers.get('Content-Type')?.toLowerCase().startsWith('application/json'))throw new Error('JSON required');
  if(Number(request.headers.get('Content-Length'))>MAX_BODY)throw new Error('Request too large');
  const reader=request.body?.getReader();
  if(!reader)throw new Error('Missing body');
  const chunks=[];let size=0;
  try {
    while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>MAX_BODY){await reader.cancel();throw new Error('Request too large');}chunks.push(value);}
  }finally{reader.releaseLock();}
  const bytes=new Uint8Array(size);let offset=0;
  for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
  return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
}

export async function scriptsApi(request,env,actor,role,base) {
  if(role!=='Owner'||actor!==env.OWNER_ID)return json({error:'Owner only'},403);
  await ensureScriptAccess(env);
  const url=new URL(request.url),path=url.pathname;
  if(request.method==='GET'&&path==='/api/scripts') {
    const projects=await query(env,"SELECT p.slug,p.name,p.created,p.published_version,COALESCE(a.mode,'public') AS mode FROM wx_scripts p LEFT JOIN wx_script_access a ON a.slug=p.slug ORDER BY p.created DESC LIMIT 200").all();
    const versions=await query(env,'SELECT id,slug,version,created,packed IS NOT NULL AS obfuscated FROM wx_script_versions ORDER BY created DESC LIMIT 2000').all();
    return json({projects:projects.results,versions:versions.results});
  }
  const sourceMatch=path.match(/^\/api\/scripts\/source\/([a-f0-9]{32})$/);
  if(request.method==='GET'&&sourceMatch) {
    const row=await query(env,'SELECT id,slug,version,source,packed IS NOT NULL AS obfuscated FROM wx_script_versions WHERE id=?',sourceMatch[1]).first();
    return row?json(row):json({error:'Version not found'},404);
  }
  if(request.method!=='POST')return json({error:'Not found'},404);
  if(request.headers.get('Origin')!==base)return json({error:'Invalid origin'},403);
  let input;try{input=await readJson(request);}catch{return json({error:'Invalid JSON or oversized request'},400);}
  if(!input||typeof input!=='object'||Array.isArray(input))return json({error:'Invalid request'},400);
  const slug=typeof input.slug==='string'?input.slug.trim().toLowerCase():'';
  if(!slugPattern.test(slug))return json({error:'Slug must contain 3–64 lowercase letters, numbers or hyphens'},400);
  if(path==='/api/scripts') {
    const name=typeof input.name==='string'?input.name.trim():'';
    const source=typeof input.source==='string'?input.source:'';
    if(!name||name.length>80||!source.trim()||encoder.encode(source).length>MAX_SOURCE||source.includes('\0')||typeof input.obfuscate!=='boolean')return json({error:'Name and UTF-8 Lua/Luau source (128 KiB maximum) required'},400);
    if(input.mode!==undefined&&!['public','restricted'].includes(input.mode))return json({error:'Invalid access mode'},400);
    const id=randomId(),now=Date.now(),packed=input.obfuscate?packLua(source):null;
    await env.DB.batch([
      query(env,'INSERT INTO wx_scripts(slug,name,created) VALUES(?,?,?) ON CONFLICT(slug) DO NOTHING',slug,name,now),
      ...(input.mode?[query(env,'INSERT INTO wx_script_access(slug,mode) SELECT ?,? WHERE NOT EXISTS(SELECT 1 FROM wx_script_versions WHERE slug=?) ON CONFLICT(slug) DO NOTHING',slug,input.mode,slug)]:[]),
      query(env,'INSERT INTO wx_script_versions(id,slug,version,source,packed,created) SELECT ?,?,COALESCE(MAX(version),0)+1,?,?,? FROM wx_script_versions WHERE slug=?',id,slug,source,packed,now,slug),
      query(env,'INSERT INTO wx_desktop_audit(actor,action,target,created) VALUES(?,?,?,?)',actor,'script.draft',slug+':'+id,now),
    ]);
    return json({id,slug},201);
  }
  if(path==='/api/scripts/publish') {
    const id=input.id;
    if(typeof id!=='string'||!idPattern.test(id))return json({error:'Invalid version'},400);
    const row=await query(env,'SELECT id FROM wx_script_versions WHERE id=? AND slug=?',id,slug).first();
    if(!row)return json({error:'Version not found'},404);
    await env.DB.batch([
      query(env,'UPDATE wx_scripts SET published_version=? WHERE slug=?',id,slug),
      query(env,'INSERT INTO wx_desktop_audit(actor,action,target,created) VALUES(?,?,?,?)',actor,'script.publish',slug+':'+id,Date.now()),
    ]);
    return json({ok:true});
  }
  if(path==='/api/scripts/rename') {
    const name=typeof input.name==='string'?input.name.trim():'';
    if(!name||name.length>80)return json({error:'Invalid project name'},400);
    const row=await query(env,'UPDATE wx_scripts SET name=? WHERE slug=? RETURNING slug',name,slug).first();
    if(!row)return json({error:'Project not found'},404);
    await query(env,'INSERT INTO wx_desktop_audit(actor,action,target,created) VALUES(?,?,?,?)',actor,'script.rename',slug,Date.now()).run();
    return json({ok:true});
  }
  if(path==='/api/scripts/delete-draft') {
    if(typeof input.id!=='string'||!idPattern.test(input.id))return json({error:'Invalid version'},400);
    const row=await query(env,'DELETE FROM wx_script_versions WHERE id=? AND slug=? AND NOT EXISTS(SELECT 1 FROM wx_scripts WHERE slug=? AND published_version=?) RETURNING id',input.id,slug,slug,input.id).first();
    if(!row)return json({error:'Draft not found or currently published'},409);
    await query(env,'INSERT INTO wx_desktop_audit(actor,action,target,created) VALUES(?,?,?,?)',actor,'script.draft.delete',slug+':'+input.id,Date.now()).run();
    return json({ok:true});
  }
  if(path==='/api/scripts/unpublish') {
    const row=await query(env,'SELECT slug FROM wx_scripts WHERE slug=?',slug).first();
    if(!row)return json({error:'Project not found'},404);
    await env.DB.batch([
      query(env,'UPDATE wx_scripts SET published_version=NULL WHERE slug=?',slug),
      query(env,'INSERT INTO wx_desktop_audit(actor,action,target,created) VALUES(?,?,?,?)',actor,'script.unpublish',slug,Date.now()),
    ]);
    return json({ok:true});
  }
  return json({error:'Not found'},404);
}

export async function rawScript(request,env) {
  const url=new URL(request.url);
  if(url.protocol!=='https:'||!isAllowedOrigin(url.origin,env)||!['GET','HEAD'].includes(request.method))return json({error:'Not found'},404);
  const match=url.pathname==='/loader'?['/loader','wyrixhub']:url.pathname.match(/^\/raw\/([a-z0-9][a-z0-9-]{2,63})\.lua$/)||url.pathname.match(/^\/s\/([a-z0-9][a-z0-9-]{2,63})$/);
  if(!match)return json({error:'Not found'},404);
  try {
    await ensureScriptAccess(env);
    const row=await query(env,"SELECT v.source,v.packed FROM wx_scripts p JOIN wx_script_versions v ON v.id=p.published_version AND v.slug=p.slug LEFT JOIN wx_script_access a ON a.slug=p.slug WHERE p.slug=? AND COALESCE(a.mode,'public')='public'",match[1]).first();
    if(!row)return json({error:'Not found'},404);
    return new Response(request.method==='HEAD'?null:row.packed??row.source,{headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; sandbox",'Cross-Origin-Resource-Policy':'same-origin'}});
  }catch{return json({error:'Service unavailable'},503);}
}
