#!/bin/sh
# Starts the worker on a server.
set -e
cd /app/backend
exec node --import tsx scripts/server-worker.ts
