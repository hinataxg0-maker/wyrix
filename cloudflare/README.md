# WYRIX V6 — existing Cloudflare Worker

This is the existing `wyrixx` Cloudflare Worker. Its root now serves the public **WYRIX Hub** landing page and the authenticated Discord operations dashboard. The public landing page and dashboard share the same Worker origin; signing in hides the public landing page and opens the existing role-gated workspace.

## Existing hosting

- WYRIX Hub + Discord operations dashboard: `https://wyrixx.hinataxg0.workers.dev`
- Public custom-domain loader: `https://WYRIX.online/loader` (requires the domain to be routed to the existing Netlify proxy or Worker).
- The separate Netlify creator portal remains available from the repository's root build; this Worker change does not remove it.
- This Worker keeps the existing D1 databases, bot role checks, OAuth session, desktop API and encrypted secrets. Do not create a replacement Worker or database.

## Worker routes

- `/`: public WYRIX Hub; after Discord sign-in, the existing management dashboard is shown.
- `/api/login` and `/api/callback`: existing Discord OAuth flow.
- `/api/me`, `/api/data`, `/api/logout`: existing authenticated dashboard APIs.
- `/loader`: stable public alias for the published `wyrixhub` script project.
- `/s/<slug>` and `/raw/<slug>.lua`: existing public script delivery routes.
- Existing desktop installer, release, moderation, server, script access and license routes remain in place.

The `/loader` alias only returns source when the `wyrixhub` project has a published version and its access mode is public. It uses the existing script records in D1; this change does not create or overwrite script source.

## Deployment

The existing Worker Build should use `cloudflare` as its build root and `npx wrangler deploy` as its deploy command. If builds are not connected to this GitHub repository, publish this directory to the existing Worker with Wrangler. Preserve the current Worker bindings and encrypted secrets, including `CLIENT_SECRET`, `DISCORD_TOKEN`, and `SYNC_SECRET`.

The Worker keeps the existing D1 bindings in `wrangler.toml`. This UI update does not change the D1 schema, reset sessions, rotate credentials, restart the Discloud bot or alter key records.

Register the existing production callback URL (`https://<production-host>/api/callback`) in Discord OAuth2 Redirects and keep `BASE_URL` set to the exact Worker origin used for sign-in.
