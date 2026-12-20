import {ActionRowBuilder,ButtonBuilder,ButtonStyle,MessageFlags,ModalBuilder,TextInputBuilder,TextInputStyle} from 'discord.js';
import {db} from './db.js';
import {call as licenseCall,licenseMode} from './license-store.js';
db.exec('CREATE TABLE IF NOT EXISTS hwid_reset_requests (discord_user TEXT PRIMARY KEY, requested_at INTEGER NOT NULL)');
const ids={redeem:'wyrix:license:redeem',form:'wyrix:license:form',script:'wyrix:license:script',role:'wyrix:license:role',reset:'wyrix:license:hwid',status:'wyrix:license:status'};
const privateReply=(i,content)=>i.reply({content,flags:MessageFlags.Ephemeral});
const button=(id,label,style)=>new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style);
export function licensePanel(){
 const row=new ActionRowBuilder().addComponents(
  button(ids.redeem,'Redeem Key',ButtonStyle.Success),button(ids.script,'Get Script',ButtonStyle.Primary),
  button(ids.role,'Get Role',ButtonStyle.Primary),button(ids.reset,'Reset HWID',ButtonStyle.Secondary),
  button(ids.status,'Get Stats',ButtonStyle.Secondary));
 const links=new ActionRowBuilder();
 for(const [label,variable] of [['Documentation','WYRIX_LICENSE_DOCS_URL'],['Support','WYRIX_LICENSE_SUPPORT_URL'],['Store','WYRIX_LICENSE_STORE_URL']]){
  try{const url=new URL(process.env[variable]);if(url.protocol==='https:'&&!url.username&&!url.password&&url.href.length<=512)links.addComponents(new ButtonBuilder().setLabel(label).setStyle(ButtonStyle.Link).setURL(url.href));}catch{}
 }
 return {embeds:[{author:{name:'WYRIX'},title:'Customer License Center',description:'Manage your WYRIX license from your Discord account.',color:0xc0c7d2}],components:links.components.length?[row,links]:[row]};
}
export function isLicenseComponent(i){return (i.isButton()&&[ids.redeem,ids.script,ids.role,ids.reset,ids.status].includes(i.customId))||(i.isModalSubmit()&&i.customId===ids.form);}
export async function handleLicenseComponent(i){
 if(i.customId===ids.redeem){
  return i.showModal(new ModalBuilder().setCustomId(ids.form).setTitle('Redeem WYRIX License').addComponents(
   new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('key').setLabel('WYRIX license key').setStyle(TextInputStyle.Short).setMaxLength(54).setRequired(true))));
 }
 await i.deferReply({flags:MessageFlags.Ephemeral});
 try {
  const actorId=i.user.id;
  if(i.customId===ids.form){
   await licenseCall({action:'redeem',actorId,key:i.fields.getTextInputValue('key').trim()});
   return i.editReply('License linked to your Discord account.');
  }
  const {license}=await licenseCall({action:'status',actorId});
  if(i.customId===ids.status)return i.editReply(license?'Active license'+(license.expires_at?' until <t:'+license.expires_at+':F>':'.'):'No active license.');
  if(!license)return i.editReply('Redeem an active license first.');
  if(i.customId===ids.reset){
   if(licenseMode()==='cloud'){
    await licenseCall({action:'hwid-request',actorId});
    return i.editReply('Device reset request sent to the WYRIX Owner.');
   }
   const r=db.prepare('INSERT OR IGNORE INTO hwid_reset_requests VALUES (?,?)').run(actorId,Date.now());
   return i.editReply(r.changes?'Reset request queued for the owner.':'A reset request is already pending.');
  }
  if(i.customId===ids.script){
   let url;try{url=new URL(process.env.WYRIX_LICENSE_DOWNLOAD_URL);}catch{}
   if(!url||url.protocol!=='https:'||url.username||url.password||url.href.length>512)return i.editReply('Download portal unavailable.');
   return i.editReply({content:'Open the WYRIX download portal.',components:[new ActionRowBuilder().addComponents(new ButtonBuilder().setLabel('Open Downloads').setStyle(ButtonStyle.Link).setURL(url.href))]});
  }
  if(i.customId===ids.role){
   const role=await i.guild.roles.fetch(process.env.WYRIX_LICENSE_ROLE_ID||'').catch(()=>null);
   const member=await i.guild.members.fetch(actorId).catch(()=>null);
   if(!role||!member||role.id===i.guild.id||role.managed||!role.editable||role.permissions.bitfield!==0n||[process.env.OWNER_ROLE_ID,process.env.STAR_MOD_ROLE_ID,process.env.STAFF_ROLE_ID,process.env.SUPPORT_ROLE_ID].includes(role.id))return i.editReply('Customer role unavailable.');
   await member.roles.add(role,'WYRIX license');return i.editReply('Customer role added.');
  }
 }catch(e){
  return i.editReply(e.message==='invalid-key'?'Invalid, used or revoked key.':'License service unavailable. Contact the owner.');
 }
}