'use strict';
// Register these JSON definitions alongside the bot's existing slash commands.
const commands=[
 {name:'wyrix-key',description:'Manage WYRIX licenses',type:1,options:[
  {type:1,name:'create',description:'Create a key',options:[
   {type:3,name:'label',description:'License name',required:true,max_length:80},
   {type:4,name:'days',description:'Access days, 0 for permanent',required:true,min_value:0,max_value:3650}]},
  {type:1,name:'list',description:'List recent keys'},
  {type:1,name:'revoke',description:'Revoke a license',options:[
   {type:3,name:'id',description:'License ID',required:true,min_length:32,max_length:32}]}]},
 {name:'wyrix-license',description:'Check or redeem your license',type:1,options:[
  {type:1,name:'redeem',description:'Redeem a key on your account',options:[
   {type:3,name:'key',description:'WYRIX key',required:true,max_length:80}]},
  {type:1,name:'status',description:'Check your license'}]}
];
const {config,isOwner}=require('./config.cjs');
async function call(data){
 const {origin,secret}=config();
 const r=await fetch(origin+'/api/bot',{method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),
  headers:{'Content-Type':'application/json',Authorization:'Bearer '+secret},body:JSON.stringify(data)});
 const j=await r.json().catch(()=>({}));
 if(!r.ok)throw Error(j.error||'connection');
 return j;
}
async function handleInteraction(i){
 if(!i.isChatInputCommand()||!['wyrix-key','wyrix-license'].includes(i.commandName))return false;
 await i.deferReply({flags:64});
 try{
  const sub=i.options.getSubcommand(),actorId=i.user.id;
  let data;
  if(i.commandName==='wyrix-key'){
   if(!isOwner(i))throw Error('forbidden');
   if(sub==='create')data={action:'create',label:i.options.getString('label',true),days:i.options.getInteger('days',true)};
   else if(sub==='list')data={action:'list'};
   else if(sub==='revoke')data={action:'revoke',id:i.options.getString('id',true)};
  }else if(sub==='redeem')data={action:'redeem',key:i.options.getString('key',true)};
  else if(sub==='status')data={action:'status'};
  if(!data)throw Error('invalid-input');
  const r=await call({...data,actorId});
  let message;
  if(data.action==='create')message='Key created. Save it now; it is shown once.\n'+r.key+'\nID: '+r.id;
  else if(data.action==='list')message=r.keys.length?r.keys.slice(0,12).map(k=>k.id+' · '+String(k.label).replace(/[\r\n]/g,' ').slice(0,40)+' · '+(k.revoked_at?'revoked':k.claimed_by?'redeemed':'available')).join('\n'):'No keys.';
  else if(data.action==='status')message=r.license?'Active license'+(r.license.expires_at?' until <t:'+r.license.expires_at+':F>': ' permanently')+'.':'No active license.';
  else message=data.action==='redeem'?'Key linked to your account.':'License revoked.';
  await i.editReply({content:message.slice(0,1900),allowedMentions:{parse:[]}});
 }catch(e){
  const errors={forbidden:'Owner only.','invalid-key':'Invalid, used or revoked key.','invalid-input':'Invalid input.','not-found':'License not found.'};
  await i.editReply({content:errors[e.message]||'License service unavailable. Check configuration.',allowedMentions:{parse:[]}});
 }
 return true;
}
module.exports={commands,handleInteraction,call};
