#!/usr/bin/env bash
# Put this version of chatkit, and of chatkit-mic (the microphone for dictation, in
# mic/), into an app: pack both, keep the tarballs in the app's own vendor/ folder, and
# install from there.
#
#   scripts/install-into.sh ~/projects/party/app ~/projects/gus/mobile
#
# A tarball in the app's repo, not a link to this folder or a git address: the app then
# builds anywhere its repo is copied to (the MacBook, which has no GitHub access), and it
# keeps the version it was tested with until this is run again.
set -euo pipefail
cd "$(dirname "$0")/.."
version=$(node -p "require('./package.json').version")
micversion=$(node -p "require('./mic/package.json').version")
npm pack --silent >/dev/null
(cd mic && npm pack --silent --pack-destination .. >/dev/null)
tarball="chatkit-$version.tgz"
mictarball="chatkit-mic-$micversion.tgz"
for app in "$@"; do
  mkdir -p "$app/vendor"
  rm -f "$app"/vendor/chatkit-*.tgz
  cp "$tarball" "$mictarball" "$app/vendor/"
  (cd "$app" && npm install --no-audit --no-fund --silent "./vendor/$tarball" "./vendor/$mictarball")
  echo "chatkit $version + chatkit-mic $micversion -> $app"
done
rm -f "$tarball" "$mictarball"
