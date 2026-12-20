# WYRIX Discord bot — integration update

This directory is the recovered existing WYRIX bot from the 2026-12-16 integration bundle, updated in place. It is not a replacement Discord application.

## Safe release sequence

1. In Discloud, back up the existing application, its private environment and `wyrix.db` (including any SQLite WAL; make a consistent SQLite backup while stopped). Keep the same Discord application and server. Do not upload a new empty database.
2. In Cloudflare, confirm the active Worker routes, `BASE_URL` and D1 binding. Preserve the existing database. Apply existing migrations if not yet applied. No D1 schema migration is introduced by this release.
3. Set a random 64-character lowercase hex `SYNC_SECRET` privately in the Worker and bot. Use the same value. The legacy token-derived fallback is still supported but a separate secret is preferred. Rotate any previously exposed Discord token in the Developer Portal, then update it on both hosts. Never paste it into chat or the repository.
4. In Discloud use the private variables in `.env.example`; actual values stay on the host. Set `WYRIX_SITE=https://wyrixx.hinataxg0.workers.dev`. This Worker host was verified to display WYRIX. infinitysearch.org currently displays an unrelated service and is explicitly rejected by the origin pin. To use a different custom domain later, first verify ownership and Worker routing, then update the origin allowlist. Remove conflicting `WYRIX_LICENSE_URL` and `WYRIX_BOT_SERVICE_SECRET` values. The license and snapshot endpoints must share the same HTTPS origin.
5. Run Node 24, `npm ci`, `npm test`, and start with `npm start`. Package the contents of this directory, not the parent repository. Do not include node_modules, .env, SQLite files or logs. Preserve/restore the existing persistent database at `WYRIX_DB_PATH` (defaults to `wyrix.db`); on startup the bot adds the optional giveaway winner column and warning table without remapping existing rows.
6. Initially register commands in the configured guild (`COMMAND_SCOPE=guild`) and test using a sandbox channel and test accounts. Use `COMMAND_SCOPE=global` only if desired; handlers still restrict use to GUILD_ID. Existing unrelated slash commands are not bulk-deleted. If old global commands remain, review them manually instead of deleting unknown commands.
7. Check the bot logs and dashboard Last bot sync within 60 seconds. Test a ticket, warning, giveaway, license creation/redeem/revoke and a Roblox update. Do not use real moderation targets for smoke tests.

## Permissions

- Owner: exact OWNER_ID and OWNER_ROLE_ID, for licenses, scripts, HWID queue and alt manager.
- Star Mod and Staff: must have a configured role and the corresponding Discord permission for moderation and publishing panels. The bot's role must also outrank the target.
- Member: license redemption/status, tickets, giveaways, verification and AI (if configured).
- `/alt` is disabled by default for non-admin users at Discord's command visibility layer. Keep an explicit owner-only override in Server Settings → Integrations if the owner is not a guild administrator.
- Configure VERIFIED_ROLE_ID and WYRIX_LICENSE_ROLE_ID as dedicated roles with no server-wide privileges. Channel-level permissions can be assigned separately. A revoked license blocks new role claims; already assigned Discord roles must be removed as part of the revocation procedure if used for channel gating.
- Grant only required bot permissions and enable the Guild Members intent in the Discord Developer Portal for welcome notifications.

## Commands

`/ban`, `/kick`, `/timeout`, `/warn`, `/warnings`, `/clear`, `/ticket-panel`, `/verify-panel`, `/giveaway`, `/giveaway-end`, `/license`, `/license-panel`, `/wyrix-key create|list|revoke`, `/wyrix-license redeem|status`, `/download`, `/reset-hwid`, `/key-create`, `/key-check`, `/key-revoke`, `/owner`, `/script-add`, `/script-remove`, `/script-list`, `/hwid-requests`, `/hwid-close`, `/hwid-reset`, `/alt`, `/ai`.

Use `/license-panel` to publish a public customer panel; `/license` opens a private copy. Key results are ephemeral. The HWID button creates a request, not an automatic HWID reset.

