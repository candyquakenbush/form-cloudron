#!/bin/sh
set -eu
cd "$(dirname "$0")"
COPYFILE_DISABLE=1 tar -czf source.tar.gz .dockerignore .gitignore CloudronManifest.json Dockerfile logo.png LICENSE README.md POSTINSTALL.md DESCRIPTION.md CHANGELOG package.json start.sh source.sh api.mjs providers.mjs providers-test.mjs boot.mjs start.mjs hevy.mjs nextcloud.mjs test.mjs client-test.mjs server-test.mjs local-test.mjs public/index.html public/dashboard.html public/icon.svg public/sw.js public/app.webmanifest wodboard-test.mjs extension/manifest.json extension/week.mjs extension/worker.js extension/popup.html extension/popup.js app.mjs overview.mjs overview-test.mjs session-test.mjs seal.mjs worker.mjs edge.mjs edge-test.mjs wrangler.jsonc cloud-build.sh CLOUDFLARE.md worker-test.mjs test-worker.jsonc .node-version .nvmrc
