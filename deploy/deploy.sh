#!/usr/bin/env bash
# Builds the app and deploys it to Railway as static files behind Caddy (deploy/Dockerfile, deploy/Caddyfile).
# The proving keys (contracts/src/managed/vault/keys, ~30 MB) are not in git, so the build runs here, after
# `npm run compile`, and Railway receives only the finished dist/. Run from anywhere:
#
#     deploy/deploy.sh            # deploys to the Railway project linked to deploy/, service "web"
set -euo pipefail
cd "$(dirname "$0")/.."
if [ ! -d contracts/src/managed/vault/keys ]; then
  echo "No proving keys in contracts/src/managed/vault/keys: run 'npm run compile' first." >&2
  exit 1
fi
npm run build
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
cp deploy/Dockerfile deploy/Caddyfile "$stage/"
cp -r app/dist "$stage/dist"
cd deploy
railway up "$stage" --path-as-root --service "${RAILWAY_SERVICE:-web}" --ci
