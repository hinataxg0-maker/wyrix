import test from 'node:test';
import assert from 'node:assert/strict';
import cfg from '../config.cjs';
import cloud from '../wyrix-cloud.cjs';
import syncModule from '../sync.cjs';
import {moderationAllowed,createTicketGate,finishGiveaways} from '../operations.js';
process.env.WYRIX_DB_PATH=':memory:';
const {db}=await import('../db.js');
const {startGameUpdates}=await import('../game-updates.js');
const env={GUILD_ID:'guild',OWNER_ID:'owner',OWNER_ROLE_ID:'owner-role',STAFF_ROLE_ID:'staff-role',STAR_MOD_ROLE_ID:'star-role',SYNC_SECRET:'a'.repeat(64),WYRIX_SITE:'https://wyrixx.hinataxg0.workers.dev'};
function interaction(id,roles,guildId='guild'){
 return {guildId,user:{id},member:{roles:{cache:new Set(roles),highest:{position:10}}},guild:{ownerId:'guild-owner'}};
}
test('configuration rejects non-HTTPS, conflicting hosts and malformed secrets',()=>{
 assert.equal(cfg.config(env).origin,'https://wyrixx.hinataxg0.workers.dev');
 assert.throws(()=>cfg.config({...env,WYRIX_LICENSE_URL:'https://wrong.test'}));
 assert.throws(()=>cfg.config({...env,WYRIX_SITE:'http://wyrixx.hinataxg0.workers.dev'}));
 assert.throws(()=>cfg.config({...env,WYRIX_SITE:'https://infinitysearch.org'}));
 assert.throws(()=>cfg.config({...env,SYNC_SECRET:'wrong',DISCORD_TOKEN:'test'}));
 assert.throws(()=>cfg.config({...env,WYRIX_BOT_SERVICE_SECRET:'b'.repeat(64)}));
});
test('owner requires account and role; staff roles and guild are checked',()=>{
 assert.equal(cfg.isOwner(interaction('owner',['owner-role']),env),true);
 assert.equal(cfg.isOwner(interaction('other',['owner-role']),env),false);
 assert.equal(cfg.isOwner(interaction('owner',[]),env),false);
 assert.equal(cfg.isStaff(interaction('staff',['staff-role']),env),true);
 assert.equal(cfg.isStaff(interaction('staff',['staff-role'],'other'),env),false);
 assert.equal(cfg.isStaff(interaction('member',[]),env),false);
});
test('moderation prevents self, owner and role hierarchy targets',()=>{
 const i=interaction('staff',['staff-role']);
 const member=(id,position)=>({id,roles:{highest:{position}}});
 assert.equal(moderationAllowed(i,member('staff',0),'owner'),false);
 assert.equal(moderationAllowed(i,member('owner',0),'owner'),false);
 assert.equal(moderationAllowed(i,member('guild-owner',0),'owner'),false);
 assert.equal(moderationAllowed(i,member('target',10),'owner'),false);
 assert.equal(moderationAllowed(i,member('target',1),'owner'),true);
});
test('ticket gate rejects concurrent operations and recovers after failure',async()=>{
 const gate=createTicketGate();
 let finish;
 const first=gate('ticket',()=>new Promise(r=>{finish=r;}));
 await assert.rejects(gate('ticket',async()=>{}),/progress/);
 finish();await first;
 await assert.rejects(gate('ticket',async()=>{throw Error('test');}),/test/);
 assert.equal(await gate('ticket',async()=>42),42);
});
test('giveaway draw survives a failed Discord edit; other giveaways finish',async()=>{
 db.prepare('INSERT INTO giveaways(id,channel,ends,prize) VALUES(?,?,?,?)').run('g1','c',0,'Prize');
 db.prepare('INSERT INTO giveaways(id,channel,ends,prize) VALUES(?,?,?,?)').run('g2','c',0,'Second prize');
 db.prepare('INSERT INTO entries VALUES(?,?)').run('g1','u1');
 db.prepare('INSERT INTO entries VALUES(?,?)').run('g1','u2');
 let fail=true,announcements=[];
 const client={channels:{fetch:async()=>({guildId:'guild',isTextBased:()=>true,messages:{fetch:async id=>({edit:async body=>{if(id==='g1'&&fail)throw Error('test');announcements.push({id,body});}})}})}};
 await finishGiveaways(client,db,'guild');
 const first=db.prepare('SELECT * FROM giveaways WHERE id=?').get('g1');
 assert.equal(first.done,0);assert.ok(first.winner);
 assert.equal(db.prepare('SELECT done FROM giveaways WHERE id=?').get('g2').done,1);
 fail=false;await finishGiveaways(client,db,'guild');
 assert.equal(db.prepare('SELECT winner FROM giveaways WHERE id=?').get('g1').winner,first.winner);
 assert.ok(announcements.find(x=>x.id==='g1').body.content.includes(first.winner));
 assert.equal(db.prepare('SELECT done FROM giveaways WHERE id=?').get('g1').done,1);
});
test('license commands are English and deny unauthorized owner mutations before network',async()=>{
 const original={...process.env};Object.assign(process.env,env);
 const oldFetch=globalThis.fetch;
 let called=0, reply;
 globalThis.fetch=async()=>{called++;return Response.json({id:'id',key:'key'});};
 try{
  assert.deepEqual(cloud.commands.find(x=>x.name==='wyrix-key').options.map(x=>x.name),['create','list','revoke']);
  assert.ok(cloud.commands.some(x=>x.name==='download'));
  const i={...interaction('member',[]),isChatInputCommand:()=>true,commandName:'wyrix-key',deferReply:async x=>assert.equal(x.flags,64),options:{getSubcommand:()=> 'create',getString:()=> 'test',getInteger:()=>1},editReply:async x=>{reply=x;}};
  await cloud.handleInteraction(i);assert.equal(called,0);assert.match(reply.content,/Owner only/);
  Object.assign(i,interaction('owner',['owner-role']));
  await cloud.handleInteraction(i);assert.equal(called,1);assert.match(reply.content,/Key created/);
 }finally{globalThis.fetch=oldFetch;for(const key of Object.keys(process.env))if(!(key in original))delete process.env[key];Object.assign(process.env,original);}
});
test('dashboard sync uses configured HTTPS origin, no token in body and correct secret',async()=>{
 let request;
 const client={isReady:()=>true,user:{tag:'WYRIX'},guilds:{cache:new Map([['guild',{memberCount:42}]])}};
 const sync=syncModule.startDashboardSync(client,db,env,async (url,opts)=>{request={url,opts};return new Response('{}');});
 sync.stop();
 assert.equal(request.url,'https://wyrixx.hinataxg0.workers.dev/api/sync');
 assert.equal(request.opts.redirect,'error');assert.equal(request.opts.headers.Authorization,'Bearer '+env.SYNC_SECRET);
 assert.equal(JSON.parse(request.opts.body).overview[0].members,42);
 assert.ok(!request.opts.body.includes(env.SYNC_SECRET));
});
test('Roblox monitor initializes baseline, notifies once and backs off HTTP 429',async()=>{
 let now=1000, updated='2026-01-01T00:00:00Z',rateLimited=false,requests=0,sent=0;
 const client={channels:{fetch:async()=>({guildId:'guild',isSendable:()=>true,send:async()=>{sent++;}})}};
 const fetcher=async url=>{
  requests++;
  if(url.includes('/universe'))return Response.json({universeId:123});
  if(url.includes('games.roblox.com'))return rateLimited?new Response('',{status:429,headers:{'Retry-After':'30'}}):Response.json({data:[{id:123,updated,name:'Test',rootPlaceId:123,playing:1,visits:2}]});
  return Response.json({data:[]});
 };
 const monitor=startGameUpdates(client,{fetcher,settings:{GUILD_ID:'guild',ROBLOX_UPDATES_CHANNEL_ID:'channel'},auto:false,now:()=>now});
 await monitor.poll();assert.equal(sent,0);
 updated='2026-01-02T00:00:00Z';await monitor.poll();assert.equal(sent,1);await monitor.poll();assert.equal(sent,1);
 rateLimited=true;await monitor.poll();const before=requests;await monitor.poll();assert.equal(requests,before);
 now+=31000;rateLimited=false;await monitor.poll();assert.ok(requests>before);
});
