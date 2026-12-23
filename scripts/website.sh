#!/bin/sh
# Starts the website on a server.
set -e
cd /app/backend
node ../node_modules/tsx/dist/cli.mjs scripts/before-website.ts
cd /app/frontend
exec node ../node_modules/next/dist/bin/next start -H 0.0.0.0 -p "$PORT"
