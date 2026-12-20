import 'dotenv/config';
import {readFileSync} from 'node:fs';
import {parse} from 'dotenv';
import cloud from './wyrix-cloud.cjs';
import community from './community.cjs';
import {call as licenseCall,licenseMode} from './license-store.js';
import {Events,Client,GatewayIntentBits,PermissionFlagsBits as P,SlashCommandBuilder,ActionRowBuilder,ButtonBuilder,ButtonStyle,ChannelType,EmbedBuilder} from 'discord.js';
import cfg from './config.cjs';
const {config,isOwner,isStaff,hasRole}=cfg;
import syncModule from './sync.cjs';
import {moderationAllowed,createTicketGate,finishGiveaways} from './operations.js';
import OpenAI from 'openai';
import {db} from './db.js';

import {licensePanel,isLicenseComponent,handleLicenseComponent} from './license-panel.js';
import {startGameUpdates} from './game-updates.js';
import {openAlt,isAltComponent,handleAltComponent} from './alt.js';
// File mode is explicit; never fall back to stale tokens after a rejected login.
export function selectDiscordToken(env, fileEnv) {
 const mode=fileEnv.WYRIX_TOKEN_SOURCE||env.WYRIX_TOKEN_SOURCE||'runtime';
 if(!['runtime','file'].includes(mode))throw Error('Invalid WYRIX_TOKEN_SOURCE');
 const raw=mode==='file'?fileEnv.DISCORD_TOKEN:env.DISCORD_TOKEN;
 if(typeof raw!=='string'||!raw.trim())throw Error('Missing DISCORD_TOKEN for selected source');
 return {token:raw,source:mode==='file'?'.env (explicit file mode)':'runtime environment'};
}
const e=process.env;
let localEnv={};
try {localEnv=parse(readFileSync('.env'));} catch(error) {if(error.code!=='ENOENT')throw error;}
const selectedAuth=selectDiscordToken(e,localEnv);
e.DISCORD_TOKEN=selectedAuth.token;
console.log('[WYRIX auth] Selected source:',selectedAuth.source);
for(const k of ['DISCORD_TOKEN','CLIENT_ID','GUILD_ID','OWNER_ID']) if(!e[k]) throw Error(`Missing ${k}`);
const client=new Client({intents:[GatewayIntentBits.Guilds,GatewayIntentBits.GuildMembers,GatewayIntentBits.GuildMessages]});
const communityRelayEnabled=String(e.WYRIX_ENABLE_COMMUNITY_RELAY||'').toLowerCase()==='true';
const rawCommunityGuildIds=communityRelayEnabled?(e.WYRIX_COMMUNITY_GUILD_IDS||'').split(',').map(id=>id.trim()).filter(Boolean):[];
if(rawCommunityGuildIds.some(id=>!/^\d{17,20}$/.test(id)))throw Error('Invalid WYRIX_COMMUNITY_GUILD_IDS');
const communityGuildIds=new Set(rawCommunityGuildIds);
const communityCommandNames=new Set(community.commands.map(command=>command.name));
const mode=licenseMode(e);
const dashboardSyncEnabled=mode==='cloud'||e.WYRIX_DASHBOARD_SYNC==='true'||Boolean(e.SYNC_SECRET||e.WYRIX_BOT_SERVICE_SECRET);
if(dashboardSyncEnabled)config(e);
const ticketGate=createTicketGate();
const embed=(title,description)=>new EmbedBuilder().setColor(0xbfc2cc).setTitle(title).setDescription(description);
const row=(id,label)=>new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(ButtonStyle.Secondary));
const commands=[]; const handlers=new Map(); if(mode==='cloud')commands.push(...cloud.commands);
function command(name,description,permission,options,fn){let b=new SlashCommandBuilder().setName(name).setDescription(description);for(const [type,n,d] of options)b[type](o=>o.setName(n).setDescription(d).setRequired(true));commands.push(b.toJSON());handlers.set(name,{permission,fn});}
const str=(n,d)=>['addStringOption',n,d], user=['addUserOption','user','Target member'], integer=(n,d)=>['addIntegerOption',n,d];
const owner=i=>{if(!isOwner(i,e))throw Error('Owner only.');};
const say=(i,content)=>i.editReply({content:String(content).slice(0,1900),allowedMentions:{parse:[]}});
async function audit(i,action,detail=''){detail=String(detail).replace(/WYRIX-[a-f0-9]{48}/gi,'[redacted]').slice(0,500);db.prepare('INSERT INTO audit(actor,action,detail) VALUES(?,?,?)').run(i.user.id,action,detail);if(e.LOG_CHANNEL_ID){const c=await client.channels.fetch(e.LOG_CHANNEL_ID).catch(()=>null);if(c?.isTextBased()&&c.guildId===e.GUILD_ID)await c.send({embeds:[embed(action,`${i.user.id}: ${detail}`.slice(0,4000))],allowedMentions:{parse:[]}}).catch(()=>console.warn('Discord notification failed'));}}
for(const [name,perm] of [['ban',P.BanMembers],['kick',P.KickMembers],['timeout',P.ModerateMembers],['warn',P.ModerateMembers]])command(name,`${name} a member`,perm,[user,str('reason','Reason'),...(name==='timeout'?[integer('minutes','Duration in minutes')]:[])],async i=>{const m=await i.guild.members.fetch(i.options.getUser('user').id);const reason=i.options.getString('reason').slice(0,500);if(!moderationAllowed(i,m,e.OWNER_ID))throw Error('Role hierarchy prevents this action.');if(name==='ban'){if(!m.bannable)throw Error('Bot cannot ban this member.');await m.ban({reason});}if(name==='kick'){if(!m.kickable)throw Error('Bot cannot kick this member.');await m.kick(reason);}if(name==='timeout'){const n=i.options.getInteger('minutes');if(!m.moderatable)throw Error('Bot cannot timeout this member.');if(n<1||n>40320)throw Error('Invalid duration.');await m.timeout(n*60000,reason);}if(name==='warn')db.prepare('INSERT INTO warnings(guild,target,actor,reason,created) VALUES(?,?,?,?,?)').run(i.guildId,m.id,i.user.id,reason.slice(0,500),Date.now());await audit(i,name,`${m.id}: ${reason.slice(0,500)}`);await say(i,'Action recorded.');});
command('clear','Delete recent messages',P.ManageMessages,[integer('amount','1 to 100')],async i=>{const n=i.options.getInteger('amount');if(n<1||n>100)throw Error('Invalid amount.');const deleted=await i.channel.bulkDelete(n,true);await audit(i,'clear',String(deleted.size));await say(i,`Deleted ${deleted.size} messages.`);});
command('alt','Manage alt account unlock times',null,[],openAlt);
commands.find(entry=>entry.name==='alt').default_member_permissions='0';
command('hwid-requests','Review pending device reset requests',null,[],async i=>{
  owner(i);
  const rows=mode==='cloud'?(await cloud.call({action:'hwid-list',actorId:i.user.id})).requests:db.prepare('SELECT discord_user AS user_id, requested_at FROM hwid_reset_requests ORDER BY requested_at LIMIT 20').all();
  await say(i,rows.map(r=>`<@${r.user_id}> — <t:${Math.floor(r.requested_at/1000)}:R>`).join('\n')||'No pending requests.');
});
command('hwid-close','Dismiss a device reset request',null,[user],async i=>{
  owner(i);
  const target=i.options.getUser('user').id;
  const result=mode==='cloud'?await cloud.call({action:'hwid-dismiss',actorId:i.user.id,userId:target}):{ok:db.prepare('DELETE FROM hwid_reset_requests WHERE discord_user=?').run(target).changes>0};
  await say(i,result.ok?'Request closed.':'No pending request for that member.');
});
if(mode==='cloud')command('hwid-reset','Reset a member device binding and app sessions',null,[user],async i=>{
  owner(i);
  const target=i.options.getUser('user').id;
  await cloud.call({action:'hwid-reset',actorId:i.user.id,userId:target});
  await audit(i,'hwid-reset',target);
  await say(i,'Device binding and active app sessions reset.');
});
command('license','Open the WYRIX license panel',null,[],async i=>i.editReply(licensePanel()));
command('license-panel','Publish the WYRIX license panel',P.ManageGuild,[],async i=>{owner(i);await i.channel.send({...licensePanel(),allowedMentions:{parse:[]}});await say(i,'Panel published.');});
command('owner','Owner status',null,[],async i=>{owner(i);await say(i,`WYRIX online. Audit records: ${db.prepare('SELECT count(*) AS n FROM audit').get().n}`);});
command('key-create','Create a permanent WYRIX license',null,[str('label','License label')],async i=>{
 owner(i);
 const result=await licenseCall({action:'create',actorId:i.user.id,label:i.options.getString('label'),days:0});
 await audit(i,'key-create',result.id);
 await say(i,'Save this key now: '+result.key);
});
for(const name of ['key-check','key-revoke'])command(name,'Manage license',null,[str('key','License key')],async i=>{
 if(name==='key-revoke')owner(i);
 try {
  const result=await licenseCall({action:name==='key-revoke'?'revoke-key':'check',actorId:i.user.id,key:i.options.getString('key')});
  if(name==='key-check'&&result.usable===false)throw Error('key-already-linked');
  if(name==='key-revoke')await audit(i,name);
  await say(i,name==='key-revoke'?'License revoked.':'Valid license.');
 }catch(e){if(e.message==='key-already-linked')await say(i,'This key is already linked to another Discord account.');else if(e.message==='invalid-key'||e.message==='not-found')await say(i,'Invalid or unavailable license.');else throw e;}
});
command('script-add','Register script URL',null,[str('name','Name'),str('url','HTTPS URL')],async i=>{owner(i);const u=new URL(i.options.getString('url'));if(u.protocol!=='https:'||u.username||u.password||u.href.length>2048)throw Error('HTTPS required.');db.prepare('INSERT OR REPLACE INTO scripts VALUES(?,?)').run(i.options.getString('name'),u.href);await audit(i,'script-add');await say(i,'Saved.');});
command('script-remove','Remove script',null,[str('name','Name')],async i=>{owner(i);db.prepare('DELETE FROM scripts WHERE name=?').run(i.options.getString('name'));await audit(i,'script-remove');await say(i,'Removed.');});
command('script-list','List scripts',null,[],async i=>{owner(i);await say(i,db.prepare('SELECT * FROM scripts LIMIT 20').all().map(r=>`${r.name}: ${r.url}`).join('\n').slice(0,1900)||'No scripts.');});
for(const [name,id,title] of [['ticket-panel','ticket','Open a support ticket'],['verify-panel','verify','Verify your membership']])command(name,title,P.ManageGuild,[],async i=>{await i.channel.send({embeds:[embed('WYRIX',title)],components:[row(id,title)]});await say(i,'Panel published.');});
command('giveaway','Start giveaway',P.ManageGuild,[str('prize','Prize'),integer('minutes','Duration')],async i=>{const n=i.options.getInteger('minutes');if(n<1||n>43200)throw Error('Invalid duration.');const prize=i.options.getString('prize').slice(0,500);const ends=Date.now()+n*60000;const msg=await i.channel.send({embeds:[embed('Giveaway',prize+'\nEnds <t:'+Math.floor(ends/1000)+':R>')],components:[row('enter','Enter giveaway')],allowedMentions:{parse:[]}});db.prepare('INSERT INTO giveaways(id,channel,ends,prize) VALUES(?,?,?,?)').run(msg.id,msg.channelId,ends,prize);await audit(i,'giveaway',msg.id);await say(i,'Giveaway started.');});
command('giveaway-end','End a giveaway early',P.ManageGuild,[str('message-id','Giveaway message ID')],async i=>{
 const id=i.options.getString('message-id');const g=db.prepare('SELECT * FROM giveaways WHERE id=? AND done=0').get(id);
 if(!g)throw Error('Giveaway not found.');
 const channel=await client.channels.fetch(g.channel);
 if(channel?.guildId!==i.guildId)throw Error('Permission denied.');
 db.prepare('UPDATE giveaways SET ends=? WHERE id=? AND done=0').run(Date.now(),id);
 await audit(i,'giveaway-end',id);await say(i,'Giveaway queued for completion.');
});
command('warnings','View member warnings',P.ModerateMembers,[user],async i=>{
 const rows=db.prepare('SELECT reason,actor,created FROM warnings WHERE guild=? AND target=? ORDER BY id DESC LIMIT 10').all(i.guildId,i.options.getUser('user').id);
 await say(i,rows.map(w=>'<t:'+Math.floor(w.created/1000)+':d> · '+w.reason).join('\n')||'No warnings.');
});
const cooldown=new Map();
command('ai','Ask WYRIX AI',null,[str('question','Question')],async i=>{if(!e.OPENAI_API_KEY)throw Error('AI is not configured.');if(Date.now()-(cooldown.get(i.user.id)||0)<30000)throw Error('Please wait 30 seconds.');cooldown.set(i.user.id,Date.now());const ai=new OpenAI({apiKey:e.OPENAI_API_KEY});const r=await ai.responses.create({model:e.OPENAI_MODEL||'gpt-4.1-mini',input:i.options.getString('question').slice(0,2000),max_output_tokens:400});await say(i,r.output_text.slice(0,1900)||'No response.');});
client.on('interactionCreate',async i=>{const communityInteraction=Boolean(i.guildId&&communityGuildIds.has(i.guildId)&&((i.isChatInputCommand?.()&&communityCommandNames.has(i.commandName))||(i.isButton?.()&&i.customId?.startsWith('wyrix:role:'))));if(communityInteraction&&await community.handleInteraction(i,db))return;if(i.guildId!==e.GUILD_ID||(!i.isChatInputCommand()&&!i.isButton()&&!isAltComponent(i)&&!isLicenseComponent(i)))return;try{if(mode==='cloud'&&await cloud.handleInteraction(i))return;if(isLicenseComponent(i)){await handleLicenseComponent(i);return;}if(isAltComponent(i)){await handleAltComponent(i);return;}await i.deferReply({flags:64});if(i.isChatInputCommand()){const h=handlers.get(i.commandName);if(!h){await say(i,'Command unavailable.');return;}if(h.permission&&(!isStaff(i,e)||!i.memberPermissions?.has(h.permission)))throw Error('Permission denied.');await h.fn(i);return;}switch(i.customId){case 'verify':{const role=await i.guild.roles.fetch(e.VERIFIED_ROLE_ID);if(!role||role.id===i.guild.id||role.managed||!role.editable||role.permissions.bitfield!==0n||[e.OWNER_ROLE_ID,e.STAR_MOD_ROLE_ID,e.STAFF_ROLE_ID,e.SUPPORT_ROLE_ID].includes(role.id))throw Error('Unsafe or missing verification role.');await i.member.roles.add(role);await say(i,'Verified.');break;}case 'ticket':{await ticketGate(i.guildId+':'+i.user.id,async()=>{
 const previous=db.prepare('SELECT channel FROM tickets WHERE user=? AND guild=?').get(i.user.id,i.guildId);
 if(previous){
  try{const existing=await i.guild.channels.fetch(previous.channel);if(existing){await say(i,'You already have a ticket: <#'+previous.channel+'>');return;}}
  catch(error){if(error.code!==10003)throw error;}
  db.prepare('DELETE FROM tickets WHERE channel=?').run(previous.channel);
 }
 const overwrites=[{id:i.guild.id,deny:[P.ViewChannel]},{id:i.user.id,allow:[P.ViewChannel,P.SendMessages,P.ReadMessageHistory]},{id:client.user.id,allow:[P.ViewChannel,P.SendMessages,P.ManageChannels,P.ReadMessageHistory]}];
 for(const id of new Set([e.SUPPORT_ROLE_ID,e.STAFF_ROLE_ID,e.STAR_MOD_ROLE_ID,e.OWNER_ROLE_ID].filter(Boolean))){
  const role=await i.guild.roles.fetch(id);if(role&&role.id!==i.guild.id)overwrites.push({id,allow:[P.ViewChannel,P.SendMessages,P.ReadMessageHistory]});
 }
 const c=await i.guild.channels.create({name:'ticket-'+i.user.id,type:ChannelType.GuildText,permissionOverwrites:overwrites});
 try{db.prepare('INSERT INTO tickets VALUES(?,?,?)').run(c.id,i.user.id,i.guildId);await c.send({embeds:[embed('Support','Describe your issue.')],components:[row('close','Close ticket')]});}
 catch(error){await c.delete().then(()=>db.prepare('DELETE FROM tickets WHERE channel=?').run(c.id)).catch(()=>{});throw error;}
 await audit(i,'ticket-open',c.id);await say(i,'Ticket: <#'+c.id+'>');
 });break;}
 case 'close':{await ticketGate('close:'+i.channelId,async()=>{
 const t=db.prepare('SELECT * FROM tickets WHERE channel=? AND guild=?').get(i.channelId,i.guildId);
 if(!t||(t.user!==i.user.id&&!isStaff(i,e)&&!hasRole(i,e.SUPPORT_ROLE_ID)))throw Error('Permission denied.');
 await say(i,'Closing ticket…');await i.channel.delete('WYRIX ticket closed');db.prepare('DELETE FROM tickets WHERE channel=?').run(i.channelId);await audit(i,'ticket-close',i.channelId);
 });break;}
 case 'enter':{const g=db.prepare('SELECT * FROM giveaways WHERE id=?').get(i.message.id);if(!g||g.channel!==i.channelId||g.done||g.ends<=Date.now()||i.user.bot)throw Error('Giveaway ended.');const entry=db.prepare('INSERT OR IGNORE INTO entries VALUES(?,?)').run(g.id,i.user.id);await say(i,entry.changes?'Entry registered.':'You already entered.');break;}default:await say(i,'Unknown action.');}}catch(err){console.warn('Interaction failed:',i.commandName||i.customId,err.code||'error');const expected=['Permission denied.','Owner only.','Role hierarchy prevents this action.','Invalid duration.','Invalid amount.','Giveaway ended.','Giveaway not found.','Ticket operation already in progress.','Bot cannot ban this member.','Bot cannot kick this member.','Bot cannot timeout this member.','Please wait 30 seconds.','AI is not configured.','Unsafe or missing verification role.'];const content=expected.includes(err.message)?err.message:'Unable to complete this action. Check permissions and configuration.';if(i.deferred||i.replied)await say(i,content).catch(()=>{});else await i.reply({content,flags:64,allowedMentions:{parse:[]}}).catch(()=>{});}});
