import { test } from 'node:test';
import assert from 'node:assert/strict';
import {canRead,privateLink,sessionFeed} from './session-feed.mjs';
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
test('feed only returns recent links in permitted guild channels',async()=>{
 const now=Date.now(),after=String((BigInt(now-1000)-1420070400000n)<<22n),mid=String(BigInt(after)+100n);
 let denied=false,reads=0;const fetcher=async url=>{
  const p=new URL(url).pathname.replace('/api/v10','');
  if(p.endsWith('/roles'))return Response.json(roles);
  if(p.includes('/members/'))return Response.json(member);
  if(p.startsWith('/guilds/'))return Response.json(guild);
  if(p.endsWith('/messages')){reads++;return Response.json([{id:mid,content:link},{id:after,content:link}]);}
  return Response.json(denied?{...channel,guild_id:'999999999999999999'}:channel);
 };
 const env={DISCORD_TOKEN:'fake',GUILD_ID:guild.id};
 let result=await sessionFeed(env,user,{channels:[{id,after}]},now,fetcher);
 assert.equal(result.status,200);assert.deepEqual(result.channels[0].events,[{id:mid,link}]);
 denied=true;result=await sessionFeed(env,user,{channels:[{id,after}]},now,fetcher);
 assert.equal(result.channels[0].status,'forbidden');assert.equal(reads,1);
});
