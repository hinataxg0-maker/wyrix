# WYRIX — portal and control panels

WYRIX keeps the public creator portal on Netlify and the Discord bot control center on the existing Cloudflare Worker. The public portal is Portuguese and includes a script catalog, Discord sign-in, owner tools, service-scoped licenses, published hubs, audit entries and live runtime sessions.

## Existing hosting

- Public site and serverless functions: `https://startling-hummingbird-797153.netlify.app`
- Discord operations dashboard: `https://wyrixx.hinataxg0.workers.dev`
- Netlify deploys from the connected GitHub repository. Keep its existing environment variables and Blobs storage configured; secrets belong only in the hosting dashboard.
- Cloudflare deploys from the `cloudflare/` build root with `npx wrangler deploy` when the existing Workers Build is connected to this repository. The Worker keeps its existing D1 database and encrypted secrets.

## Netlify configuration

Keep the existing Discord OAuth settings in Netlify and register the exact callback URL already used by the deployment. The owner workspace uses the existing Discord session and owner ID check. `@netlify/blobs` stores the workspace records; do not replace or clear the `wyrix-owner-v1` store during deployment.

Functions:

- `owner-workspace`: owner management, license redemption, metadata, and authorized downloads.
- `script-runtime`: licensed load requests plus heartbeat/close events for session tracking.
- `public-hub`: safe public catalog at `/hub/<slug>`; it shows published script names and descriptions, not source code.

The runtime endpoint currently delivers source to a valid licensed client. This is a license gate and delivery flow, not a proprietary VM or a guarantee that client code cannot be copied. Work.ink, Linkvertise, anti-bypass, HWID binding, and automated payment-provider verification are not implemented; provider/integration records are configuration notes until a provider API is built and credentials are configured server-side.

## Cloudflare Worker

The `wyrixx` Worker retains Discord OAuth, guild-role authorization, bot snapshot display, and the existing D1 schema. Its portal link opens the Netlify creator workspace. Keep `CLIENT_SECRET`, `DISCORD_TOKEN`, and `SYNC_SECRET` encrypted in Worker settings; keep the bot token in the existing Discloud private variables. Do not put secrets in GitHub or client-side code.

See [`cloudflare/README.md`](cloudflare/README.md) for the existing Worker deployment and D1 binding setup.
