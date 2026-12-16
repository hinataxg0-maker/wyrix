# WYRIX dashboard, Discord bot and desktop

The Cloudflare Worker provides the dashboard, desktop OAuth and shared D1 license store. The Netlify creator portal remains separate.

The existing Discord application source is now under [bot/](bot/) with the safe release guide [bot/README-DEPLOY.md](bot/README-DEPLOY.md). Use the existing Discloud application, not a new one. Back up its persistent SQLite database and private environment first.

Configure the same HTTPS Worker origin and private 64-character hex SYNC_SECRET on Discloud and Cloudflare. Keep CLIENT_ID, CLIENT_SECRET, DISCORD_TOKEN, GUILD_ID, OWNER_ID and role IDs configured in the Worker. Keep the existing OAuth redirect and D1 database; the migration 0002_desktop_licenses.sql must already have been applied for desktop licenses. Do not change the frontend assets. Never commit real secrets. Rotate any bot token previously exposed.

The legacy token-derived service credential remains supported when no explicit secret exists. Configure WYRIX_SITE or WYRIX_LICENSE_URL on the bot to the pinned verified Worker origin https://wyrixx.hinataxg0.workers.dev, not two different origins. infinitysearch.org displayed an unrelated service on 2026-12-16 and must not receive bot credentials or snapshots. Update the allowlist only after verifying a new WYRIX custom domain. WYRIX_BOT_SERVICE_SECRET is an alias for SYNC_SECRET on the bot only.

The adapter files under integrations/discord/ are kept for existing external bot installations; copy all three together. The recovered bot already has these adapters wired in. `/wyrix-key create` replaces the Portuguese subcommand spelling; existing license records remain unchanged. The compatibility commands /key-create, /key-check, /key-revoke are preserved.

Desktop uses the same Worker origin, shared key storage and Discord OAuth. No desktop source or UI changes are included in this update.

## Validation
- `cd bot && npm ci && npm test`
- `cd cloudflare && node --test desktop.test.mjs snapshot.test.mjs`
- For live release checks follow the bot deployment guide. Test production only with authorized test accounts and without modifying live moderation targets.
