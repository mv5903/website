#!/bin/bash
# Push to GitHub, then copy the site to the webroot (bind-mounted into CT 106 on
# Proxmox). Only committed work deploys, so GitHub and the live site stay equal.
set -euo pipefail
cd "$(dirname "$0")"
HOST="${HOST:-root@10.10.0.2}"
ROOT=/mnt/vmstorage/Server/mattvandenberg.com
[ -z "$(git status --porcelain)" ] || { echo "Commit your changes first."; git status --short; exit 1; }
git push
STAMP=$(git log -1 --format=%h)          # cache-busting version
DATE=$(git log -1 --format=%cs)          # shown as "Updated" on the first screen
put() { ssh "$HOST" "mkdir -p \"\$(dirname '$ROOT/$1')\" && cat > '$ROOT/$1'"; }
for f in icons/*.webp world.js; do put "$f" < "$f"; done
sed "s/DEPLOY_STAMP/$STAMP/g; s/DEPLOY_DATE/$DATE/g" index.html | put index.html   # last, it switches versions
echo "live: $STAMP ($DATE)"
