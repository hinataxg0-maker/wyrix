import {isAllowedOrigin} from './origins.mjs';
import {ownerDatabase} from './owner-db.mjs';
import {releaseAdmin} from './release-manager.mjs';
import {releaseConsole} from './release-console.mjs';
import {installerAdmin} from './private-installer.mjs';
import {guildContext,resolveAccess,serverApi,webOwnerEnv} from './server.mjs';
import {desktopControl} from './desktop-control.mjs';
import desktopDownload from './download-worker.mjs';
import { desktop, webLicenses, syncCredential } from './desktop.mjs';
import {scriptsApi,rawScript} from './scripts.mjs';
import {scriptAccessApi} from './script-access.mjs';
const json=(x,status=200)=>Response.json(x,{status,headers:{'Cache-Control':'no-store'}});
const cookie=(n,v,t)=>`${n}=${v}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${t}`;
const hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');
const random=()=>hex(crypto.getRandomValues(new Uint8Array(32)));
const hash=async s=>hex(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)));
const discord=(p,o)=>fetch('https://discord.com/api/v10'+p,o);
async function handleApi(r,e){try{
const u=new URL(r.url),p=u.pathname.slice(5),base=u.origin,cb=base+'/api/callback';
if(!isAllowedOrigin(u.origin,e) || u.protocol!=='https:')return json({error:'Use the WYRIX custom domain or the existing workers.dev hostname'},403);
const c=Object.fromEntries((r.headers.get('Cookie')||'').split(';').map(x=>x.trim().split('=')));
const redirect=(to,cookies=[])=>{const h=new Headers({Location:to,'Cache-Control':'no-store'});for(const v of cookies)h.append('Set-Cookie',v);return new Response(null,{status:302,headers:h})};
if(p==='login'&&r.method==='GET'){if(!e.CLIENT_ID||!e.CLIENT_SECRET||!e.DB)return json({error:'Discord login is not configured'},503);const s=random();await e.DB.prepare('INSERT INTO states VALUES (?,?)').bind(await hash(s),Date.now()+600000).run();return redirect('https://discord.com/oauth2/authorize?'+new URLSearchParams({client_id:e.CLIENT_ID,response_type:'code',scope:'identify',redirect_uri:cb,state:s}),[cookie('wx_state',s,600)])}
if(p==='callback'&&r.method==='GET'){if(!e.CLIENT_ID||!e.CLIENT_SECRET||!e.DB)return json({error:'Discord login is not configured'},503);const s=u.searchParams.get('state');if(!s||s!==c.wx_state||!u.searchParams.get('code'))return json({error:'Invalid state'},400);const a=await e.DB.prepare('DELETE FROM states WHERE id=? AND expires>? RETURNING id').bind(await hash(s),Date.now()).first();if(!a)return json({error:'Expired state'},400);const t=await discord('/oauth2/token',{method:'POST',body:new URLSearchParams({client_id:e.CLIENT_ID,client_secret:e.CLIENT_SECRET,grant_type:'authorization_code',code:u.searchParams.get('code')||'',redirect_uri:cb})});if(!t.ok)return oauthExchangeError(t);const me=await discord('/users/@me',{headers:{Authorization:'Bearer '+(await t.json()).access_token}});if(!me.ok)return json({error:'Identity failed'},400);const v=await me.json(),sid=random();await e.DB.prepare('INSERT INTO sessions VALUES (?,?,?,?)').bind(await hash(sid),v.id,v.global_name||v.username,Date.now()+3600000).run();return redirect('/owner/releases',[cookie('wx_session',sid,3600),cookie('wx_state','',0)])}
if(p==='sync'&&r.method==='POST'){const credential=await syncCredential(e);if(!credential||r.headers.get('Authorization')!=='Bearer '+credential)return json({error:'Unauthorized'},401);const raw=await r.text();if(raw.length>500000)return json({error:'Too large'},413);const data=JSON.parse(raw);await e.DB.prepare('INSERT INTO snapshot VALUES (1,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data,updated=excluded.updated').bind(JSON.stringify(data),Date.now()).run();return json({ok:true})}
if(!c.wx_session)return json({error:'Sign in'},401);const sid=await hash(c.wx_session);const s=await e.DB.prepare('SELECT * FROM sessions WHERE id=? AND expires>?').bind(sid,Date.now()).first();if(!s)return json({error:'Sign in'},401);
if(p==='desktop/files'||p.startsWith('desktop/files/'))return await installerAdmin(r,e,s.uid);
if(p==='logout'&&r.method==='POST'){if(r.headers.get('Origin')!==base)return json({},403);await e.DB.prepare('DELETE FROM sessions WHERE id=?').bind(sid).run();return new Response(null,{status:204,headers:{'Set-Cookie':cookie('wx_session','',0)}})}
// Library access uses a verified Discord web session, not bot roles.
if(p==='library'||p.startsWith('library/'))return await scriptAccessApi(r,e,s.uid,'Member',base);
const ctx=await guildContext(e,s.uid,discord);
const role=resolveAccess(e,s,ctx.member,ctx.guild);
const managementEnv=role==='Owner'?webOwnerEnv(e,s,ctx):e;
if(p==='owner/database'||p.startsWith('owner/database/'))return role==='Owner'&&s.uid===e.OWNER_ID?await ownerDatabase(r,e,s.uid):json({error:'forbidden'},403);
if(p==='desktop/releases'||p.startsWith('desktop/releases/'))return role==='Owner'&&s.uid===e.OWNER_ID?await releaseAdmin(r,e,s.uid):json({error:'forbidden'},403);
if(p==='desktop/control')return role==='Owner'?await desktopControl(r,managementEnv,s.uid):json({error:'forbidden'},403);
if(p==='me'&&r.method==='GET')return json({name:s.name,role,productOwner:role==='Owner'&&s.uid===e.OWNER_ID,roleStatus:ctx.roleStatus,serverOwner:ctx.guild?.owner_id===s.uid,serverStatus:ctx.guild?'verified':'unavailable',consoleUrl:base+'/'});
if(p==='server'||p.startsWith('server/'))return await serverApi(r,e,s,role,ctx,discord,base);
if(role==='Member')return json({error:'Staff access required'},403);
if(p==='script-access'||p.startsWith('script-access/'))return await scriptAccessApi(r,managementEnv,s.uid,role,base);
if(p==='scripts'||p.startsWith('scripts/'))return await scriptsApi(r,managementEnv,s.uid,role,base);
if((p==='licenses'||/^licenses\/[a-f0-9]{32}$/.test(p))&&role==='Owner')return webLicenses(r,managementEnv,s.uid);
if(p==='data'&&r.method==='GET'){const a=await e.DB.prepare('SELECT * FROM snapshot WHERE id=1').first();const d=a?JSON.parse(a.data):{};const keys=role==='Owner'?['overview','tickets','licenses','scripts','giveaways','audit']:['Star Mod','Server Owner'].includes(role)?['overview','tickets','giveaways','audit']:['tickets'];if(role==='Owner'){const logs=await e.DB.prepare('SELECT actor,action,target AS detail,created FROM wx_desktop_audit ORDER BY created DESC LIMIT 100').all();d.audit=[...(d.audit||[]),...logs.results.map(({created,...row})=>({...row,time:new Date(created).toISOString()}))].sort((x,y)=>Date.parse(y.time)-Date.parse(x.time)).slice(0,100)};return json({updated:a?.updated??null,data:Object.fromEntries(keys.map(k=>[k,d[k]||[]]))})}
return json({},404);
}catch{return json({error:'Service unavailable'},503)}}

