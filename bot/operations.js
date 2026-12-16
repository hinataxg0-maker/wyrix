import {randomInt} from 'node:crypto';
export function moderationAllowed(i,m,ownerId) {
 return m.id!==i.user.id&&m.id!==i.guild.ownerId&&m.id!==ownerId&&
 (i.user.id===i.guild.ownerId||m.roles.highest.position<i.member.roles.highest.position);
}
export function createTicketGate(){
 const pending=new Set();
 return async function run(key,fn){
  if(pending.has(key))throw Error('Ticket operation already in progress.');
  pending.add(key);
  try{return await fn();}finally{pending.delete(key);}
 };
}
export async function finishGiveaways(client,db,guildId,now=Date.now()){
 for(const g of db.prepare('SELECT * FROM giveaways WHERE done=0 AND ends<=?').all(now)){
  try{
   // Persist the selection before Discord I/O so a retry cannot select a new winner.
   let winner=g.winner;
   if(winner===null){
    const entries=db.prepare('SELECT user FROM entries WHERE id=?').all(g.id);
    winner=entries.length?entries[randomInt(entries.length)].user:'';
    db.prepare('UPDATE giveaways SET winner=? WHERE id=? AND winner IS NULL').run(winner,g.id);
   }
   const c=await client.channels.fetch(g.channel);
   if(!c||c.guildId!==guildId||!c.isTextBased())throw Error('Unavailable giveaway channel');
   const msg=await c.messages.fetch(g.id);
   await msg.edit({content:'Giveaway ended. '+(winner?'Winner: <@'+winner+'>':'No entries.'),embeds:[{title:'Giveaway ended',description:g.prize,color:0xbfc2cc}],components:[],allowedMentions:{parse:[]}});
   db.prepare('UPDATE giveaways SET done=1 WHERE id=?').run(g.id);
  }catch(err){
   // Deleted message/channel cannot be announced; close it so it does not block others.
   if([10003,10008].includes(err.code))db.prepare('UPDATE giveaways SET done=1 WHERE id=?').run(g.id);
   console.warn('Giveaway completion failed for '+g.id);
  }
 }
}
