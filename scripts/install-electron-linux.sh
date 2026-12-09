#!/bin/sh
# Only for x64 Linux machines whose CPU has no AVX2, where `npx install-electron` stops with "Illegal instruction".
# Downloads the same Electron build, checks it against the checksum shipped in the npm package, and unpacks it.
set -eu
cd "$(dirname "$0")/../node_modules/electron"
version=$(node -p "require('./package.json').version")
name="electron-v$version-linux-x64.zip"
expected=$(node -p "require('./checksums.json')['$name']")
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
curl -fL -o "$tmp/$name" "https://github.com/electron/electron/releases/download/v$version/$name"
echo "$expected  $tmp/$name" | sha256sum -c -
rm -rf dist
unzip -q "$tmp/$name" -d dist
printf electron > path.txt
echo "Electron $version installed"
