# Tits

For a personal deployment with automatic GitHub updates, see [Cloudflare setup](CLOUDFLARE.md). The Cloudron installation below remains supported.

Tits is a single-user diary for training, meals and progress. It includes a weekly planner, a sample gym routine, local chat history, offline logging and optional AI coaching. The web app works on a desktop or from a phone’s home screen.

This is a custom Cloudron package. It uses an app-specific access code. Anyone with that code shares the same diary. Install a separate instance for each person.

## Install

Use Cloudron 10 or later with the Cloudron CLI and a Docker registry accessible to the server. Run these commands in the source directory. Replace the example registry, image and domains with your own. Use an image tag unique to the build.

```sh
cloudron login my.example.org
docker login registry.example.org
IMAGE=registry.example.org/apps/form:0.5.0
docker build -t "$IMAGE" .
docker push "$IMAGE"
cloudron install --image "$IMAGE" --location form.example.org
```

Build for the server’s architecture. The Dockerfile uses Cloudron’s Node 24 base and runs the test suite before creating the source download. The server listens on port 3000. Cloudron provides the HTTPS origin and checks /healthz.

1. Open the app’s File Manager on Cloudron. Find the generated access code in `/app/data/config.json` under `FORM_ACCESS`. Keep it private.
2. If using Nextcloud, configure it before adding data. Restart the app after any configuration change.
3. Open Tits and choose **Connect**. Enter the access code. Set targets or restore a trusted backup on one device. Wait for **Synced**.
4. On the second device, open the same URL and connect. On iPhone add the site to the Home Screen in Safari and open the icon before connecting.
5. Test with sample entries before importing real records. Check that edits reach the other device and survive a server restart. Export both copies before resolving conflicts. Tits does not merge simultaneous edits.

To upgrade, back up first, build and push a new image tag, then run `cloudron update --app form.example.org --image "$IMAGE"` with the new tag.

## Storage and privacy

Tits creates a random access code and a separate encryption key on first start. It stores the encrypted diary in `/app/data/form-v1.enc` by default. Cloudron administrators have access to the key, API credentials and records. Keep backups private. Changing FORM_ACCESS invalidates current sessions on restart. **Preserve FORM_KEY** or the encrypted diary will be unreadable.

The app stores a plaintext copy in the browser for offline access. Signing out leaves that copy in place. Use trusted devices and one active tab. Sync runs after edits and periodically while open. Storage limits apply. An exported JSON backup includes the conversation and is unencrypted. Never put backups or configuration in the source directory.

### Optional Nextcloud storage

Create an empty folder on Nextcloud 29 or later. Make a password-protected link with read, create and edit rights. Set all three fields in the configuration file.

- `NEXTCLOUD_URL` is the HTTPS installation base address, including any subdirectory.
- `SHARE_TOKEN` is the token after /s/ in the folder link.
- `SHARE_PASSWORD` is the separate password for that link.

Leave all three blank for local storage. Changing storage does not migrate data. Back up the Nextcloud file separately from Cloudron and retain the matching key.

### Optional services

- `HEVY_API_KEY` enables on-demand import of ten recent workouts.
- Use **Add WOD** to paste a programme. There is no automatic gym login.

## AI providers

In Cloudron File Manager edit `/app/data/config.json` and restart Tits. Keep existing settings, especially FORM_ACCESS and FORM_KEY. Add only the new fields you use. If you only use OpenRouter, omit OPENAI_API_KEY or leave it empty. Existing OpenAI installations work without changes.

| Service | Server settings | Model if omitted |
| --- | --- | --- |
| OpenAI Responses | OPENAI_API_KEY, OPENAI_MODEL | gpt-5.4-mini |
| Anthropic Claude | ANTHROPIC_API_KEY, ANTHROPIC_MODEL | claude-haiku-5-5 |
| Google Gemini | GEMINI_API_KEY, GEMINI_MODEL | gemini-3.8-flash |
| OpenRouter | OPENROUTER_API_KEY, OPENROUTER_MODEL | Required, use a provider/model ID |
| Other Chat Completions API | COMPATIBLE_URL, COMPATIBLE_API_KEY, COMPATIBLE_MODEL | Required |

### OpenRouter only

