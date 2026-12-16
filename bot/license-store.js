import {createHash,randomBytes} from 'node:crypto';
import {db} from './db.js';
import cloud from './wyrix-cloud.cjs';
db.exec('CREATE TABLE IF NOT EXISTS license_claims (license_hash TEXT PRIMARY KEY, discord_user TEXT NOT NULL)');
const hash=s=>createHash('sha256').update(s).digest('hex');
const valid=s=>typeof s==='string'&&/^WYRIX-[a-f0-9]{48}$/.test(s);
export function licenseMode(env=process.env){
 const mode=env.WYRIX_LICENSE_MODE||'cloud';
 if(!['local','cloud'].includes(mode))throw Error('Invalid WYRIX_LICENSE_MODE');
 return mode;
}
export function createLocalLicenseStore(database, env=process.env){
 const get=database.prepare('SELECT hash,revoked FROM licenses WHERE hash=?');
 const claim=database.transaction((digest,actorId)=>{
  const row=get.get(digest);
  if(!row||row.revoked)throw Error('invalid-key');
  database.prepare('INSERT OR IGNORE INTO license_claims(license_hash,discord_user) VALUES(?,?)').run(digest,actorId);
  if(database.prepare('SELECT discord_user FROM license_claims WHERE license_hash=?').get(digest)?.discord_user!==actorId)throw Error('invalid-key');
  return {ok:true};
 });
 return async function call({action,actorId,key,label,days}){
  if(['create','revoke-key','revoke','list'].includes(action)&&(!env.OWNER_ID||actorId!==env.OWNER_ID))throw Error('forbidden');
  if(action==='status'){
   const n=database.prepare('SELECT count(*) AS n FROM license_claims c JOIN licenses l ON c.license_hash=l.hash WHERE c.discord_user=? AND l.revoked=0').get(actorId).n;
   return {license:n?{expires_at:null}:null};
  }
  if(action==='create'){
   if(days!==0||typeof label!=='string'||!label.trim()||label.trim().length>80)throw Error('invalid-input');
   const value='WYRIX-'+randomBytes(24).toString('hex');
   database.prepare('INSERT INTO licenses(hash,label,revoked) VALUES(?,?,0)').run(hash(value),label.trim());
   return {key:value,id:'local'};
  }
  if(action==='redeem'&&valid(key))return claim(hash(key),actorId);
  if(action==='check'&&valid(key)){
   const row=get.get(hash(key));if(!row||row.revoked)throw Error('invalid-key');return {valid:true};
  }
  if(action==='revoke-key'&&valid(key)){
   const row=database.prepare('UPDATE licenses SET revoked=1 WHERE hash=?').run(hash(key));
   if(!row.changes)throw Error('not-found');return {ok:true};
  }
  throw Error('invalid-key');
 };
}
const local=createLocalLicenseStore(db);
export async function call(data){
 return licenseMode()==='local'?local(data):cloud.call(data);
}
