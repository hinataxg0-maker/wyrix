'use strict';
// Register these JSON definitions alongside the bot's existing slash commands.
const commands=[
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
async function handleInteraction(i){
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
  const errors={forbidden:'Somente o owner pode gerenciar keys.','invalid-key':'Key inválida, usada ou revogada.','invalid-input':'Dados inválidos.','not-found':'Licença não encontrada.'};
  await i.editReply({content:errors[e.message]||'Falha ao conectar ao serviço de licenças. Confira a configuração.',allowedMentions:{parse:[]}});
 }
 return true;
}
module.exports={commands,handleInteraction,call};
