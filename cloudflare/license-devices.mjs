import {ensureOwnerDb} from './owner-db.mjs';
const q=(e,sql,...args)=>e.DB.prepare(sql).bind(...args);
const hex64=/^[a-f0-9]{64}$/;
const idPattern=/^\d{16,22}$/;
const random=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join('');
const hash=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),x=>x.toString(16).padStart(2,'0')).join('');
export const grantLifetime=30*60*1000;
export async function ensureDeviceSchema(e){
 await e.DB.batch([
  q(e,'CREATE TABLE IF NOT EXISTS wx_desktop_devices (user_id TEXT PRIMARY KEY, device_hash TEXT NOT NULL, bound_at INTEGER NOT NULL)'),
  q(e,'CREATE TABLE IF NOT EXISTS wx_desktop_device_resets (user_id TEXT PRIMARY KEY, requested_at INTEGER NOT NULL)'),
  q(e,'CREATE TABLE IF NOT EXISTS wx_desktop_download_grants (user_id TEXT PRIMARY KEY, license_id TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE, expires INTEGER NOT NULL)')
 ]);
}
export function deviceHeader(r){
 const value=r.headers.get('X-Wyrix-Device')||'';
 return hex64.test(value)?value:'';
}
// Atomic conditional upsert: two different devices cannot both claim the account.
export async function verifyDevice(e,user,sessionToken,device){
 if(!idPattern.test(user)||!hex64.test(sessionToken)||!hex64.test(device))return false;
 await ensureDeviceSchema(e);await ensureOwnerDb(e);
 const now=Date.now(),stored=await hash('WYRIX-SERVER-DEVICE-v1:'+device);
 const row=await q(e,`INSERT INTO wx_desktop_devices(user_id,device_hash,bound_at)
 SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM wx_desktop_sessions WHERE token_hash=? AND user_id=? AND expires>?)
 AND EXISTS(SELECT 1 FROM wx_desktop_licenses WHERE claimed_by=? AND revoked IS NULL AND (expires IS NULL OR expires>?)) AND NOT EXISTS(SELECT 1 FROM wx_desktop_blocks WHERE user_id=?)
 ON CONFLICT(user_id) DO UPDATE SET device_hash=excluded.device_hash WHERE wx_desktop_devices.device_hash=excluded.device_hash
 RETURNING user_id`,user,stored,now,await hash(sessionToken),user,now,user,now,user).first();
 return !!row;
}
export async function issueDownload(e,user,licenseId,origin,version){
 if(!idPattern.test(user)||!(/^[a-f0-9]{32}$/.test(licenseId))||!/^\\d{1,3}\\.\\d{1,3}\\.\\d{1,3}$/.test(version||''))return null;
 await ensureDeviceSchema(e);await ensureOwnerDb(e);
 const token=random(),digest=await hash(token),now=Date.now(),expires=now+grantLifetime;
 const row=await q(e,`INSERT INTO wx_desktop_download_grants(user_id,license_id,token_hash,expires)
 SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM wx_desktop_licenses WHERE id=? AND claimed_by=? AND revoked IS NULL AND (expires IS NULL OR expires>?)) AND NOT EXISTS(SELECT 1 FROM wx_desktop_blocks WHERE user_id=?)
 ON CONFLICT(user_id) DO UPDATE SET license_id=excluded.license_id,token_hash=excluded.token_hash,expires=excluded.expires
 RETURNING user_id`,user,licenseId,digest,expires,licenseId,user,now,user).first();
 const params=new URLSearchParams({grant:token,version});
 return row?{url:origin+'/download?'+params.toString(),expires_at:Math.floor(expires/1000)}:null;
}
export async function authorizeDownload(r,e){
 const grant=new URL(r.url).searchParams.get('grant')||'';
 if(!hex64.test(grant))return false;
 await ensureDeviceSchema(e);await ensureOwnerDb(e);
 const now=Date.now();
 return !!await q(e,`SELECT g.user_id FROM wx_desktop_download_grants g JOIN wx_desktop_licenses l ON l.id=g.license_id
 WHERE g.token_hash=? AND g.expires>? AND l.claimed_by=g.user_id AND l.revoked IS NULL AND (l.expires IS NULL OR l.expires>?) AND NOT EXISTS(SELECT 1 FROM wx_desktop_blocks WHERE user_id=g.user_id)`,await hash(grant),now,now).first();
}
export async function requestReset(e,user){
 if(!idPattern.test(user))return false;
 await ensureDeviceSchema(e);
 const row=await q(e,`INSERT OR IGNORE INTO wx_desktop_device_resets(user_id,requested_at)
 SELECT ?,? WHERE EXISTS(SELECT 1 FROM wx_desktop_licenses WHERE claimed_by=? AND revoked IS NULL AND (expires IS NULL OR expires>?)) RETURNING user_id`,user,Date.now(),user,Date.now()).first();
 return !!row;
}
export async function listResets(e,actor){
 if(!e.OWNER_ID||actor!==e.OWNER_ID)throw Error('forbidden');
 await ensureDeviceSchema(e);
 return (await q(e,'SELECT user_id,requested_at FROM wx_desktop_device_resets ORDER BY requested_at LIMIT 50').all()).results;
}
export async function dismissReset(e,actor,target){
 if(!e.OWNER_ID||actor!==e.OWNER_ID||!idPattern.test(target))throw Error('forbidden');
 await ensureDeviceSchema(e);
 const row=await q(e,'DELETE FROM wx_desktop_device_resets WHERE user_id=? RETURNING user_id',target).first();return !!row;
}
export async function resetDevice(e,actor,target){
 if(!e.OWNER_ID||actor!==e.OWNER_ID||!idPattern.test(target))throw Error('forbidden');
 await ensureDeviceSchema(e);
 const row=await q(e,'SELECT id FROM wx_desktop_licenses WHERE claimed_by=? LIMIT 1',target).first();if(!row)return false;
 // All old app sessions and download grants are invalidated in the same transaction.
 await e.DB.batch([
 q(e,'DELETE FROM wx_desktop_devices WHERE user_id=?',target),
 q(e,'DELETE FROM wx_desktop_sessions WHERE user_id=?',target),
 q(e,'DELETE FROM wx_desktop_flows WHERE user_id=?',target),
 q(e,'DELETE FROM wx_desktop_download_grants WHERE user_id=?',target),
 q(e,'DELETE FROM wx_desktop_device_resets WHERE user_id=?',target),
 q(e,'INSERT INTO wx_desktop_audit(actor,action,target,created) VALUES(?,?,?,?)',actor,'device.reset',target,Date.now())
 ]);
 return true;
}
