#!/usr/bin/env bash
# Installs or updates the Rigorup plugin from this folder (Mac).
# Run it with Antigravity closed: ./update.sh
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"

stop() { echo "$1"; exit 1; }

if pgrep -x Antigravity >/dev/null 2>&1; then
  stop "Antigravity is open. Quit it completely (Cmd+Q), then run update again."
fi
local_only=false
case "${1:-}" in
  "") ;;
  --local) local_only=true ;;
  *) stop "Usage: ./update.sh [--local]" ;;
esac
for tool in git node agy; do
  command -v "$tool" >/dev/null 2>&1 || stop "$tool was not found. Install it (see README.md, Install), then run update again."
done

if [ "$local_only" = false ]; then
  echo "Downloading the latest version on this branch..."
  git -C "$here" pull --ff-only || stop "Could not download the update. Check the branch upstream, internet connection and GitHub sign-in, or use --local for the current checkout."
fi
# Only committed files enter the installation. Ignored and untracked files may contain credentials.
git -C "$here" diff --quiet && git -C "$here" diff --cached --quiet || stop "Commit or save tracked changes before installing."
stage="$(mktemp -d)"
trap 'rm -rf "$stage"' EXIT
mkdir "$stage/rigorup"
git -C "$here" archive HEAD | (cd "$stage/rigorup" && tar -xf -)
node "$stage/rigorup/server/scripts/check-runtime.js" || stop "The staged plugin runtime did not pass validation."
# Tells the plugin where this folder is, so its update notice can point here.
node -e 'require("fs").writeFileSync(process.argv[1], JSON.stringify({ dir: process.argv[2] }))' "$stage/rigorup/install-source.json" "$here"
agy plugin install "$stage/rigorup" || stop "Antigravity could not install the plugin. Make sure it is closed, then run update again."

version="$(node -p 'require(process.argv[1]).version' "$here/plugin.json")"
agy plugin list --json | node "$here/server/scripts/verify-install.js" "$version" || stop "Installation could not be verified. Check agy plugin list before reopening Antigravity."
echo "Open Antigravity again and run RigorUp readiness. Your sign-in and job records are preserved."
