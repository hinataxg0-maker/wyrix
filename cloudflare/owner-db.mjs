const q=(e,sql,...v)=>e.DB.prepare(sql).bind(...v);
const reply=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const uid=/^\d{16,22}$/,version=/^\d{1,3}\.\d{1,3}\.\d{1,3}$/;
const features=new Set(['license-check','discord-connection','app-open','app-close','join-server','auto-sessions-on','auto-sessions-off','open-roblox']);
export const retentionMs=30*86400000;
const schemaReady=new WeakMap();
export async function ensureOwnerDb(e){
 if(schemaReady.has(e.DB))return schemaReady.get(e.DB);
 const work=(async()=>{await e.DB.batch([
 q(e,"CREATE TABLE IF NOT EXISTS wx_desktop_activity (user_id TEXT PRIMARY KEY, name TEXT NOT NULL, avatar TEXT, first_seen INTEGER NOT NULL, last_seen INTEGER NOT NULL, last_open INTEGER NOT NULL, version TEXT NOT NULL, last_feature TEXT NOT NULL, session_ref TEXT NOT NULL, launches INTEGER NOT NULL DEFAULT 1)"),
 q(e,"CREATE TABLE IF NOT EXISTS wx_desktop_events (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, action TEXT NOT NULL, version TEXT NOT NULL, created INTEGER NOT NULL)"),
 q(e,"CREATE TABLE IF NOT EXISTS wx_desktop_blocks (user_id TEXT PRIMARY KEY, reason TEXT NOT NULL, actor TEXT NOT NULL, created INTEGER NOT NULL)")
 ]);await e.DB.batch([q(e,"CREATE INDEX IF NOT EXISTS wx_desktop_events_user_time ON wx_desktop_events(user_id,created DESC)"),q(e,"CREATE INDEX IF NOT EXISTS wx_desktop_events_time ON wx_desktop_events(created)")]);})();schemaReady.set(e.DB,work);try{await work}catch(error){schemaReady.delete(e.DB);throw error;}
}
export async function accountBlocked(e,user){
 await ensureOwnerDb(e);
 return !!await q(e,'SELECT user_id FROM wx_desktop_blocks WHERE user_id=?',user).first();
}
const eventId=()=>crypto.randomUUID();
export async function recordActivity(e,user,profile,actualVersion,feature='license-check',now=Date.now()){
 if(!uid.test(user)||!features.has(feature))return;
 await ensureOwnerDb(e);
 const ver=version.test(actualVersion||'')?actualVersion:'unknown';
 const name=String(profile?.displayName||profile?.username||'Discord account').slice(0,100),avatar=/^(?:a_)?[a-f0-9]{32}$/.test(profile?.avatar||'')?profile.avatar:null;
 const before=await q(e,'SELECT last_seen,last_feature FROM wx_desktop_activity WHERE user_id=?',user).first();
 const opening=!before||now-before.last_seen>180000||feature==='app-open'&&now-before.last_seen>60000;
 const notable=opening||feature!=='license-check'&&(!before||now-before.last_seen>=10000&&before.last_feature!==feature||now-before.last_seen>60000);
 if(before&&!notable&&now-before.last_seen<55000)return;
 const action=opening?'app-open':feature,ref=eventId();
 const statements=[q(e,`INSERT INTO wx_desktop_activity(user_id,name,avatar,first_seen,last_seen,last_open,version,last_feature,session_ref,launches)
 VALUES(?,?,?,?,?,?,?,?,?,1) ON CONFLICT(user_id) DO UPDATE SET
 name=excluded.name,avatar=excluded.avatar,last_seen=MAX(last_seen,excluded.last_seen),version=excluded.version,
 last_feature=CASE WHEN excluded.last_feature='license-check' THEN last_feature ELSE excluded.last_feature END,
 last_open=CASE WHEN ? THEN excluded.last_open ELSE last_open END,
 session_ref=CASE WHEN ? THEN excluded.session_ref ELSE session_ref END,
 launches=launches+CASE WHEN ? THEN 1 ELSE 0 END`,user,name,avatar,now,now,now,ver,action,ref,+opening,+opening,+opening)];
 if(notable)statements.push(q(e,'INSERT INTO wx_desktop_events(id,user_id,action,version,created) VALUES(?,?,?,?,?)',eventId(),user,action,ver,now));
 if(opening)statements.push(q(e,'DELETE FROM wx_desktop_events WHERE created<?',now-retentionMs));
 await e.DB.batch(statements);
}
export async function ownerDatabase(r,e,actor){
 if(!e.OWNER_ID||actor!==e.OWNER_ID)return reply({error:'Product owner only'},403);
 const u=new URL(r.url),path=u.pathname,now=Date.now();
 if(r.method!=='GET'&&r.headers.get('Origin')!==u.origin)return reply({error:'Invalid origin'},403);
 await ensureOwnerDb(e);
 // Existing deployments lazily install the device and key-hint schemas.
 await e.DB.batch([
 q(e,'CREATE TABLE IF NOT EXISTS wx_desktop_devices (user_id TEXT PRIMARY KEY, device_hash TEXT NOT NULL, bound_at INTEGER NOT NULL)'),
 q(e,'CREATE TABLE IF NOT EXISTS wx_desktop_download_grants (user_id TEXT PRIMARY KEY, license_id TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE, expires INTEGER NOT NULL)'),
 q(e,'CREATE TABLE IF NOT EXISTS wx_desktop_device_resets (user_id TEXT PRIMARY KEY, requested_at INTEGER NOT NULL)'),
 q(e,'CREATE TABLE IF NOT EXISTS wx_desktop_license_hints (license_id TEXT PRIMARY KEY REFERENCES wx_desktop_licenses(id), suffix TEXT NOT NULL)')
 ]);
 if(r.method==='GET'&&path==='/api/owner/database'){
 const page=Math.min(1000,Math.max(0,Number.parseInt(u.searchParams.get('page')||'0',10)||0)),search=String(u.searchParams.get('q')||'').slice(0,100).trim().toLowerCase(),filter=u.searchParams.get('filter')||'all';
 const accounts=`WITH users AS (SELECT claimed_by AS user_id FROM wx_desktop_licenses WHERE claimed_by IS NOT NULL UNION SELECT user_id FROM wx_desktop_activity UNION SELECT user_id FROM wx_desktop_blocks UNION SELECT user_id FROM wx_desktop_sessions),
 data AS (SELECT u.user_id,a.name,a.avatar,a.first_seen,a.last_seen,a.last_open,a.version,a.last_feature,a.session_ref,a.launches,b.created AS blocked_at,b.reason,d.bound_at,
 (SELECT COUNT(*) FROM wx_desktop_licenses l WHERE l.claimed_by=u.user_id AND l.revoked IS NULL AND (l.expires IS NULL OR l.expires>?)) AS active_keys,
 (SELECT COUNT(*) FROM wx_desktop_licenses l WHERE l.claimed_by=u.user_id) AS total_keys,
 (SELECT COUNT(*) FROM wx_desktop_sessions s WHERE s.user_id=u.user_id AND s.expires>?) AS active_sessions,
 (SELECT username FROM wx_desktop_sessions s WHERE s.user_id=u.user_id ORDER BY expires DESC LIMIT 1) AS saved_profile
 FROM users u LEFT JOIN wx_desktop_activity a ON a.user_id=u.user_id LEFT JOIN wx_desktop_blocks b ON b.user_id=u.user_id LEFT JOIN wx_desktop_devices d ON d.user_id=u.user_id)`;
 const filters={all:'1=1',online:'last_seen>? AND blocked_at IS NULL',blocked:'blocked_at IS NOT NULL',licensed:'active_keys>0'};
 if(!Object.hasOwn(filters,filter))return reply({error:'Invalid filter'},400);
 const args=[now,now,search,search,...(filter==='online'?[now-90000]:[])];
 const where=" WHERE (INSTR(LOWER(COALESCE(name,saved_profile,'')),?)>0 OR INSTR(user_id,?)>0) AND "+filters[filter];
 const rows=(await q(e,accounts+' SELECT * FROM data'+where+' ORDER BY blocked_at IS NOT NULL DESC,last_seen DESC,user_id LIMIT 50 OFFSET ?',...args,page*50).all()).results;
 const total=(await q(e,accounts+' SELECT COUNT(*) AS n FROM data'+where,...args).first()).n;
 const metrics=await q(e,accounts+" SELECT COUNT(*) AS accounts,COALESCE(SUM(last_seen> ? AND blocked_at IS NULL),0) AS online,COALESCE(SUM(active_keys>0),0) AS licensed,COALESCE(SUM(blocked_at IS NOT NULL),0) AS blocked FROM data",now,now,now-90000).first();
 return reply({rows:rows.map(clean),total,page,metrics,now});
 }
 const match=path.match(/^\/api\/owner\/database\/([0-9]{16,22})$/);
 if(!match)return reply({error:'Not found'},404);
 const target=match[1];
 if(r.method==='GET'){
 const activity=await q(e,'SELECT * FROM wx_desktop_activity WHERE user_id=?',target).first();
 const account=await q(e,'SELECT username FROM wx_desktop_sessions WHERE user_id=? ORDER BY expires DESC LIMIT 1',target).first();
 const keys=(await q(e,'SELECT l.id,l.label,l.days,l.created,l.expires,l.revoked,h.suffix FROM wx_desktop_licenses l LEFT JOIN wx_desktop_license_hints h ON h.license_id=l.id WHERE l.claimed_by=? ORDER BY l.created DESC LIMIT 100',target).all()).results;
 const events=(await q(e,'SELECT action,version,created FROM wx_desktop_events WHERE user_id=? AND created>? ORDER BY created DESC LIMIT 100',target,now-retentionMs).all()).results;
 const device=await q(e,'SELECT bound_at FROM wx_desktop_devices WHERE user_id=?',target).first();
 const reset=await q(e,'SELECT requested_at FROM wx_desktop_device_resets WHERE user_id=?',target).first();
 const block=await q(e,'SELECT reason,created FROM wx_desktop_blocks WHERE user_id=?',target).first();
 const sessions=await q(e,'SELECT COUNT(*) AS n,MAX(expires) AS expires FROM wx_desktop_sessions WHERE user_id=? AND expires>?',target,now).first();
 return reply({profile:clean({user_id:target,...activity,saved_profile:account?.username}),keys,events,device,reset,block,sessions});
 }
 if(r.method!=='POST'||target===actor)return reply({error:'Invalid action'},400);
 if(!r.headers.get('Content-Type')?.startsWith('application/json'))return reply({error:'JSON required'},400);
 let data;try{const raw=await r.text();if(raw.length>2048)throw Error();data=JSON.parse(raw)}catch{return reply({error:'Invalid request'},400)}
 if(!['block','unblock','signout','reset-device'].includes(data?.action))return reply({error:'Invalid action'},400);
 const reason=String(data.reason||'').trim().slice(0,240);
 if(data.action==='block'&&!reason)return reply({error:'Reason required'},400);
 const changes=[];
 if(data.action==='block')changes.push(q(e,'INSERT INTO wx_desktop_blocks(user_id,reason,actor,created) VALUES(?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET reason=excluded.reason,actor=excluded.actor,created=excluded.created',target,reason,actor,now));
 if(data.action==='unblock')changes.push(q(e,'DELETE FROM wx_desktop_blocks WHERE user_id=?',target));
 if(data.action==='reset-device'){changes.push(q(e,'DELETE FROM wx_desktop_devices WHERE user_id=?',target),q(e,'DELETE FROM wx_desktop_device_resets WHERE user_id=?',target))}
 if(data.action!=='unblock')changes.push(q(e,'DELETE FROM wx_desktop_sessions WHERE user_id=?',target),q(e,'DELETE FROM wx_desktop_flows WHERE user_id=?',target),q(e,'DELETE FROM wx_desktop_download_grants WHERE user_id=?',target));
 changes.push(q(e,'INSERT INTO wx_desktop_audit(actor,action,target,created) VALUES(?,?,?,?)',actor,'account.'+data.action,target,now));
 await e.DB.batch(changes);return reply({ok:true});
}
function clean(row){
 const {saved_profile,...r}=row;
 if(!r.name&&typeof saved_profile==='string'){
  if(saved_profile.startsWith('wxprofile:v1:'))try{const p=JSON.parse(saved_profile.slice(13));r.name=String(p.displayName||p.username||'Discord account').slice(0,100);if(/^(?:a_)?[a-f0-9]{32}$/.test(p.avatar||''))r.avatar=p.avatar;}catch{}
  else r.name=saved_profile.slice(0,100);
 }
 return r;
}
