# WYRIX V6 — Cloudflare Worker and WYRIX Hub

The existing `wyrixx` Worker serves the public WYRIX Hub and its authenticated Discord operations dashboard.

## Public addresses

- Primary website: `https://WYRIX.online/`
- Stable loader: `https://WYRIX.online/loader`
- Compatibility hostname: `https://wyrixx.hinataxg0.workers.dev/`

Cloudflare attaches `wyrix.online` to this existing Worker as a Custom Domain. The Wrangler configuration explicitly sets `workers_dev = true` so the compatibility hostname `wyrixx.hinataxg0.workers.dev` stays enabled alongside the custom domain; without this setting, adding a `routes` entry can disable the `workers.dev` route on deploy. Keep both hostnames while repairing the custom-domain certificate/DNS.

## Worker routes

- `/`: public WYRIX Hub; after Discord sign-in, the existing role-gated management dashboard is shown.
- `/api/login` and `/api/callback`: Discord OAuth on the same hostname the user opened.
- `/api/me`, `/api/data`, `/api/logout`: authenticated dashboard APIs.
- `/loader`: stable public alias for the published `wyrixhub` script project.
- `/s/<slug>` and `/raw/<slug>.lua`: existing public script delivery routes.
- Existing desktop installer, release, moderation, server, script access and license routes remain in place.

The Worker allows only these exact origins: `https://wyrix.online`, the existing `https://wyrixx.hinataxg0.workers.dev`, and the exact origin in `BASE_URL` if configured. OAuth callback URLs are generated from the same allowed origin used to start login. This keeps old desktop traffic working while new website visits use the custom domain.

## Discord OAuth2 configuration

In the Discord Developer Portal, keep the existing redirect URI and add this additional redirect URI:

`https://wyrix.online/api/callback`

The existing `workers.dev` callback should remain registered for older clients and active links.

## Loader requirements

The `/loader` alias only returns source when the `wyrixhub` project has a published version and its access mode is public. It uses the existing script records in D1 and does not create or overwrite script source.

## Deployment

The existing Worker Build should use `cloudflare` as its build root and `npx wrangler deploy` as its deploy command. The Wrangler config now declares `wyrix.online` as a Custom Domain for the existing `wyrixx` Worker. Cloudflare must have an active `wyrix.online` zone in this account. Custom Domain setup creates the DNS record and TLS certificate; a hostname with an existing conflicting DNS record or a zone outside this Cloudflare account must be reconciled first.

Preserve the current Worker bindings and encrypted secrets, including `CLIENT_SECRET`, `DISCORD_TOKEN`, and `SYNC_SECRET`. This domain change does not create a replacement Worker or database, change D1 schema, reset sessions, rotate credentials, restart the Discloud bot or alter key records.


## Desktop release packages

The Owner → Releases panel accepts a Windows executable (`.exe`, MZ signature) or a portable Windows archive (`.zip`, PK\x03\x04 signature). Uploads are chunked and SHA-256 verified before they can be published. The WYRIX 0.8.2 portable ZIP contains `WYRIX.exe`; customers must extract the complete archive before launching the app. The existing 150 MiB upload limit is sufficient for the supplied 114.5 MB portable ZIP, but not for its 188.9 MB unpacked executable. Keep the existing 0.7.1 fallback until the new release is verified in production.


## Private desktop release deployment

The Cloudflare production branch is `fix/private-desktop-release-082` while the public website is suspended. Keep the existing D1 database and Discord credentials; do not deploy public static assets. The Owner-only release console is available at `/owner/releases` after Discord authentication.
