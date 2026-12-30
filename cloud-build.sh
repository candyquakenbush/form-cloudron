#!/bin/sh
set -eu
cd "$(dirname "$0")"
sh source.sh
mkdir -p .worker-assets/manage .worker-assets/log .worker-assets/chat
cp public/chat/app.webmanifest .worker-assets/chat/
sed -e 's|href="/app.webmanifest"|href="/chat/app.webmanifest"|' \
    -e 's|name="apple-mobile-web-app-title" content="Tits"|name="apple-mobile-web-app-title" content="Tits Chat"|' public/index.html > .worker-assets/chat/index.html
cp public/log/index.html public/log/app.webmanifest .worker-assets/log/
# Keep source readable. The shell has no indentation-sensitive literals.
sed 's/^[[:space:]]*//' public/dashboard.html > .worker-assets/index.html
cp public/index.html .worker-assets/manage/index.html
cp public/sw.js public/icon.svg public/app.webmanifest logo.png LICENSE source.tar.gz .worker-assets/
