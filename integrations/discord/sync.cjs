'use strict';
const { createHash } = require('node:crypto');
function startDashboardSync(client, db, env = process.env) {
  const origin = env.WYRIX_SITE || env.WYRIX_LICENSE_URL || 'https://wyrixx.hinataxg0.workers.dev';
  const secret = /^[a-f0-9]{64}$/.test(env.SYNC_SECRET || '') ? env.SYNC_SECRET :
    env.DISCORD_TOKEN ? createHash('sha256').update('wyrix-sync-v1:' + env.DISCORD_TOKEN).digest('hex') : '';
  let busy = false;
  async function sync() {
    if (busy || !client.isReady() || !secret) return;
    busy = true;
    try {
      const guild = client.guilds.cache.get(env.GUILD_ID);
      const data = { overview: [{ bot: client.user.tag, members: guild?.memberCount ?? null }] };
      const queries = {
        tickets: ['SELECT channel,user FROM tickets WHERE guild=? LIMIT 100', [env.GUILD_ID]],
        scripts: ['SELECT name,url FROM scripts LIMIT 100', []],
        giveaways: ['SELECT id,prize,ends,done FROM giveaways LIMIT 100', []],
        audit: ['SELECT actor,action,detail,time FROM audit ORDER BY id DESC LIMIT 100', []]
      };
      for (const [key, [sql, args]] of Object.entries(queries)) {
        try { data[key] = db.prepare(sql).all(...args); }
        catch { console.warn('WYRIX sync: unavailable table ' + key); }
      }
      const r = await fetch(new URL('/api/sync', origin), {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000),
        headers: { Authorization: 'Bearer ' + secret, 'Content-Type': 'application/json' },
        body: JSON.stringify(data)
      });
      if (!r.ok) console.warn('WYRIX sync HTTP ' + r.status);
    } catch { console.warn('WYRIX sync unavailable'); }
    finally { busy = false; }
  }
  const timer = setInterval(sync, 60000); timer.unref(); void sync();
  return () => clearInterval(timer);
}
module.exports = { startDashboardSync };
