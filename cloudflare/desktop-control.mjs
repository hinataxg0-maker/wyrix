const q=(env,sql,...args)=>env.DB.prepare(sql).bind(...args);
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const modes=new Set(['online','maintenance','stopped']);
const versionPattern=/^\d{1,3}\.\d{1,3}\.\d{1,3}$/;
export function versionAllows(actual,minimum){
  if(!minimum)return true;
  if(!versionPattern.test(actual||''))return false;
  const a=actual.split('.').map(Number),b=minimum.split('.').map(Number);
  for(let i=0;i<3;i++){if(a[i]>b[i])return true;if(a[i]<b[i])return false;}
  return true;
}
export async function readDesktopPolicy(e){
  await q(e,"CREATE TABLE IF NOT EXISTS wx_desktop_control (id INTEGER PRIMARY KEY CHECK(id=1), mode TEXT NOT NULL CHECK(mode IN ('online','maintenance','stopped')), message TEXT NOT NULL DEFAULT '', min_version TEXT NOT NULL DEFAULT '', updated INTEGER NOT NULL DEFAULT 0)").run();
  const row=await q(e,'SELECT mode,message,min_version,updated FROM wx_desktop_control WHERE id=1').first();
  if(!row)return {mode:'online',message:'',minVersion:'',updated:0};
  if(!modes.has(row.mode))throw Error('invalid-policy');
  return {mode:row.mode,message:row.message,minVersion:row.min_version,updated:row.updated};
}
export function desktopAvailability(policy,version){
  const enabled=policy.mode==='online'&&versionAllows(version,policy.minVersion);
  return {...policy,enabled,reason:policy.mode==='maintenance'?'maintenance':policy.mode==='stopped'?'stopped':enabled?'':'update-required'};
}
export async function desktopStatus(r,e){
  const policy=await readDesktopPolicy(e);
  return desktopAvailability(policy,r.headers.get('X-Wyrix-Version')||'');
}
export async function desktopControl(r,e,actor){
  if(!e.OWNER_ID||actor!==e.OWNER_ID)return json({error:'forbidden'},403);
  if(r.method==='GET')return json({policy:await readDesktopPolicy(e)});
  if(r.method!=='PUT')return json({error:'method'},405);
  if(r.headers.get('Origin')!==new URL(r.url).origin)return json({error:'origin'},403);
  if(!r.headers.get('Content-Type')?.toLowerCase().startsWith('application/json'))return json({error:'invalid-input'},400);
  const raw=await r.text();if(raw.length>4096)return json({error:'invalid-input'},400);
  let data;try{data=JSON.parse(raw);}catch{return json({error:'invalid-input'},400);}
  if(!data||!modes.has(data.mode)||typeof data.message!=='string'||data.message.length>240||typeof data.minVersion!=='string'||(data.minVersion&&!versionPattern.test(data.minVersion)))return json({error:'invalid-input'},400);
  await readDesktopPolicy(e);
  const now=Date.now();
  await e.DB.batch([
    q(e,'INSERT INTO wx_desktop_control(id,mode,message,min_version,updated) VALUES(1,?,?,?,?) ON CONFLICT(id) DO UPDATE SET mode=excluded.mode,message=excluded.message,min_version=excluded.min_version,updated=excluded.updated',data.mode,data.message.trim(),data.minVersion,now),
    q(e,'INSERT INTO wx_desktop_audit(actor,action,target,created) VALUES(?,?,?,?)',actor,'desktop.control',data.mode,now)
  ]);
  return json({policy:await readDesktopPolicy(e)});
}
