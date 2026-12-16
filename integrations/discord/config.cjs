'use strict';
const {createHash}=require('node:crypto');
function config(env=process.env) {
 const urls=[env.WYRIX_SITE,env.WYRIX_LICENSE_URL].filter(Boolean).map(raw=>{
  const u=new URL(raw);
  if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash||u.pathname!=='/')throw Error('Invalid WYRIX origin');
  if(u.origin!=='https://wyrixx.hinataxg0.workers.dev')throw Error('Unverified WYRIX origin');
  return u.origin;
 });
 if(new Set(urls).size>1)throw Error('Conflicting WYRIX origins');
 const secrets=[env.SYNC_SECRET,env.WYRIX_BOT_SERVICE_SECRET].filter(Boolean);
 if(new Set(secrets).size>1||secrets.some(s=>!/^[a-f0-9]{64}$/.test(s)))throw Error('Invalid or conflicting WYRIX service secret');
 const secret=secrets[0]||(env.DISCORD_TOKEN?createHash('sha256').update('wyrix-sync-v1:'+env.DISCORD_TOKEN).digest('hex'):'');
 if(!secret)throw Error('Missing WYRIX service secret');
 return {origin:urls[0]||'https://wyrixx.hinataxg0.workers.dev',secret};
}
const hasRole=(i,id)=>Boolean(id&&i.member?.roles?.cache?.has(id));
const isOwner=(i,e=process.env)=>i.guildId===e.GUILD_ID&&i.user.id===e.OWNER_ID&&hasRole(i,e.OWNER_ROLE_ID);
const isStaff=(i,e=process.env)=>i.guildId===e.GUILD_ID&&(isOwner(i,e)||hasRole(i,e.STAR_MOD_ROLE_ID)||hasRole(i,e.STAFF_ROLE_ID));
module.exports={config,isOwner,isStaff,hasRole};
