import { test } from 'node:test';
import assert from 'node:assert/strict';
import {canRead,privateLink,sessionFeed,channelCheck} from './session-feed.mjs';
const guild={id:'111111111111111111',owner_id:'222222222222222222'},user='333333333333333333',role='444444444444444444',id='555555555555555555';
const roles=[{id:guild.id,permissions:'66560'},{id:role,permissions:'0'}],member={roles:[role]};
const channel={id,guild_id:guild.id,type:0,permission_overwrites:[]};
const link='https://www.roblox.com/share?code='+'a'.repeat(32)+'&type=Server';
test('permission overwrites and link extraction',()=>{
 assert.equal(canRead(guild,roles,member,channel,user),true);
 assert.equal(canRead(guild,roles,member,{...channel,permission_overwrites:[{id:role,type:0,allow:'0',deny:'1024'}]},user),false);
 assert.equal(canRead(guild,roles,member,{...channel,permission_overwrites:[{id:user,type:1,allow:'0',deny:'65536'}]},user),false);
 assert.equal(privateLink({content:link}),link);
 assert.equal(privateLink({content:'https://evilroblox.com/share?code='+'a'.repeat(32)}),null);
 assert.equal(privateLink({content:'https://www.roblox.com/games/123456'}),null);
 assert.equal(privateLink({embeds:[{description:link}]}),link);
});
test('multi-guild lookup verifies user and bot permissions before reading',async()=>{
 const gid2='999999999999999999',id2='888888888888888888',bot='777777777777777777';
 const guild2={id:gid2,owner_id:'222222222222222222',name:'Second server'};
 const c2={...channel,id:id2,guild_id:gid2,name:'sessions'};
 const now=Date.now(),after=String((BigInt(now-1000)-1420070400000n)<<22n),mid=String(BigInt(after)+100n);
 let denied='',reads=0;const fetcher=async url=>{
  const p=new URL(url).pathname.replace('/api/v10','');
  const gid=p.split('/')[2],g=gid===gid2?guild2:guild;
  if(p.endsWith('/roles'))return Response.json([{id:g.id,permissions:'66560'},{id:role,permissions:'0'}]);
  if(p.includes('/members/')){
   const who=p.split('/').at(-1);
   if((denied==='not-member'&&who===user)||(denied==='no-bot'&&who===bot))return new Response(null,{status:404});
   return Response.json(member);
  }
  if(p.startsWith('/guilds/'))return Response.json(g);
  if(p.endsWith('/messages')){reads++;return Response.json([{id:mid,content:link},{id:after,content:link}]);}
  if(denied==='unreachable')return new Response(null,{status:403});
  const c=gid===id2?c2:channel;
  return Response.json(denied==='forbidden'?{...c,permission_overwrites:[{id:user,type:1,allow:'0',deny:'1024'}]}:denied==='bot-forbidden'?{...c,permission_overwrites:[{id:bot,type:1,allow:'0',deny:'65536'}]}:c);
 };
 const env={DISCORD_TOKEN:'fake',CLIENT_ID:bot,GUILD_ID:guild.id};
 const valid=await channelCheck(env,user,{id:id2},fetcher);
 assert.equal(valid.channel.guildId,gid2);assert.equal(valid.channel.guildName,'Second server');
 let result=await sessionFeed(env,user,{channels:[{id,after},{id:id2,after}]},now,fetcher);
 assert.equal(result.status,200);assert.deepEqual(result.channels[0].events,[{id:mid,link}]);assert.equal(result.channels[1].guildId,gid2);assert.equal(reads,2);
 for(const [mode,expected] of [['not-member','not-member'],['no-bot','bot-unavailable'],['forbidden','forbidden'],['bot-forbidden','bot-unavailable'],['unreachable','bot-unavailable']]){
  denied=mode;const check=await channelCheck(env,user,{id:id2},fetcher);assert.equal(check.error,expected);assert.equal(check.status,403);assert.equal(check.channel,undefined);
  result=await sessionFeed(env,user,{channels:[{id:id2,after}]},now,fetcher);
  assert.equal(result.channels[0].status,expected);assert.deepEqual(result.channels[0].events,[]);assert.equal(reads,2);
 }
});
