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

Copy `wyrix-cloud.cjs` and `sync.cjs` alongside the bot entry point. Add the exported
command definitions to the bot's existing command list, and call
`handleInteraction` before the bot defers or replies to an interaction.
Start synchronization after the client is ready:

```js
import cloud from './wyrix-cloud.cjs';
import sync from './sync.cjs';
// Add ...cloud.commands to the existing command list once.
// At the start of the existing interaction handler:
// if (await cloud.handleInteraction(interaction)) return;
// In the existing ready handler:
// sync.startDashboardSync(client, db);
```

The sync adapter expects the existing WYRIX SQLite tables tickets, scripts,
giveaways and audit. Missing tables are skipped with a warning. Set WYRIX_SITE
only if the Worker origin differs from the default. If using a custom secret,
set SYNC_SECRET to the same 64 hexadecimal characters in both hosts and remove
any conflicting WYRIX_BOT_SERVICE_SECRET from the bot configuration. Never commit
tokens or .env files. Back up the existing Discloud bot before merging these changes.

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