The old optional local Express dashboard source is retained for reference but no longer started by the bot: it had its own disconnected license table. Cloudflare is the shared dashboard and license authority. Existing local license rows are not automatically converted; coordinate migration separately if needed. Roblox updates are universe-level, polled every 10 seconds, with backoff after rate limits. They do not identify which individual place changed within a universe.


## Discord channel access

The bot-side channel relay is disabled in this release. Keep `WYRIX_ENABLE_COMMUNITY_RELAY=false` and `WYRIX_COMMUNITY_GUILD_IDS` blank; stale channel IDs alone cannot start the relay. The desktop app uses user-authorized native Discord RPC for its channel workflow; no personal-account token or self-bot is used.


## Tests

`npm test` uses local in-memory SQLite and mock Discord/Roblox/Worker responses; no credentials or Discord server mutations are needed. Live Discloud, OAuth, Cloudflare D1, and actual roles still require smoke tests on the real hosts.

## Transitional local mode
If the Worker rejects credentials or legacy license claims still need migration, explicitly set WYRIX_LICENSE_MODE=local. This uses the existing SQLite licenses and license_claims tables without copying data or issuing new keys in D1. The old slash commands and customer panel continue to use that same store. Cloud-only commands and automatic synchronization are not started unless credentials are configured. Never switch the mode until the D1 migration has been verified; there is no automatic fallback to avoid divergent license records.


## Token rotation on Discloud

Update DISCORD_TOKEN under the application's Variables (not a global/project variable), save, then use Rebuild. A plain Restart may retain the old injected environment. Never include a live token in an upload ZIP. In the Discord Developer Portal, the Bot > Reset Token action creates a replacement credential; the OAuth client secret is not a bot token.

On login failure, the startup diagnostic reports whether the process token matches .env, whether formatting was normalized, whether the token identifies CLIENT_ID, and the Discord REST HTTP status. It never logs the token. HTTP 401 means the runtime credential was rejected; do not repeatedly restart or switch to an older token. Confirm the newly saved value has been applied before retrying. If Rebuild fails, inspect fresh logs and contact Discloud support if its deployment environment does not update.


### Explicit file mode when injected variables stay stale

If a saved Discloud application variable is still not applied after rebuild, use the existing private .env in the application file manager. Replace only DISCORD_TOKEN with a freshly reset bot token, and append WYRIX_TOKEN_SOURCE=file. Keep all other settings unchanged, save, and start the existing app. The startup log must say '.env (explicit file mode)'. No automatic fallback is attempted, even if Discord rejects the chosen credential. Once the hosting injection is repaired, remove WYRIX_TOKEN_SOURCE from .env and use the runtime variable again.

Set WYRIX_DASHBOARD_SYNC=true to enable automatic dashboard snapshots in local license mode independently of license migration. Confirm the configured Worker accepts the shared service credential first. The periodic job logs only HTTP status, never credentials.


## Shared license and private downloads

Set `WYRIX_LICENSE_MODE=cloud` on Discloud. The bot then uses the same Cloudflare Worker/D1 app-license store as the website and desktop app. `/wyrix-key create|list|revoke`, `/wyrix-license redeem|status`, `/download` and `/reset-hwid` use that shared service. Existing local SQLite keys are not copied automatically; preserve `wyrix.db` and plan a migration before switching a live local installation.

## Alt account password storage

Alt account passwords are encrypted at rest with AES-256-GCM. Set a private random 32-byte hex value in `ALT_ENCRYPTION_KEY` (64 lowercase hexadecimal characters) in Discloud. The `/alt` panel is ephemeral and owner-only; never place this key in GitHub or the upload ZIP. If the key is lost, stored passwords cannot be decrypted.

## Discord channel access

`WYRIX_COMMUNITY_GUILD_IDS` is blank in this release, so bot-side Discord channel relays are disabled by default. The desktop app's channel access remains through user-authorized native Discord RPC.
