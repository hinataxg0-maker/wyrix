import {db} from './db.js';

const places = {
  MAIN: 10561456271,
  MYSTIC_FALLS: 10561483644,
  NEW_ORLEANS: 10561482233,
  SALVATORE_SCHOOL: 10561484691,
  TESTE: 120989905240938,
  PLACE_113047606059894: 113047606059894,
};

db.exec(`CREATE TABLE IF NOT EXISTS roblox_update_state (
  guild TEXT NOT NULL,
  channel TEXT NOT NULL,
  universe TEXT NOT NULL,
  updated TEXT NOT NULL,
  PRIMARY KEY (guild, channel, universe)
)`);

async function getJSON(url, fetcher) {
  const response = await fetcher(url, {signal: AbortSignal.timeout(12000),redirect:"error"});
  if(response.status===429){const err=Error("Roblox API rate limited");err.retryAfter=Math.max(30,Number(response.headers.get("Retry-After"))||60)*1000;throw err;}
  if (!response.ok) throw new Error(`Roblox API returned HTTP ${response.status}`);
  return response.json();
}

export function startGameUpdates(client, {fetcher=fetch,store=db,settings=process.env,auto=true,now=Date.now}={}) {
  const channelId = settings.ROBLOX_UPDATES_CHANNEL_ID || '1576643887018016990';
  const guildId = settings.GUILD_ID;

  const previous = store.prepare('SELECT updated FROM roblox_update_state WHERE guild=? AND channel=? AND universe=?');
  const save = store.prepare(`INSERT INTO roblox_update_state VALUES (?, ?, ?, ?)
    ON CONFLICT(guild, channel, universe) DO UPDATE SET updated=excluded.updated`);
  const resolved = new Map();
  const count = new Intl.NumberFormat('en-US');
  let busy = false, retryAt=0;

  async function poll() {
    if (busy || now()<retryAt) return;
    busy = true;
    try {
      const channel = await client.channels.fetch(channelId);
      if (channel?.guildId !== guildId || !channel.isSendable()) {
        throw new Error('Update channel must be a sendable channel in GUILD_ID.');
      }

      const universes = new Map();
      for (const [label, id] of Object.entries(places)) {
        try {
          if (!resolved.has(id)) {
            const entry = await getJSON(`https://apis.roblox.com/universes/v1/places/${id}/universe`,fetcher);
            if (!Number.isSafeInteger(entry.universeId)||entry.universeId<=0) throw new Error('Universe ID unavailable');
            resolved.set(id, entry.universeId);
          }
          const universe = resolved.get(id);
          const labels = universes.get(universe) ?? [];
          labels.push(label.replaceAll('_', ' '));
          universes.set(universe, labels);
        } catch (error) {
          if(error.retryAfter)throw error;
          console.warn(`[Roblox updates] ${label}: ${error.message}`);
        }
      }
      if (!universes.size) return;
      const ids = [...universes.keys()].join(',');
      const {data: games} = await getJSON(`https://games.roblox.com/v1/games?universeIds=${ids}`,fetcher);
      for (const game of Array.isArray(games)?games:[]) {
        const timestamp = Date.parse(game.updated);
        if (!universes.has(game.id) || !Number.isFinite(timestamp)) continue;

        const key = [guildId, channelId, String(game.id)];
        const last = previous.get(...key);
        if (!last) {
          save.run(...key, game.updated);
          continue;
        }
        if (timestamp <= Date.parse(last.updated)) continue;

        const body = {
          color: 0x009eff,
          author: {name: 'GAME UPDATE DETECTED'},
          title: String(game.name||"Roblox experience").slice(0,256),
          url: `https://www.roblox.com/games/${game.rootPlaceId}`,
          description: 'A new experience update has been detected.',
          fields: [
            {name: 'PLAYERS', value: count.format(game.playing), inline: true},
            {name: 'VISITS', value: count.format(game.visits), inline: true},
            {name: 'UPDATED', value: `<t:${Math.floor(timestamp / 1000)}:R>`, inline: true},
          ],
          footer: {text: `WYRIX Update Monitor • ${universes.get(game.id).join(', ')}`},
          timestamp: new Date(timestamp).toISOString(),
        };
        try {
          const thumbnails = await getJSON(`https://thumbnails.roblox.com/v1/games/icons?universeIds=${game.id}&size=512x512&format=Png`,fetcher);
          const url = thumbnails.data?.[0]?.imageUrl;
          if (url?.startsWith('https://')) body.image = {url};
        } catch (error) {
          if(error.retryAfter)retryAt=now()+error.retryAfter;
          console.warn(`[Roblox updates] Thumbnail: ${error.message}`);
        }
        await channel.send({embeds: [body], allowedMentions: {parse: []}});
        save.run(...key, game.updated);
      }
    } catch (error) {
      if(error.retryAfter)retryAt=now()+error.retryAfter;
      console.warn(`[Roblox updates] ${error.message}`);
    } finally {
      busy = false;
    }
  }

  const timer=auto?setInterval(poll, 10_000):null;
  if(timer){timer.unref();void poll();}
  return {poll,stop(){if(timer)clearInterval(timer);}};
}
