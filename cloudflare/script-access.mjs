const json=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const q=(e,sql,...args)=>e.DB.prepare(sql).bind(...args);
const slugPattern=/^[a-z0-9][a-z0-9-]{2,63}$/;
const uidPattern=/^\d{17,20}$/;
const idPattern=/^[a-f0-9]{32}$/;
const keyPattern=/^WX-S-[A-F0-9]{8}(?:-[A-F0-9]{8}){3}$/;
const hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');
const hash=async value=>hex(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)));
const id=()=>crypto.randomUUID().replaceAll('-','');
const key=()=> 'WX-S-'+hex(crypto.getRandomValues(new Uint8Array(16))).toUpperCase().match(/.{8}/g).join('-');
const schema=[
  "CREATE TABLE IF NOT EXISTS wx_script_access (slug TEXT PRIMARY KEY REFERENCES wx_scripts(slug), mode TEXT NOT NULL CHECK(mode IN ('public','restricted')))",
  "CREATE TABLE IF NOT EXISTS wx_script_keys (id TEXT PRIMARY KEY, slug TEXT NOT NULL REFERENCES wx_scripts(slug), key_hash TEXT NOT NULL UNIQUE, label TEXT NOT NULL, days INTEGER NOT NULL, created INTEGER NOT NULL, claimed_by TEXT, expires INTEGER, revoked INTEGER)",
  "CREATE INDEX IF NOT EXISTS wx_script_keys_user ON wx_script_keys(claimed_by,slug)",
  "CREATE INDEX IF NOT EXISTS wx_script_keys_project ON wx_script_keys(slug,created DESC)",
  "CREATE TABLE IF NOT EXISTS wx_script_blocks (slug TEXT NOT NULL REFERENCES wx_scripts(slug), user_id TEXT NOT NULL, created INTEGER NOT NULL, PRIMARY KEY(slug,user_id))",
];
// Safe on existing installations; migration 0004 also supports conventional deployment.
const initialized=new WeakMap();
export async function ensureScriptAccess(e){
  if(!initialized.has(e.DB)){
    const pending=(async()=>{for(const sql of schema)await q(e,sql).run();})().catch(err=>{initialized.delete(e.DB);throw err;});
    initialized.set(e.DB,pending);
  }
  await initialized.get(e.DB);
}
const audit=(e,user,action,target)=>q(e,'INSERT INTO wx_desktop_audit(actor,action,target,created) VALUES(?,?,?,?)',user,action,target,Date.now());
async function readBody(r){
  if(!r.headers.get('Content-Type')?.toLowerCase().startsWith('application/json'))throw Error();
  const reader=r.body?.getReader();if(!reader)throw Error();let size=0;const parts=[];
  try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>4096){await reader.cancel();throw Error();}parts.push(value);}}finally{reader.releaseLock();}
  const bytes=new Uint8Array(size);let offset=0;for(const value of parts){bytes.set(value,offset);offset+=value.length;}
  const result=JSON.parse(new TextDecoder().decode(bytes));if(!result||typeof result!=='object'||Array.isArray(result))throw Error();return result;
}
async function rateLimit(e,user,action,max){
  const row=await q(e,'INSERT INTO wx_desktop_limits(id,minute,hits) VALUES(?,?,1) ON CONFLICT(id) DO UPDATE SET minute=excluded.minute,hits=CASE WHEN wx_desktop_limits.minute=excluded.minute THEN wx_desktop_limits.hits+1 ELSE 1 END RETURNING hits','scripts:'+action+':'+user,Math.floor(Date.now()/60000)).first();
  return row.hits>max;
}
const getSlug=x=>typeof x==='string'&&slugPattern.test(x)?x:null;
const getUid=x=>typeof x==='string'&&uidPattern.test(x)?x:null;
const activeSQL='k.revoked IS NULL AND (k.expires IS NULL OR k.expires>?)';
export async function scriptAccessApi(r,e,user,role,base){
  const path=new URL(r.url).pathname;
  const admin=path.startsWith('/api/script-access');
  if(admin&&(role!=='Owner'||user!==e.OWNER_ID))return json({error:'Owner only'},403);
  if(!user)return json({error:'Sign in'},401);
  await ensureScriptAccess(e);
  if(r.method==='GET'){
    if(path==='/api/script-access'){
      const url=new URL(r.url),selected=url.searchParams.get('slug'),page=Number(url.searchParams.get('page')||0);
      if((selected&&!getSlug(selected))||!Number.isInteger(page)||page<0||page>10000)return json({error:'Invalid project or page'},400);
      const projects=await q(e,"SELECT p.slug,p.name,p.published_version,COALESCE(a.mode,'public') AS mode FROM wx_scripts p LEFT JOIN wx_script_access a ON a.slug=p.slug ORDER BY p.created DESC LIMIT 200").all();
      if(selected){
        const search=(url.searchParams.get('search')||'').trim().slice(0,80).toLowerCase(),now=Date.now();
        // One project at a time; counts cover all records, not just the current page.
        const [keys,blocks,counts,total,events]=await Promise.all([
          q(e,"SELECT id,slug,label,days,created,claimed_by,expires,revoked FROM wx_script_keys WHERE slug=? AND instr(lower(label||' '||COALESCE(claimed_by,'')||' '||CASE WHEN revoked IS NOT NULL THEN 'revoked' WHEN expires IS NOT NULL AND expires<=? THEN 'expired' WHEN claimed_by IS NOT NULL THEN 'active' ELSE 'unclaimed' END),?)>0 ORDER BY created DESC,id LIMIT 50 OFFSET ?",selected,now,search,page*50).all(),
          q(e,'SELECT slug,user_id,created FROM wx_script_blocks WHERE slug=? ORDER BY created DESC LIMIT 1000',selected).all(),
          q(e,'SELECT COUNT(CASE WHEN claimed_by IS NOT NULL AND revoked IS NULL AND (expires IS NULL OR expires>?) THEN 1 END) AS active,COUNT(CASE WHEN claimed_by IS NULL AND revoked IS NULL THEN 1 END) AS unclaimed,(SELECT COUNT(*) FROM wx_script_blocks WHERE slug=?) AS blocked FROM wx_script_keys WHERE slug=?',now,selected,selected).first(),
          q(e,"SELECT COUNT(*) AS n FROM wx_script_keys WHERE slug=? AND instr(lower(label||' '||COALESCE(claimed_by,'')||' '||CASE WHEN revoked IS NOT NULL THEN 'revoked' WHEN expires IS NOT NULL AND expires<=? THEN 'expired' WHEN claimed_by IS NOT NULL THEN 'active' ELSE 'unclaimed' END),?)>0",selected,now,search).first(),
          q(e,"SELECT actor,action,target,created FROM wx_desktop_audit WHERE action LIKE 'script.%' AND (target=? OR substr(target,1,length(?)+1)=?||':') ORDER BY created DESC LIMIT 50",selected,selected,selected).all(),
        ]);
        return json({projects:projects.results,keys:keys.results,blocks:blocks.results,counts,total:total.n,page,events:events.results});
      }
      const [keys,blocks]=await Promise.all([
        q(e,'SELECT id,slug,label,days,created,claimed_by,expires,revoked FROM wx_script_keys ORDER BY created DESC LIMIT 1000').all(),
        q(e,'SELECT slug,user_id,created FROM wx_script_blocks ORDER BY created DESC LIMIT 1000').all(),
      ]);
      return json({projects:projects.results,keys:keys.results,blocks:blocks.results});
    }
    if(path==='/api/library'){
      const rows=await q(e,`SELECT p.slug,p.name,p.published_version,COALESCE(a.mode,'public') AS mode,
        CASE WHEN COALESCE(a.mode,'public')='public' THEN 1
        WHEN EXISTS(SELECT 1 FROM wx_script_keys k WHERE k.slug=p.slug AND k.claimed_by=? AND ${activeSQL})
        AND NOT EXISTS(SELECT 1 FROM wx_script_blocks b WHERE b.slug=p.slug AND b.user_id=?) THEN 1 ELSE 0 END AS access
        FROM wx_scripts p LEFT JOIN wx_script_access a ON a.slug=p.slug WHERE p.published_version IS NOT NULL ORDER BY p.created DESC LIMIT 200`,user,Date.now(),user).all();
      const keys=await q(e,'SELECT slug,label,expires,revoked FROM wx_script_keys WHERE claimed_by=? ORDER BY created DESC LIMIT 200',user).all();
      return json({projects:rows.results,licenses:keys.results});
    }
    const match=path.match(/^\/api\/library\/download\/([a-z0-9][a-z0-9-]{2,63})$/);
    if(match){
      if(await rateLimit(e,user,'download',60))return json({error:'Too many requests'},429);
      // Evaluate authorization and fetch the published version in the same statement.
      const row=await q(e,`SELECT v.source,v.packed FROM wx_scripts p JOIN wx_script_versions v ON v.slug=p.slug AND v.id=p.published_version LEFT JOIN wx_script_access a ON a.slug=p.slug
      WHERE p.slug=? AND (COALESCE(a.mode,'public')='public' OR (EXISTS(SELECT 1 FROM wx_script_keys k WHERE k.slug=p.slug AND k.claimed_by=? AND ${activeSQL}) AND NOT EXISTS(SELECT 1 FROM wx_script_blocks b WHERE b.slug=p.slug AND b.user_id=?)))`,match[1],user,Date.now(),user).first();
      if(!row)return json({error:'Published script not available to this account'},404);
      await audit(e,user,'script.download',match[1]).run();
      return new Response(row.packed??row.source,{headers:{'Content-Type':'text/plain; charset=utf-8','Content-Disposition':'attachment; filename="'+match[1]+'.lua"','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; sandbox"}});
    }
    return json({error:'Not found'},404);
  }
  if(r.method!=='POST')return json({error:'Not found'},404);
  if(r.headers.get('Origin')!==base)return json({error:'Invalid origin'},403);
  let body;try{body=await readBody(r);}catch{return json({error:'Invalid request'},400);}
  if(path==='/api/library/redeem'){
    if(await rateLimit(e,user,'redeem',10))return json({error:'Too many attempts. Try again in one minute.'},429);
    const code=typeof body.key==='string'?body.key.trim().toUpperCase():'';
    if(!keyPattern.test(code))return json({error:'Invalid or unavailable key'},400);
    const now=Date.now();
    const row=await q(e,`UPDATE wx_script_keys SET claimed_by=?,expires=CASE WHEN days=0 THEN NULL ELSE ?+days*86400000 END
      WHERE key_hash=? AND claimed_by IS NULL AND revoked IS NULL AND NOT EXISTS(SELECT 1 FROM wx_script_blocks b WHERE b.slug=wx_script_keys.slug AND b.user_id=?) RETURNING slug,id`,user,now,await hash(code),user).first();
    if(!row)return json({error:'Invalid or unavailable key'},400);
    await audit(e,user,'script.key.redeem',row.slug+':'+row.id).run();
    return json({ok:true,slug:row.slug});
  }
  if(!admin)return json({error:'Not found'},404);
  const slug=getSlug(body.slug);
  if(!slug)return json({error:'Invalid project'},400);
  const project=await q(e,'SELECT slug FROM wx_scripts WHERE slug=?',slug).first();
  if(!project)return json({error:'Project not found'},404);
  if(path==='/api/script-access/mode'){
    if(!['public','restricted'].includes(body.mode))return json({error:'Invalid access mode'},400);
    await e.DB.batch([q(e,'INSERT INTO wx_script_access(slug,mode) VALUES(?,?) ON CONFLICT(slug) DO UPDATE SET mode=excluded.mode',slug,body.mode),audit(e,user,'script.access.'+body.mode,slug)]);
    return json({ok:true});
  }
  if(path==='/api/script-access/keys'){
    const label=typeof body.label==='string'?body.label.trim():'';
    const days=body.days,assigned=body.userId?getUid(body.userId):null;
    if(!label||label.length>80||!Number.isInteger(days)||days<0||days>3650||(body.userId&&!assigned))return json({error:'Invalid label, duration or Discord ID'},400);
    if(assigned&&await q(e,'SELECT 1 FROM wx_script_blocks WHERE slug=? AND user_id=?',slug,assigned).first())return json({error:'Account is blocked'},409);
    const code=key(),kid=id(),now=Date.now();
    await e.DB.batch([q(e,'INSERT INTO wx_script_keys(id,slug,key_hash,label,days,created,claimed_by,expires) VALUES(?,?,?,?,?,?,?,?)',kid,slug,await hash(code),label,days,now,assigned,assigned&&days?now+days*86400000:null),audit(e,user,assigned?'script.access.grant':'script.key.create',slug+':'+kid)]);
    return json({id:kid,key:assigned?null:code},201);
  }
  if(path==='/api/script-access/revoke'){
    if(typeof body.id!=='string'||!idPattern.test(body.id))return json({error:'Invalid key ID'},400);
    const row=await q(e,'UPDATE wx_script_keys SET revoked=? WHERE id=? AND slug=? AND revoked IS NULL RETURNING id',Date.now(),body.id,slug).first();
    if(!row)return json({error:'Active key not found'},404);
    await audit(e,user,'script.key.revoke',slug+':'+body.id).run();return json({ok:true});
  }
  if(path==='/api/script-access/block'){
    const target=getUid(body.userId);if(!target||typeof body.blocked!=='boolean')return json({error:'Invalid Discord ID or block status'},400);
    const statement=body.blocked?q(e,'INSERT INTO wx_script_blocks(slug,user_id,created) VALUES(?,?,?) ON CONFLICT(slug,user_id) DO NOTHING',slug,target,Date.now()):q(e,'DELETE FROM wx_script_blocks WHERE slug=? AND user_id=?',slug,target);
    await e.DB.batch([statement,audit(e,user,body.blocked?'script.user.block':'script.user.unblock',slug+':'+target)]);
    return json({ok:true});
  }
  return json({error:'Not found'},404);
}
