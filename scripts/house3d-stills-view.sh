# Sourced by house3d-stills.sh and house3d-bake-light.sh, after their arguments, with $model, $outdir
# and $me (the messages' prefix) set: checks the tools, builds the package and fills $tmp/view with
# the card's model, Foto's assets and the export page. Sets root, blender, tmp, cli and hash.
# shellcheck shell=bash
root=$(cd "$here/.." && pwd)
blender=${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}
if [ ! -x "$blender" ] && ! command -v "$blender" >/dev/null 2>&1; then
  echo "$me: Blender not found at $blender; install it or set BLENDER" >&2
  exit 1
fi
major=$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)
if [ "$major" -lt 26 ]; then
  echo "$me: needs Node 26 or later on PATH, found $(node --version 2>/dev/null || echo none)" >&2
  exit 1
fi
if [ ! -d "$root/node_modules" ]; then
  echo "$me: no node_modules; run npm ci in $root" >&2
  exit 1
fi
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$outdir" "$tmp/view"
(cd "$root" && npm run build --silent) >"$tmp/build.log" 2>&1 || {
  cat "$tmp/build.log" >&2
  exit 1
}
cli="$root/dist/cli.js"
node "$cli" model --card "$model" >"$tmp/view/model.json"
hash=$(node "$cli" model --card "$model" --hash)
node "$cli" assets "$tmp/view/assets" >/dev/null
(cd "$root" && npx --no-install vite build -c scripts/house3d-stills.vite.mjs --outDir "$tmp/view")
