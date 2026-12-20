# WYRIX dashboard, Discord bot and desktop

The Cloudflare Worker provides the dashboard, desktop OAuth and a shared license store.
The Netlify creator portal remains a separate application and session.

## Cloudflare

Apply `migrations/0002_desktop_licenses.sql` to the existing DB binding before deploying.
The existing Cloudflare build is configured to apply migrations before deployment.
Keep CLIENT_ID, CLIENT_SECRET, DISCORD_TOKEN, GUILD_ID, OWNER_ID and role IDs configured.
The Discord OAuth redirect remains `https://wyrixx.hinataxg0.workers.dev/api/callback`.
Keep the owner ID and owner role assigned to the owner account.

The bot service uses a 64-character hexadecimal SYNC_SECRET when configured on both
hosts. Otherwise both sides derive a service credential from their existing bot token
using SHA-256 of `wyrix-sync-v1:` followed by the token. The bot token itself is
never transmitted to the Worker by the synchronization client. Both hosts must
use the same bot token in this fallback mode. Rotate exposed bot tokens in Discord
and update both hosts together.

## Existing Discord bot

Copy `wyrix-cloud.cjs`, `community.cjs` and `sync.cjs` alongside the
existing Discloud bot entry point. The exported `cloud.commands` now includes
the license commands plus `/wyrix-roles` and `/wyrix-watch`. Merge that array
into the bot's existing slash-command registration once, then deploy the
commands to Discord.

Pass the existing SQLite database into the interaction adapter and attach the
message listener after login:

```js
const cloud = require('./wyrix-cloud.cjs');
const sync = require('./sync.cjs');

// Include ...cloud.commands in the existing slash-command registration.
// Call this before any generic defer/reply handler:
client.on('interactionCreate', async interaction => {
  if (await cloud.handleInteraction(interaction, db)) return;
  // Keep the bot's existing interaction handlers below this line.
});

client.once('ready', () => {
  cloud.attachCommunity(client, db);
  sync.startDashboardSync(client, db);
});
```

The bot needs the Guilds and GuildMessages gateway intents. Message Content
Intent is not required: watched announcement messages are relayed by link,
without reading their text. Invite the bot into the destination community and
each source server. In the destination server it needs Manage Roles, and its
highest role must be above the five notification roles. The roles are created
as mentionable so the bot can ping only the selected role. In each source
channel it needs View Channel and Read Message History; in the destination
channel it needs View Channel and Send Messages.

Run `/wyrix-roles setup` in the destination server's self-roles channel.
Then run `/wyrix-watch add` in that same destination server for each source:
provide the source server ID, source channel ID, notification category and
destination channel. Use `/wyrix-watch list` to review routes and
`/wyrix-watch remove` to remove one. A post in a watched source channel is
relayed to the chosen destination channel and pings only that category role.

The supplied links resolve to:
- Destination/self-roles: server `857706252799574017`, channel `1517938418405871656`.
- Source 2: server `1549978190766674000`, channel `1550173355263533136`.
- Source 3: server `664957803210866691`, channel `771114594290237480`.

The third URL in the message had an invite URL appended to the channel URL;
the server and channel IDs above are the numeric IDs before that appended text.
The bot must actually be a member of all three servers. A bot token cannot
read a server or channel the bot has not joined or cannot view. Do not use a
personal-account token or self-bot.

The sync adapter expects the existing WYRIX SQLite tables tickets, scripts,
giveaways and audit. Missing tables are skipped with a warning. Set WYRIX_SITE
only if the Worker origin differs from the default. If using a custom secret,
set SYNC_SECRET to the same 64 hexadecimal characters in both hosts and remove
any conflicting WYRIX_BOT_SERVICE_SECRET from the bot configuration. Never
commit tokens or .env files. Back up the existing Discloud bot before merging
these changes.

## Desktop

Configure the app's license origin as `https://wyrixx.hinataxg0.workers.dev`.
The app checks the key, opens Discord in the browser, receives a one-time
loopback receipt and binds the key to the signed-in Discord account. A key
created in the dashboard or with /wyrix-key criar can be used in this flow.
On Windows, build the portable package with the existing Build-Portable.ps1
and an official Windows Electron ZIP. The source package does not contain a
prebuilt Windows executable.

## Validation

Run `node desktop.test.mjs` from the cloudflare directory with Node 24.
The test uses an in-memory SQLite database and simulated Discord responses.
Real Discord authorization, production D1 and Discloud connectivity require
verification on their respective hosts.
