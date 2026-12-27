'use strict';
const cfg=require('./config.cjs');
const commands=[
 {name:'download',description:'Download WYRIX Desktop with your key',type:1},
 {name:'reset-hwid',description:'Request a reset of your WYRIX device binding',type:1},
 {name:'wyrix-key',description:'Manage WYRIX app licenses',type:1,options:[
  {type:1,name:'create',description:'Create an app key',options:[
   {type:3,name:'label',description:'License label',required:true,max_length:80},
   {type:4,name:'days',description:'Access days; 0 means permanent',required:true,min_value:0,max_value:3650}]},
  {type:1,name:'list',description:'List recent app keys'},
  {type:1,name:'revoke',description:'Revoke a license',options:[
   {type:3,name:'id',description:'License ID',required:true,min_length:32,max_length:32}]}]},
 {name:'wyrix-license',description:'Redeem or check your WYRIX app license',type:1,options:[
  {type:1,name:'redeem',description:'Redeem a key to your Discord account',options:[
   {type:3,name:'key',description:'WYRIX app key',required:true,max_length:80}]},
  {type:1,name:'status',description:'Check your active license'}]}
];
function config(){return cfg.config();}
async function call(data){
 const {origin,secret}=config();
 const r=await fetch(origin+'/api/bot',{method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),
  headers:{'Content-Type':'application/json',Authorization:'Bearer '+secret},body:JSON.stringify(data)});
 const j=await r.json().catch(()=>({}));
 if(!r.ok)throw Error(j.error||'connection');
 return j;
}
const DOWNLOAD_BUTTON='wyrix:download:key',DOWNLOAD_MODAL='wyrix:download:modal';
const errorMessages={
 forbidden:'Owner only.',
 'invalid-key':'Invalid, expired, already-used or revoked key.',
 'key-claimed':'This key is linked to another Discord account.',
 'key-already-linked':'This key is already linked to another Discord account.',
 'wrong-key-type':'That is a script key. Enter an app key instead.',
 'key-expired':'This key has expired.',
 'key-revoked':'This key has been revoked.',
 'invalid-input':'Invalid input.',
 'not-found':'License not found.',
 'account-blocked':'Your WYRIX account is blocked.',
 'license-required':'An active license is required.',
 'rate-limit':'Too many attempts. Wait a minute and try again.',
 'service-unavailable':'No published desktop release is available yet.'
};
async function handleDownload(i,api=call,site=()=>config().origin){
 const slash=i.isChatInputCommand?.()&&i.commandName==='download';
 const button=i.isButton?.()&&i.customId===DOWNLOAD_BUTTON;
 const modal=i.isModalSubmit?.()&&i.customId===DOWNLOAD_MODAL;
 if(!slash&&!button&&!modal)return false;
 if(slash){
  await i.reply({embeds:[{title:'WYRIX Desktop',description:'Download the latest WYRIX Desktop portable package published by the Owner. A valid app key is required.',color:0x778496,fields:[{name:'Platform',value:'Windows 64-bit',inline:true},{name:'Format',value:'Portable ZIP (.zip)',inline:true}]}],components:[{type:1,components:[{type:2,style:1,custom_id:DOWNLOAD_BUTTON,label:'Download App'}]}],allowedMentions:{parse:[]}});
  return true;
 }
 if(button){
  await i.showModal({custom_id:DOWNLOAD_MODAL,title:'WYRIX · Unlock download',components:[{type:1,components:[{type:4,custom_id:'key',label:'Your WYRIX app key',style:1,required:true,max_length:100}]}]});
  return true;
 }
 await i.deferReply({flags:64});
 try{
  const key=i.fields.getTextInputValue('key').trim();
  const result=await api({action:'download',actorId:i.user.id,key});
  const u=new URL(result.url);
  if(u.origin!==site()||u.pathname!=='/download'||!/^([a-f0-9]{64})$/.test(u.searchParams.get('grant')||'')||!Number.isFinite(result.expires_at))throw Error('invalid-response');
  const version=/^\d+\.\d+\.\d+$/.test(result.release?.version||'')?' · '+result.release.version:'';
  await i.editReply({content:'License validated. Private download'+version+'. This link expires <t:'+Math.floor(result.expires_at)+':R>. Do not share it.',components:[{type:1,components:[{type:2,style:5,label:'Download WYRIX',url:u.href}]}],allowedMentions:{parse:[]}});
 }catch(e){
  await i.editReply({content:errorMessages[e.message]||'Unable to unlock the download. Please try again.',components:[],allowedMentions:{parse:[]}});
 }
 return true;
}
async function handleInteraction(i){
 if(await handleDownload(i))return true;
 if(i.isChatInputCommand?.()&&i.commandName==='reset-hwid'){
  await i.deferReply({flags:64});
  try{
   await call({action:'hwid-request',actorId:i.user.id});
   await i.editReply({content:'HWID reset request sent to the Owner for review.',allowedMentions:{parse:[]}});
  }catch(e){
   await i.editReply({content:errorMessages[e.message]||'Unable to request an HWID reset.',allowedMentions:{parse:[]}});
  }
  return true;
 }
 if(!i.isChatInputCommand?.()||!['wyrix-key','wyrix-license'].includes(i.commandName))return false;
 await i.deferReply({flags:64});
 try{
  const sub=i.options.getSubcommand(),actorId=i.user.id;
  let data;
  if(i.commandName==='wyrix-key'){
   if(!cfg.isOwner(i))throw Error('forbidden');
   if(sub==='create')data={action:'create',label:i.options.getString('label',true),days:i.options.getInteger('days',true)};
   else if(sub==='list')data={action:'list'};
   else if(sub==='revoke')data={action:'revoke',id:i.options.getString('id',true)};
  }else if(sub==='redeem')data={action:'redeem',key:i.options.getString('key',true)};
  else if(sub==='status')data={action:'status'};
  if(!data)throw Error('invalid-input');
  const r=await call({...data,actorId});
  let message;
  if(data.action==='create')message='Key created. Save it now; it is shown only once.\n'+r.key+'\nID: '+r.id;
  else if(data.action==='list')message=r.keys.length?r.keys.slice(0,12).map(k=>k.id+' · '+String(k.label).replace(/[\r\n]/g,' ').slice(0,40)+' · '+(k.revoked_at?'revoked':k.claimed_by?'redeemed':'available')).join('\n'):'No keys.';
  else if(data.action==='status')message=r.license?'Active license'+(r.license.expires_at?' until <t:'+r.license.expires_at+':F>':' permanently')+'.':'No active license.';
  else message=data.action==='redeem'?'Key linked to your Discord account.':'License revoked.';
  await i.editReply({content:message.slice(0,1900),allowedMentions:{parse:[]}});
 }catch(e){
  await i.editReply({content:errorMessages[e.message]||'Unable to connect to the WYRIX license service. Check configuration.',allowedMentions:{parse:[]}});
 }
 return true;
}
module.exports={commands,handleInteraction,handleDownload,call};
