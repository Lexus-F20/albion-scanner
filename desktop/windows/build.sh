#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
version=0.1.61
repo=https://github.com/ao-data/albiondata-client
expected=e31342f05c4af3097cb22dcf6d023db5f479ced2befced8b3fe023d61a5d35fa
mkdir -p payload dist
tmp=$(mktemp)
trap 'rm -f "$tmp"' EXIT
curl -fLsS --retry 2 --max-time 120 "$repo/releases/download/$version/albiondata-client-amd64-installer.exe" -o "$tmp"
printf '%s  %s\n' "$expected" "$tmp" | sha256sum --check
cp "$tmp" payload/aodp-installer.exe
curl -fLsS --retry 2 --max-time 30 "https://raw.githubusercontent.com/ao-data/albiondata-client/$version/LICENSE" -o payload/LICENSE-AODP
cp ../../site/items.json payload/items.json
rm -rf payload/site
cp -R ../../site payload/site
rm -f payload/site/sw.js
CGO_ENABLED=0 GOOS=windows GOARCH=amd64 go build -buildvcs=false -trimpath -ldflags "-s -w -H windowsgui" -o dist/Albion-Scanner-Windows-x64.exe .
(cd dist && sha256sum Albion-Scanner-Windows-x64.exe > SHA256SUMS.txt)
