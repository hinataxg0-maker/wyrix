'use strict';
// Register these JSON definitions alongside the bot's existing slash commands.
const community=require('./community.cjs');
const commands=[
 {name:'download',description:'Download WYRIX Desktop com sua key',type:1},
 {name:'reset-hwid',description:'Solicitar reset de HWID da sua licença WYRIX',type:1},
 {name:'wyrix-key',description:'Gerenciar licenças WYRIX',type:1,options:[
  {type:1,name:'criar',description:'Criar uma key',options:[
   {type:3,name:'nome',description:'Nome da licença',required:true,max_length:80},
   {type:4,name:'dias',description:'Dias de acesso, 0 para permanente',required:true,min_value:0,max_value:3650}]},
  {type:1,name:'listar',description:'Listar as últimas keys'},
  {type:1,name:'revogar',description:'Revogar uma licença',options:[
   {type:3,name:'id',description:'ID da licença',required:true,min_length:32,max_length:32}]}]},
 {name:'wyrix-license',description:'Consultar ou resgatar sua licença',type:1,options:[
  {type:1,name:'resgatar',description:'Resgatar uma key na sua conta',options:[
   {type:3,name:'key',description:'Key WYRIX',required:true,max_length:80}]},
  {type:1,name:'status',description:'Consultar sua licença'}]}
];
function config(){
 const raw=process.env.WYRIX_LICENSE_URL||process.env.WYRIX_SITE||'https://wyrixx.hinataxg0.workers.dev';
 const secret=process.env.WYRIX_BOT_SERVICE_SECRET||process.env.SYNC_SECRET|| (process.env.DISCORD_TOKEN ? require('node:crypto').createHash('sha256').update('wyrix-sync-v1:'+process.env.DISCORD_TOKEN).digest('hex') : '');
 let u;try{u=new URL(raw);}catch{throw Error('config');}
 if(u.username||u.password||u.search||u.hash||u.pathname!=='/'||
  (u.protocol!=='https:'&&!(u.protocol==='http:'&&u.hostname==='127.0.0.1'))||!/^[a-f0-9]{64}$/.test(secret))throw Error('config');
 return {origin:u.origin,secret};
}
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
 forbidden:'Somente o owner pode gerenciar keys.',
 'invalid-key':'Key inválida, expirada, usada por outra conta ou revogada.',
 'key-claimed':'Esta key está vinculada a outra conta Discord.',
 'key-expired':'Esta key expirou.',
 'key-revoked':'Esta key foi revogada.',
 'invalid-input':'Dados inválidos.',
 'not-found':'Licença não encontrada.',
 'account-blocked':'Sua conta está bloqueada no WYRIX.',
 'license-required':'Uma licença ativa é necessária.',
 'rate-limit':'Muitas tentativas. Aguarde um minuto e tente novamente.',
 'service-unavailable':'Ainda não há uma versão disponível para download.'
};
async function handleDownload(i,api=call,site=()=>config().origin){
 const slash=i.isChatInputCommand?.()&&i.commandName==='download';
 const button=i.isButton?.()&&i.customId===DOWNLOAD_BUTTON;
 const modal=i.isModalSubmit?.()&&i.customId===DOWNLOAD_MODAL;
 if(!slash&&!button&&!modal)return false;
 if(slash){
  await i.reply({embeds:[{title:'WYRIX Desktop',description:'Baixe a versão atual publicada pelo Owner. Uma key válida é necessária.',color:0x778496,fields:[{name:'Plataforma',value:'Windows 64-bit',inline:true},{name:'Formato',value:'.exe',inline:true}]}],components:[{type:1,components:[{type:2,style:1,custom_id:DOWNLOAD_BUTTON,label:'Download App'}]}],allowedMentions:{parse:[]}});
  return true;
 }
 if(button){
  await i.showModal({custom_id:DOWNLOAD_MODAL,title:'WYRIX · Ativar download',components:[{type:1,components:[{type:4,custom_id:'key',label:'Sua key WYRIX',style:1,required:true,max_length:100}]}]});
  return true;
 }
 await i.deferReply({flags:64});
 try{
  const key=i.fields.getTextInputValue('key').trim();
  const result=await api({action:'download',actorId:i.user.id,key});
  const u=new URL(result.url);
  const releaseVersion=String(result.release?.version||'');
  if(u.origin!==site()||u.pathname!=='/download'||!/^([a-f0-9]{64})$/.test(u.searchParams.get('grant')||'')||!/^\d+\.\d+\.\d+$/.test(releaseVersion)||u.searchParams.get('version')!==releaseVersion||!Number.isFinite(result.expires_at))throw Error('invalid-response');
  const version=' · '+releaseVersion;
  await i.editReply({content:'Licença validada. Download privado'+version+'. O link expira <t:'+Math.floor(result.expires_at)+':R>. Não compartilhe o link.',components:[{type:1,components:[{type:2,style:5,label:'Baixar WYRIX',url:u.href}]}],allowedMentions:{parse:[]}});
 }catch(e){await i.editReply({content:errorMessages[e.message]||'Não foi possível liberar o download. Tente novamente.',components:[],allowedMentions:{parse:[]}});}
 return true;
}
async function handleInteraction(i,db){
 if(await community.handleInteraction(i,db))return true;
 if(await handleDownload(i))return true;
 if(i.isChatInputCommand?.()&&i.commandName==='reset-hwid'){
  await i.deferReply({flags:64});
  try{await call({action:'hwid-request',actorId:i.user.id});await i.editReply({content:'Solicitação de reset enviada ao Owner. A liberação é analisada no painel WYRIX.',allowedMentions:{parse:[]}});}
  catch(e){await i.editReply({content:errorMessages[e.message]||'Falha ao solicitar reset de HWID.',allowedMentions:{parse:[]}});}
  return true;
 }
 if(!i.isChatInputCommand()||!['wyrix-key','wyrix-license'].includes(i.commandName))return false;
 await i.deferReply({flags:64});
 try{
  const sub=i.options.getSubcommand(),actorId=i.user.id;
  let data;
  if(i.commandName==='wyrix-key'){
   if(sub==='criar')data={action:'create',label:i.options.getString('nome',true),days:i.options.getInteger('dias',true)};
   else if(sub==='listar')data={action:'list'};
   else if(sub==='revogar')data={action:'revoke',id:i.options.getString('id',true)};
  }else if(sub==='resgatar')data={action:'redeem',key:i.options.getString('key',true)};
  else if(sub==='status')data={action:'status'};
  if(!data)throw Error('invalid-input');
  const r=await call({...data,actorId});
  let message;
  if(data.action==='create')message='Key criada. Guarde agora, ela só aparece uma vez.\n'+r.key+'\nID: '+r.id;
  else if(data.action==='list')message=r.keys.length?r.keys.slice(0,12).map(k=>k.id+' · '+String(k.label).replace(/[\r\n]/g,' ').slice(0,40)+' · '+(k.revoked_at?'revogada':k.claimed_by?'resgatada':'disponível')).join('\n'):'Nenhuma key.';
  else if(data.action==='status')message=r.license?'Licença ativa'+(r.license.expires_at?' até <t:'+r.license.expires_at+':F>': ' permanentemente')+'.':'Sem licença ativa.';
  else message=data.action==='redeem'?'Key vinculada à sua conta.':'Licença revogada.';
  await i.editReply({content:message.slice(0,1900),allowedMentions:{parse:[]}});
 }catch(e){
  await i.editReply({content:errorMessages[e.message]||'Falha ao conectar ao serviço de licenças. Confira a configuração.',allowedMentions:{parse:[]}});
 }
 return true;
}
module.exports={commands:[...commands,...community.commands],handleInteraction,handleDownload,call,attachCommunity:community.attach};
