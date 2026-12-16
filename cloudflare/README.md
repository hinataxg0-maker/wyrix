# WYRIX V6 — existing Cloudflare Worker

This is the Discord operations dashboard for the existing `wyrixx` Worker. It remains separate from the public creator portal hosted on Netlify; a portal link connects the two interfaces without changing the bot's role checks or D1 schema.

The existing Worker Build should use `cloudflare` as its build root and `npx wrangler deploy` as its deploy command. If builds are not connected to the GitHub repository, publish this directory to the existing Worker with Wrangler. Do not create a replacement Worker or database.

Register the existing production callback URL (`https://<production-host>/api/callback`) in Discord OAuth2 Redirects and keep `BASE_URL` set to the exact Worker origin. Preserve the current D1 binding and encrypted Worker secrets: `CLIENT_SECRET`, `DISCORD_TOKEN`, and `SYNC_SECRET`. The bot sync integration uses the already provisioned `SYNC_SECRET`; this site change does not restart or replace the bot on Discloud.

The UI uses `/api/login`, `/api/callback`, `/api/me`, `/api/data`, and `/api/logout`. `/api/me` returns the existing authorized role and the Netlify creator portal URL. The role-gated data endpoints and current D1 schema remain unchanged.