async function oauthExchangeError(response) {
  const payload = await response.json().catch(() => null);
  if (payload?.error === 'invalid_client' || response.status === 401) {
    return json({error: 'Discord rejected the OAuth client credentials', code: 'invalid_client'}, 503);
  }
  if (payload?.error === 'invalid_grant') {
    return json({error: 'Discord rejected the authorization code. Start a new sign-in from WYRIX.', code: 'invalid_grant'}, 400);
  }
  return json({error: 'Discord could not complete the token exchange', code: 'oauth_exchange_failed'}, 502);
}

const legacyRoutes = new Map([
  ['/.netlify/functions/auth-start', '/api/login'],
  ['/.netlify/functions/discord-callback', '/api/callback'],
]);

export default {
  fetch(request, env) {
    const url = new URL(request.url);
    const legacyRoute = legacyRoutes.get(url.pathname);
    if (legacyRoute) {
      url.pathname = legacyRoute;
      return Response.redirect(url, 307);
    }
    const path = url.pathname;
    if(path === '/download' || path === '/download/chunk' || path === '/WYRIX-0.7.0.exe' || path === '/WYRIX-0.7.1.exe') return desktopDownload.fetch(request,env);
    if(path==='/loader'||path.startsWith('/raw/')||path.startsWith('/s/'))return rawScript(request,env);
    const desktopRoutes = new Set(['/oauth/start','/api/flow','/api/flow/poll','/api/license/check','/api/license/redeem','/api/bot','/api/desktop/sessions','/api/desktop/channel-check','/api/desktop/rpc-config','/api/desktop/rpc-exchange','/api/desktop/status','/api/desktop/update','/api/desktop/activity']);
    const desktopCallback = path === '/api/callback' && (url.searchParams.get('state') || '').startsWith('d_');
    const desktopSession = /^Bearer [a-f0-9]{64}$/.test(request.headers.get('Authorization') || '') && (path === '/api/me' || path === '/api/logout' || path.startsWith('/api/admin/'));
    if (desktopRoutes.has(path) || desktopCallback || desktopSession) return desktop(request, env);
    if (url.pathname.startsWith('/api/')) return handleApi(request, env);
    if(path==='/owner/releases') return releaseConsole(request,env);
    return new Response('Website suspended.',{status:404,headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'}});
  },
};





