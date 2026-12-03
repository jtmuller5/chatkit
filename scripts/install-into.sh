#!/usr/bin/env bash
# Put this version of chatkit into an app: pack it, keep the tarball in the app's own
# vendor/ folder, and install from there.
#
#   scripts/install-into.sh ~/projects/loopland/app ~/projects/party/app
#
# A tarball in the app's repo, not a link to this folder or a git address: the app then
# builds anywhere its repo is copied to (the MacBook, which has no GitHub access), and it
# keeps the version it was tested with until this is run again.
set -euo pipefail
cd "$(dirname "$0")/.."
version=$(node -p "require('./package.json').version")
npm pack --silent >/dev/null
tarball="chatkit-$version.tgz"
for app in "$@"; do
  mkdir -p "$app/vendor"
  rm -f "$app"/vendor/chatkit-*.tgz
  cp "$tarball" "$app/vendor/"
  (cd "$app" && npm install --no-audit --no-fund --silent "./vendor/$tarball")
  echo "chatkit $version -> $app"
done
rm -f "$tarball"
