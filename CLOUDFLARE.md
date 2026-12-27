# Tits on Cloudflare

This deployment runs independently of Cloudron. One Worker serves the app and one SQLite-backed Durable Object stores its encrypted diary and WodBoard feed. It works on the Workers Free plan within its limits. AI and any external subscriptions are separate. There is no need to provision D1, R2 or a Docker registry.

## One-time setup

1. Sign in at [Cloudflare](https://dash.cloudflare.com/) and open Workers & Pages. Create a **Worker** using GitHub. Allow access to this repository only. Choose the production branch `main`, the repository root and the Worker name `tits` to match `wrangler.jsonc`. If prompted, choose a workers.dev subdomain.
2. Use **npm run verify:cloudflare** as the build command and **npx --yes wrangler@4.177.0 deploy** as the deploy command. Use Node 24. Turn off builds for other branches. Keep production deployments limited to trusted commits. Code deployed to this Worker can read the secrets and diary.
3. Deploy. Open the production HTTPS address with `/#setup` on a trusted device. The app displays a browser fingerprint. Use only the fingerprint shown on your own device. It identifies a random setup cookie that expires after 24 hours.
4. In the Worker’s Settings → Runtime variables and secrets, add a production text variable called `FORM_OWNER` with that fingerprint. Deploy and refresh the same browser. Choose and confirm a unique password of at least 15 characters. Save it in a password manager. There is no password reset. Once setup succeeds you can remove FORM_OWNER. Changing it cannot reopen setup.
5. The browser derives the login credential using PBKDF2-SHA256 with 600,000 iterations and an installation salt. Treat the derived credential like a password. The server stores its verifier, a random session signing key and a random diary encryption key in the same Durable Object as the encrypted diary. Anyone with full storage or Worker access can read the records. This does not provide end-to-end encryption. Keep independent private exports. On another device choose Connect and use the same password.
   Existing installations with FORM_ACCESS and FORM_KEY still use both original secrets. Keep them unchanged. Do not mix the two modes. Setup refuses to replace an existing diary or feed. The /healthz endpoint reports readiness after setup.
6. Optionally add HEVY_API_KEY and OPENROUTER_API_KEY as runtime secrets and OPENROUTER_MODEL as a text variable with the exact model ID. Set OPENROUTER_IMAGES to true only for a model that accepts photos. Restart the page and choose the AI provider in Settings. Existing keys on a Cloudron server do not transfer. Other supported providers are listed in README.md.

## Transfer and verify

- On the old site, sync first, then export your most recent backup from Settings. The exported JSON contains private records in plain text. Keep it out of Git. If the old diary is empty, use your existing private backup or set your targets.
- On the new site, only import into an empty diary. Check your goals, latest workout and notes. Wait for **Synced**. On a second device connect using the same production URL and password. Let it download the records. Do not import a second time.
- On iPhone, add the new address to the Home Screen from Safari and connect inside the installed app. Keep the old site and a backup until you have checked both devices. The two sites do not share data. After switching, log on the new site only.
- The automatic WodBoard feed uses a separate store. Pair the optional extension with the new site to refill it. It still requires a signed-in Chrome session. This deployment does not schedule a browser login.
- The Cloudflare deployment does not need a Nextcloud connection. It encrypts the diary on the server before storage. The Worker can read it while running. Browser copies are local and unencrypted. Make periodic exports and keep them private.

## Updates

Cloudflare Workers Builds runs the checks and deploys changes pushed to the connected production branch. Verify a successful build in Deployments. Keep the Worker name, Diary class, migration history, owner record and production address stable. Never delete the Durable Object namespace to fix a deployment error. Roll back code if needed and keep independent backups. Cloudflare usage limits apply, including CPU time for large diaries and images. Check the dashboard if requests start failing.

For a local check with Node 24, run `npm run verify:cloudflare` then `npx --yes wrangler@4.177.0 deploy --dry-run`. The local test uses a separate namespace with dummy credentials. The production build publishes only the seven files listed in cloud-build.sh, including the AGPL source archive made from the explicit list in source.sh.

[Worker Git integration](https://developers.cloudflare.com/workers/ci-cd/builds/) · [Runtime secrets](https://developers.cloudflare.com/workers/configuration/secrets/) · [Durable Object pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/)

### Dashboard and data flow

The Cloudflare home page reads one authenticated, read-only dashboard projection.
It keeps the selected day and week in memory. Opening another tab within the
dashboard needs no extra request. ChatGPT talks directly to the diary through
the linked plugin. The compact read omits exercise details and full programming.
The interactive view can still request both.

Use **Manage diary** for sign-in, backups, imports, corrections, ChatGPT permissions
and the older editor. Existing unsent local edits open there automatically.
Keep the home page sync indicator for the Mac importer. Automatic Hevy refresh
uses the existing per-device preference and only writes if the workout list
changes. It is separate from the dashboard request.

The server checks stored revisions before reusing a decoded read-only snapshot.
Edits always use a separate copy and the existing transaction checks. No storage
migration or change of encryption keys is required.

### Weekly plans

A coaching link can read agreed plans. In ChatGPT settings, enable weekly
planning separately to allow edits. Disconnecting or switching off coaching
revokes editing. Pausing memory hides plans and blocks changes.

Read weekly_plan for the selected London date. Use change_plan only after
agreement, with the returned revision and stable activity IDs. Save merges
fields, remove lists IDs, and archive and restore affect one Sunday week.
A programme change is flagged until explicitly reviewed. Plan entries never
enter session, nutrition or set calculations. Provisional suggestions run
at read time and are never stored.

For the reconciled account use completed in each training date. Original
imports and notes remain available through training_history. Weight means
use measured seven-day blocks with equal weight per sampled block.

### Optional Hevy notifications

With HEVY_API_KEY already set, sign in at /manage/#hevy. Create a token
and copy the displayed webhook URL and token to your personal Hevy developer
settings. Use the auth token field, never a URL parameter. Do not use your
API key as the webhook token. If another integration occupies the webhook
slot, check before replacing it. Replacing or disabling the token in Tits
invalidates the old one. Remove the subscription in Hevy when disconnecting.

Each authorised POST wakes the diary's Durable Object. Its alarm fetches the
latest ten workouts from Hevy using the existing server key. Notification
bodies are ignored. Repeated deliveries merge by workout ID. This does not
purge deleted workouts or reconcile edits outside that window. Return to
/manage/#hevy to check the last refresh. The Mac nightly check and dashboard
refresh remain independent.
