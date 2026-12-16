const ID=/^\d{16,22}$/;
const EPOCH=1420070400000n;
const VIEW=1n<<10n, HISTORY=1n<<16n, ADMIN=8n;
export function canRead(guild,roles,member,channel,user){
  if(!guild||!Array.isArray(roles)||!Array.isArray(member?.roles)||!Array.isArray(channel?.permission_overwrites))return false;
  if(guild.owner_id===user)return true;
  const ids=new Set([guild.id,...member.roles]);
  let p=0n;for(const r of roles)if(ids.has(r.id))p|=BigInt(r.permissions);
  if(p&ADMIN)return true;
  const apply=(a,d)=>{p=(p&~d)|a;};
  const list=channel.permission_overwrites;
  const single=o=>{if(o)apply(BigInt(o.allow),BigInt(o.deny));};
  single(list.find(o=>o.id===guild.id&&o.type===0));
  let a=0n,d=0n;for(const o of list)if(o.type===0&&o.id!==guild.id&&ids.has(o.id)){a|=BigInt(o.allow);d|=BigInt(o.deny);}
  apply(a,d);single(list.find(o=>o.type===1&&o.id===user));
  return (p&(VIEW|HISTORY))===(VIEW|HISTORY);
}
export function privateLink(message){
  const parts=[message.content];
  for(const e of message.embeds||[]) {parts.push(e.title,e.description,e.url);for(const f of e.fields||[])parts.push(f.name,f.value);}
  function visit(c){if(!c||typeof c!=='object')return;parts.push(c.url);for(const child of c.components||[])visit(child);}
  for(const c of message.components||[])visit(c);
  for(const p of parts)for(const m of String(p||'').matchAll(/https:\/\/(?:www\.)?roblox\.com\/(?:share\?[^\s<>"'\])]+|games\/\d+[^\s<>"'\])]*)/gi)){
    try{const u=new URL(m[0].replace(/[.,;]+$/,''));if(u.hostname!=='roblox.com'&&u.hostname!=='www.roblox.com')continue;
      if(u.pathname==='/share'&&u.searchParams.get('type')==='Server'&&/^[a-f0-9]{32}$/i.test(u.searchParams.get('code')||''))return u.href;
      if(/^\/games\/\d+(?:\/|$)/.test(u.pathname)&&/^[A-Za-z0-9_-]{8,128}$/.test(u.searchParams.get('privateServerLinkCode')||''))return u.href;
    }catch{}
  }
  return null;
}
export async function sessionFeed(e,user,input,now=Date.now(),fetcher=fetch){
  if(!e.DISCORD_TOKEN||!ID.test(e.GUILD_ID||''))return {error:'configuration',status:503};
  const channels=input?.channels;
  if(!Array.isArray(channels)||channels.length<1||channels.length>8||channels.some(c=>!ID.test(c?.id||'')||!ID.test(c?.after||''))||new Set(channels.map(c=>c.id)).size!==channels.length)return {error:'invalid-input',status:400};
  const floor=((BigInt(now-120000)-EPOCH)<<22n);
  const discord=async p=>{const r=await fetcher('https://discord.com/api/v10'+p,{headers:{Authorization:'Bot '+e.DISCORD_TOKEN},signal:AbortSignal.timeout(7000)});if(r.status===429)throw Error('rate-limit');if(r.status===401)throw Error('configuration');if(r.status===403||r.status===404)return null;if(!r.ok)throw Error('discord-unavailable');return r.json();};
  try{
    const guildPath='/guilds/'+e.GUILD_ID;
    const [guild,roles,member]=await Promise.all([discord(guildPath),discord(guildPath+'/roles'),discord(guildPath+'/members/'+user)]);
    if(!guild||!roles||!member||member.pending)return {error:'forbidden',status:403};
    const results=[];
    for(const c of channels){
      const channel=await discord('/channels/'+c.id);
      if(!channel||channel.guild_id!==guild.id||![0,5].includes(channel.type)||!canRead(guild,roles,member,channel,user)){results.push({id:c.id,status:'forbidden',events:[]});continue;}
      const after=BigInt(c.after)>floor?BigInt(c.after):floor;
      const messages=await discord('/channels/'+c.id+'/messages?after='+after+'&limit=50');
      if(!Array.isArray(messages)){results.push({id:c.id,status:'forbidden',events:[]});continue;}
      let cursor=after;
      const events=[];
      for(const m of messages){if(!ID.test(m.id)||BigInt(m.id)<=after)continue;if(BigInt(m.id)>cursor)cursor=BigInt(m.id);const link=privateLink(m);if(link)events.push({id:m.id,link});}
      events.sort((x,y)=>BigInt(x.id)<BigInt(y.id)?-1:1);
      results.push({id:c.id,status:'accessible',cursor:String(cursor),events});
    }
    return {channels:results,status:200};
  }catch(err){return {error:['rate-limit','configuration'].includes(err.message)?err.message:'discord-unavailable',status:err.message==='rate-limit'?429:503};}
}
