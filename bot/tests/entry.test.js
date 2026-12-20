import test from 'node:test';
import assert from 'node:assert/strict';
import {Client,Events,GatewayIntentBits,PermissionFlagsBits as P} from 'discord.js';
Object.assign(process.env,{DISCORD_TOKEN:'test-only',CLIENT_ID:'test',GUILD_ID:'guild',OWNER_ID:'owner',OWNER_ROLE_ID:'owner-role',STAFF_ROLE_ID:'staff-role',STAR_MOD_ROLE_ID:'star-role',WYRIX_SITE:'https://wyrixx.hinataxg0.workers.dev',SYNC_SECRET:'a'.repeat(64),WYRIX_DB_PATH:':memory:'});
let client;
const login=Client.prototype.login;
Client.prototype.login=async function(){client=this;return 'test';};
let entry;
try{entry=await import('../index.js');}finally{Client.prototype.login=login;}
const {db}=await import('../db.js');
test('entrypoint enables guild message events for the community relay',()=>{
 assert.ok(client.options.intents.has(GatewayIntentBits.GuildMessages));
 assert.ok(!client.options.intents.has(GatewayIntentBits.MessageContent));
});

test('entrypoint registers handler and enforces staff and owner permission',async()=>{
 let reply, deferred;
 const member=(id,roles=[])=>({id,roles:{cache:new Set(roles),highest:{position:10}}});
 function fake(name, id, roles, permissions=[]){
  return {commandName:name,guildId:'guild',user:{id},member:member(id,roles),memberPermissions:{has:p=>permissions.includes(p)},isChatInputCommand:()=>true,isButton:()=>false,isModalSubmit:()=>false,deferReply:async x=>{deferred=x;},get deferred(){return Boolean(deferred);},editReply:async x=>{reply=x;},options:{getUser:()=>({id:'target'}),getString:()=> 'reason'},guild:{ownerId:'guild-owner',members:{fetch:async()=>member('target')}}};
 }
 const handler=client.listeners(Events.InteractionCreate)[0];
 await handler(fake('owner','other',['owner-role']));
 assert.match(reply.content,/Owner only/);assert.equal(deferred.flags,64);
 deferred=null;
 await handler(fake('warn','member',[],[P.ModerateMembers]));
 assert.match(reply.content,/Permission denied/);
 deferred=null;
 const allowed=fake('warn','staff',['staff-role'],[P.ModerateMembers]);
 allowed.guild.members.fetch=async()=>({id:'target',roles:{highest:{position:1}}});
 await handler(allowed);
 assert.equal(reply.content,'Action recorded.');
 assert.equal(db.prepare('SELECT count(*) AS n FROM warnings').get().n,1);
 assert.equal(db.prepare('SELECT count(*) AS n FROM audit WHERE action=?').get('warn').n,1);
});

test('explicit file token mode overrides stale runtime variable without falling back',()=>{
 const select=entry.selectDiscordToken;
 assert.equal(select({DISCORD_TOKEN:'runtime'},{DISCORD_TOKEN:'old'}).token,'runtime');
 assert.equal(select({DISCORD_TOKEN:'runtime'},{WYRIX_TOKEN_SOURCE:'file',DISCORD_TOKEN:'fresh'}).token,'fresh');
 assert.throws(()=>select({DISCORD_TOKEN:'runtime'},{WYRIX_TOKEN_SOURCE:'file',DISCORD_TOKEN:''}),/Missing DISCORD_TOKEN/);
 assert.throws(()=>select({DISCORD_TOKEN:'runtime'},{WYRIX_TOKEN_SOURCE:'invalid'}),/Invalid WYRIX_TOKEN_SOURCE/);
});