Add these fields to the existing configuration object. Replace the placeholders privately with an OpenRouter key and the exact model ID from [OpenRouter](https://openrouter.ai/models). Use an image-capable model for photos and WurQ screenshots. For text-only use, set OPENROUTER_IMAGES to false.

```json
{
  "OPENROUTER_API_KEY": "<your OpenRouter key>",
  "OPENROUTER_MODEL": "<provider/model>",
  "OPENROUTER_IMAGES": true
}
```

Keep the other existing settings. Never commit your configuration file or paste a key into chat. Restart Tits and refresh the app.

Choose **Connect** and then **Settings → AI coaching**. Select a service, review the model and confirm. Only configured providers appear. The selection lasts until you turn it off, disconnect or reload. Switching clears any pending photo. Local logging works without an AI service.

- Use a model with image support for meals and screenshots. OpenRouter and custom endpoints default to text only. Set `OPENROUTER_IMAGES` or `COMPATIBLE_IMAGES` to true for a vision model.
- For a compatible service, use the full HTTPS endpoint, for example `https://ai.example.org/v1/chat/completions`. It must support bearer authentication, system messages, max_tokens and JSON replies. Use a dedicated key for that host. Redirects are blocked.
- Each request shares the message, any attached photo, selected records, recent conversation and active memory with the selected provider. This can include information from previous providers. OpenRouter may forward data to other model hosts. Review the service’s data policy and billing first.
- For optional fallback routing set `OPENROUTER_MODEL` to `qwen/qwen3.7-flash+google/gemini-2.5-flash-lite`. OpenRouter can forward the same request (including records and photos) to Google if Qwen fails. Both models may incur charges. A single model ID disables this route. Invalid replies do not trigger another app request. This route calculates estimates from ingredients using 4 kcal/g for protein and carbs and 9 kcal/g for fat, preferring supplied calories. Review estimates before saving. Photos are limited to 1024 pixels on the longest edge. Errors leave entries unsaved. The server allows 30 coaching requests per hour across providers. This is not a spending cap. Tests use simulated services. Check account access and chosen model availability before using real records.

## Development

Use Node 24 and a POSIX shell. There are no third-party runtime packages. Run `npm test` to test the server, encrypted storage and simulated two-device sync. Run `./source.sh` to create the download. To test outside Cloudron set FORM_DATA_DIR to a new private directory outside the checkout, set FORM_ORIGIN to your HTTPS test origin and run `npm start` behind a reverse proxy preserving the Host header. Restrict direct access to the process. Use test data only.

## Licence

GNU Affero General Public License version 3 only (SPDX identifier AGPL-3.0-only). See [LICENSE](LICENSE). The software comes without warranty. The app offers the source of the installed version in Settings and at /source.tar.gz. When adding files, update source.sh and .dockerignore so that the archive includes all corresponding source and build instructions.

## Automatic WodBoard programming

1. Install or update the Cloudron app to 0.3.0 or later. No extra server settings are needed.
2. In a desktop Chrome profile, sign in to https://www.wodboard.com/programming. Check which class appears when you open a fresh programming tab. The reader expects the UK date picker and one default class.
3. Keep the extension folder on that computer. In chrome://extensions enable Developer mode, choose **Load unpacked** and select the folder containing manifest.json.
4. Sign in to Tits in the same Chrome profile. Open the Tits · WodBoard extension from the Extensions menu. Verify the displayed Tits address and enter the class label exactly as shown on WodBoard. Choose **Pair and import** and grant access to your Tits site.
5. Check the extension status and compare the first week with WodBoard. Tits shows the latest successful upload under **Settings & data**. Each connected device checks when opened and every two minutes while visible.

The extension opens a background programming tab and uses the calendar. Leave the tab in the background. Sunday targets the coming Monday to Sunday in UK time. Other days target the current week. Chrome checks whether an import is due every half hour and at startup. A full week is refreshed after four hours on Sunday or 24 hours otherwise. Partial weeks retry after one hour on Sunday or four hours otherwise. Failures retry after an hour. A sleeping computer catches up after waking. If Chrome is closed, reopen it. An exclamation mark means check the extension, sign back in if needed and choose **Check now**. Changes to the WodBoard page may require a reader update.

Only dates, class labels and workout text are sent to Tits. No booking or result changes are made. Missing days preserve earlier uploads, so check cancellations directly. Manual entries take priority. The recent feed is encrypted separately in /app/data/wodboard.enc even when using Nextcloud. Uploads prune days older than four weeks. Each device caches the feed locally outside diary exports. Programme text can be included in coaching requests when you use AI.

Chrome stores a write-only key locally. **Disconnect** stops checks and clears the extension settings. To invalidate a lost key, change the Tits access code and restart Tits, then pair again. This also signs out existing sessions.

## Weekly sets

Open **Weekly sets** from the overview, Progress or the phone chat, or type **weekly sets**. The selected week runs Sunday to Saturday. Diary shows Neon Programming with guidance for each class. Tap a workout for the reason and full text. Starting ranges are defined in the muscles list in public/index.html. They apply to every week, including historical weeks, until changed. Review the starting ranges after the first 8–12 weeks of 2027.

**Refresh Hevy** fetches the latest ten workouts when Hevy is configured. The app keeps older imported sessions. Warm-ups and sets without positive reps are excluded from new Hevy imports. In the training log, use one movement per line or separate them with commas, for example “Bench press 3 × 8, lateral raises 2 × 15”. Review the proposed daily totals after logging. Complex workout descriptions, effort and variations in technique need your judgement. A WOD alone never adds sets.

Each recognised exercise has one primary group. Kipping and butterfly pull-ups flag pulling workload and add no automatic direct sets. For each day and muscle, the higher of Hevy and completed notes is used. WurQ attaches by date as performance context whenever a training log or Hevy workout exists. Only a standalone WurQ result can suggest explicit working sets. One WurQ summary is kept per date. For an explicitly separate workout, start a new line in the same note with `Separate session:` followed by the completed exercises. These sets are added after resolving overlapping sources. Keep corrections and supplements before that line. If sources overlap ambiguously, review the combined count. An override replaces the whole day's total for that muscle until cleared. Empty fields keep automatic counting. Manual corrections are saved with the diary. Normal server sync requires the diary to have nutrition targets set. Weekly summaries are included in coaching requests when AI is enabled.

Turn on **Auto-refresh** in Weekly sets to check Hevy on this device when the app opens or returns to the foreground. This requires an active, synced diary, configured Hevy access and no open editor. Automatic attempts are at least 15 minutes apart. Use the manual button for an immediate check.