client.on('guildMemberAdd',async m=>{if(m.guild.id!==e.GUILD_ID||!e.WELCOME_CHANNEL_ID)return;const c=await m.guild.channels.fetch(e.WELCOME_CHANNEL_ID).catch(()=>null);if(c?.isTextBased())await c.send({embeds:[embed('Welcome to WYRIX',`Welcome, ${m.user.username}!`)],allowedMentions:{parse:[]}}).catch(()=>console.warn('Discord notification failed'));});
client.on(Events.ChannelDelete,c=>{if(c.guildId===e.GUILD_ID)db.prepare('DELETE FROM tickets WHERE channel=? AND guild=?').run(c.id,e.GUILD_ID);});
client.once(Events.ClientReady,async()=>{
 console.log('WYRIX bot online');
 if(communityGuildIds.size){community.attach(client,db);console.log('WYRIX community relay enabled for target guilds:',[...communityGuildIds].join(', '));}
 else console.log('WYRIX bot-side Discord channel relay disabled; desktop RPC remains separate.');
 startGameUpdates(client);
 if(dashboardSyncEnabled)syncModule.startDashboardSync(client,db,e);
 else console.log('WYRIX license mode: local; dashboard sync disabled');
 try{
  // Registry only modifies WYRIX commands; unrelated existing commands are preserved.
  const scope=e.COMMAND_SCOPE==='global'?undefined:e.GUILD_ID;
  const registered=await client.application.commands.fetch({guildId:scope});
  const byName=new Map(registered.map(x=>[x.name,x]));
  let registeredCount=0;
  for(const definition of commands){
   if(!scope)definition.contexts=[0];
   const existing=byName.get(definition.name);
   try{if(existing)await client.application.commands.edit(existing.id,definition,scope);
   else await client.application.commands.create(definition,scope);registeredCount++;}catch(err){console.warn('Registration failed:',definition.name,err.code||'error');}
  }
  console.log('WYRIX commands registered:',registeredCount,'/',commands.length);
 }catch(err){console.warn('Command registration failed:',err.code||'error');}
 for(const guildId of communityGuildIds){
  try{
   const registered=await client.application.commands.fetch({guildId});
   const byName=new Map(registered.map(x=>[x.name,x]));
   let registeredCount=0;
   for(const definition of community.commands){
    const existing=byName.get(definition.name);
    try{if(existing)await client.application.commands.edit(existing.id,definition,guildId);else await client.application.commands.create(definition,guildId);registeredCount++;}
    catch(err){console.warn('Community command registration failed:',guildId,definition.name,err.code||'error');}
   }
   console.log('WYRIX community commands registered:',registeredCount,'/',community.commands.length,'in',guildId);
  }catch(err){console.warn('WYRIX community guild unavailable for command registration:',guildId,err.code||'error');}
 }
 let busy=false;
 const tick=async()=>{if(busy)return;busy=true;try{await finishGiveaways(client,db,e.GUILD_ID);}catch{console.warn('Giveaway loop failed');}finally{busy=false;}};
 setInterval(tick,15000).unref();void tick();
});
const loginToken=e.DISCORD_TOKEN.trim().replace(/^Bot\s+/i,'').trim().replace(/^(['"])(.*)\1$/,'$2');
try {
 await client.login(loginToken);
} catch (error) {
 console.error('[WYRIX auth] Source:',selectedAuth.source);
 console.error('[WYRIX auth] Input normalized:', loginToken!==e.DISCORD_TOKEN);
 console.error('[WYRIX auth] Application ID matches:',Buffer.from(loginToken.split('.')[0]||'','base64url').toString()===e.CLIENT_ID);
 try {
  const response=await fetch('https://discord.com/api/v10/users/@me',{headers:{Authorization:'Bot '+loginToken},redirect:'error',signal:AbortSignal.timeout(10000)});
  console.error('[WYRIX auth] Discord REST HTTP:',response.status);
  if(response.ok){const me=await response.json();console.error('[WYRIX auth] Bot identity matches:',me.id===e.CLIENT_ID);}
 } catch { console.error('[WYRIX auth] Discord REST unavailable'); }
 throw error;
}
