#!/bin/sh
set -eu
cd "$(dirname "$0")"
sh source.sh
mkdir -p .worker-assets
cp public/index.html public/sw.js public/icon.svg public/app.webmanifest logo.png LICENSE source.tar.gz .worker-assets/
