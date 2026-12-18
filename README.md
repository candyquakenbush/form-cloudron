# Form for Cloudron

Form is a single-user diary for training, meals and progress. It includes a weekly planner, a sample gym routine, local chat history, offline logging and optional AI coaching. The web app works on a desktop or from a phone’s home screen.

This is a custom Cloudron package. It uses an app-specific access code. Anyone with that code shares the same diary. Install a separate instance for each person.

## Install

Use Cloudron 10 or later with the Cloudron CLI and a Docker registry accessible to the server. Run these commands in the source directory. Replace the example registry, image and domains with your own. Use an image tag unique to the build.

```sh
cloudron login my.example.org
docker login registry.example.org
IMAGE=registry.example.org/apps/form:0.1.0
docker build -t "$IMAGE" .
docker push "$IMAGE"
cloudron install --image "$IMAGE" --location form.example.org
```

Build for the server’s architecture. The Dockerfile uses Cloudron’s Node 24 base and runs the test suite before creating the source download. The server listens on port 3000. Cloudron provides the HTTPS origin and checks /healthz.

1. Open the app’s File Manager on Cloudron. Find the generated access code in `/app/data/config.json` under `FORM_ACCESS`. Keep it private.
2. If using Nextcloud, configure it before adding data. Restart the app after any configuration change.
3. Open Form and choose **Connect**. Enter the access code. Set targets or restore a trusted Form backup on one device. Wait for **Synced**.
4. On the second device, open the same URL and connect. On iPhone add the site to the Home Screen in Safari and open the icon before connecting.
5. Test with sample entries before importing real records. Check that edits reach the other device and survive a server restart. Export both copies before resolving conflicts. Form does not merge simultaneous edits.

To upgrade, back up first, build and push a new image tag, then run `cloudron update --app form.example.org --image "$IMAGE"` with the new tag.

## Storage and privacy

Form creates a random access code and a separate encryption key on first start. It stores the encrypted diary in `/app/data/form-v1.enc` by default. Cloudron administrators have access to the key, API credentials and records. Keep backups private. Changing FORM_ACCESS invalidates current sessions on restart. **Preserve FORM_KEY** or the encrypted diary will be unreadable.

The app stores a plaintext copy in the browser for offline access. Signing out leaves that copy in place. Use trusted devices and one active tab. Sync runs after edits and periodically while open. Storage limits apply. An exported JSON backup includes the conversation and is unencrypted. Never put backups or configuration in the source directory.

### Optional Nextcloud storage

Create an empty folder on Nextcloud 29 or later. Make a password-protected link with read, create and edit rights. Set all three fields in the configuration file.

- `NEXTCLOUD_URL` is the HTTPS installation base address, including any subdirectory.
- `SHARE_TOKEN` is the token after /s/ in the folder link.
- `SHARE_PASSWORD` is the separate password for that link.

Leave all three blank for local storage. Changing storage does not migrate data. Back up the Nextcloud file separately from Cloudron and retain the matching key.

### Optional services

- `HEVY_API_KEY` enables on-demand import of ten recent workouts.
- `OPENAI_API_KEY` enables paid coaching. Turn it on explicitly in Settings. Coaching requests send the message, any attached image and selected fitness records, notes and recent conversation to OpenAI. The hourly request limit is not a spending cap.
- Use **Add WOD** to paste a programme. There is no automatic gym login.

## Development

Use Node 24 and a POSIX shell. There are no third-party runtime packages. Run `npm test` to test the server, encrypted storage and simulated two-device sync. Run `./source.sh` to create the download. To test outside Cloudron set FORM_DATA_DIR to a new private directory outside the checkout, set FORM_ORIGIN to your HTTPS test origin and run `npm start` behind a reverse proxy preserving the Host header. Restrict direct access to the process. Use test data only.

## Licence

GNU Affero General Public License version 3 only (SPDX identifier AGPL-3.0-only). See [LICENSE](LICENSE). The software comes without warranty. The app offers the source of the installed version in Settings and at /source.tar.gz. When adding files, update source.sh and .dockerignore so that the archive includes all corresponding source and build instructions.
