'use strict';
const {config}=require('./config.cjs');
function startDashboardSync(client,db,env=process.env,fetcher=fetch){
 const {origin,secret}=config(env);
 let busy=false, stopped=false;
 async function sync(){
  if(stopped||busy||!client.isReady())return false;
  busy=true;
  try{
   const guild=client.guilds.cache.get(env.GUILD_ID);
   if(!guild)throw Error('Guild unavailable');
   const data={overview:[{bot:client.user.tag,members:guild.memberCount??null}],
    tickets:db.prepare('SELECT channel,user FROM tickets WHERE guild=? LIMIT 100').all(env.GUILD_ID),
    scripts:db.prepare('SELECT name,url FROM scripts LIMIT 100').all(),
    giveaways:db.prepare('SELECT id,prize,ends,done FROM giveaways ORDER BY ends DESC LIMIT 100').all(),
    audit:db.prepare('SELECT actor,action,detail,time FROM audit ORDER BY id DESC LIMIT 100').all()};
   const r=await fetcher(origin+'/api/sync',{method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),
     headers:{Authorization:'Bearer '+secret,'Content-Type':'application/json'},body:JSON.stringify(data)});
   if(!r.ok){console.warn('WYRIX dashboard sync HTTP:',r.status);return false;}
   console.log('WYRIX dashboard sync OK:',r.status);
   return true;
  }catch{console.warn('WYRIX dashboard sync unavailable');return false;}
  finally{busy=false;}
 }
 const timer=setInterval(sync,60000);timer.unref();void sync();
 return {sync,stop(){stopped=true;clearInterval(timer);}};
}
module.exports={startDashboardSync};
