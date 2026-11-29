# WYRIX V6 on Cloudflare Workers

Deploy this directory to the existing `wyrixx` Worker. Register
`https://<production-host>/api/callback` in Discord OAuth2 Redirects. Set
`BASE_URL` to the exact production origin in Worker settings, without a path.

Create or select the existing D1 database in the same Cloudflare account. Add
its production binding to `wrangler.toml` before enabling Git-based deploys:

```toml
[[d1_databases]]
binding = "DB"
database_name = "<existing D1 name>"
database_id = "<existing D1 ID>"
```

From this directory run `npx wrangler d1 migrations apply DB --remote` and
`npx wrangler deploy` with an authenticated Cloudflare session. For Workers
Builds, set the build root to `cloudflare` and use `npx wrangler deploy` as
the deploy command.

Set `CLIENT_SECRET` and `DISCORD_TOKEN` as encrypted Worker secrets. The
Worker uses the token to check guild roles. For an already configured Discloud
sync integration, set `SYNC_SECRET` to the value already provisioned on the
bot. Without that integration the workspace can sign in and will show that no
bot snapshot has arrived. The deployment does not require a bot restart.

Check that `/` serves the site, `/api/login` redirects to Discord, and an
authorized Discord account can complete the callback. Check that `/api/me`
returns 401 in a signed-out browser.
