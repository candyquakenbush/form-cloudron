# Tits on Cloudflare

This deployment runs independently of Cloudron. One Worker serves the app and one SQLite-backed Durable Object stores its encrypted diary and WodBoard feed. It works on the Workers Free plan within its limits. AI and any external subscriptions are separate. There is no need to provision D1, R2 or a Docker registry.

## One-time setup

1. Sign in at [Cloudflare](https://dash.cloudflare.com/) and open Workers & Pages. Create a **Worker** using GitHub. Allow access to this repository only. Choose the production branch `main`, the repository root and the Worker name `tits` to match `wrangler.jsonc`. If prompted, choose a workers.dev subdomain.
2. Use **npm run verify:cloudflare** as the build command and **npx --yes wrangler@4.177.0 deploy** as the deploy command. Use Node 24. Turn off builds for other branches. Keep production deployments limited to trusted commits. Code deployed to this Worker can read the secrets and diary.
3. Deploy. The first deployment serves the empty interface. The sign-in and diary services stay locked until you add two runtime secrets. If the dashboard asks you to pay or add a paid resource, stop and check that Workers Free and the supplied SQLite migration are selected.
4. In the deployed Worker's **Settings → Variables and Secrets**, add the following two values as **Secret**. These are runtime settings, separate from build variables. Generate two different random values in your password manager. On a Mac you can also run `openssl rand -hex 32` twice in your own Terminal. Save each value in your password manager. Never put either value in Git, build logs or chat.

| Secret | Purpose |
| --- | --- |
| FORM_ACCESS | Use the first random value as your sign-in code. Changing it signs devices out and invalidates extension pairing. |
| FORM_KEY | Use the second random value, exactly 64 hexadecimal characters. Keep it unchanged. Without it the stored diary cannot be decrypted. |

5. Save and deploy the settings. Open the production HTTPS address. The `/healthz` path checks that the binding and required settings are present. Choose **Connect** on the main page and enter FORM_ACCESS. Keep FORM_KEY private. A blank diary shows **Import records**.
6. Optionally add HEVY_API_KEY and OPENROUTER_API_KEY as runtime secrets and OPENROUTER_MODEL as a text variable with the exact model ID. Set OPENROUTER_IMAGES to true only for a model that accepts photos. Restart the page and choose the AI provider in Settings. Existing keys on a Cloudron server do not transfer. Other supported providers are listed in README.md.

## Transfer and verify

- On the old site, sync first, then export your most recent backup from Settings. The exported JSON contains private records in plain text. Keep it out of Git. If the old diary is empty, use your existing private backup or set your targets.
- On the new site, only import into an empty diary. Check your goals, latest workout and notes. Wait for **Synced**. On a second device connect using the same production URL and access code. Let it download the records. Do not import a second time.
- On iPhone, add the new address to the Home Screen from Safari and connect inside the installed app. Keep the old site and a backup until you have checked both devices. The two sites do not share data. After switching, log on the new site only.
- The automatic WodBoard feed uses a separate store. Pair the optional extension with the new site to refill it. It still requires a signed-in Chrome session. This deployment does not schedule a browser login.
- The Cloudflare deployment does not need a Nextcloud connection. It encrypts the diary on the server before storage. The Worker can read it while running. Browser copies are local and unencrypted. Make periodic exports and keep them private.

## Updates

Cloudflare Workers Builds runs the checks and deploys changes pushed to the connected production branch. Verify a successful build in Deployments. Keep the Worker name, Diary class, migration history, FORM_KEY and production address stable. Never delete the Durable Object namespace to fix a deployment error. Roll back code if needed and keep independent backups. Cloudflare usage limits apply, including CPU time for large diaries and images. Check the dashboard if requests start failing.

For a local check with Node 24, run `npm run verify:cloudflare` then `npx --yes wrangler@4.177.0 deploy --dry-run`. The local test uses a separate namespace with dummy credentials. The production build publishes only the seven files listed in cloud-build.sh, including the AGPL source archive made from the explicit list in source.sh.

[Worker Git integration](https://developers.cloudflare.com/workers/ci-cd/builds/) · [Runtime secrets](https://developers.cloudflare.com/workers/configuration/secrets/) · [Durable Object pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/)
