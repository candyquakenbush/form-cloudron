#!/bin/bash
set -eu
cd /app/code
chown cloudron:cloudron /app/data
chmod 700 /app/data
if [ -f /app/data/config.json ]; then
  chown cloudron:cloudron /app/data/config.json
  chmod 600 /app/data/config.json
fi
exec /usr/local/bin/gosu cloudron:cloudron node boot.mjs
