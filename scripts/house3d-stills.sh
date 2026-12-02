#!/usr/bin/env bash
# Renders a house's winter set of stills for the HA card's tablet hero (ADR-001 point 7): the
# card's model from MODEL's layers with the engine beside it, the frames of the place's winter
# sun (house3d-stills-frames.mjs), the scene as the card mounts it exported from headless Chrome
# for each car state (house3d-stills-export.mjs), then each frame rendered in Blender Cycles
# (house3d_stills.py) into OUTDIR/<car>-<sky>-<az>-<alt>.jpg and OUTDIR/index.json. A laptop step,
# never CI or run time: Chrome ($CHROME, else the macOS app) needs its GPU for the readback and
# Cycles reaches the GPU only outside the Bash sandbox. A whole set takes hours: run it in the
# background; a run started again with the same arguments renders only what the index lacks.
# --place is the house's latitude and longitude, as HA's configuration has them; --frames N takes
# N frames evenly apart, --only one sky, both for a trial.
# Usage: scripts/house3d-stills.sh MODEL OUTDIR --size WxH --place LAT,LON [--samples N]
#        [--frames N] [--only clear|overcast]
set -euo pipefail
usage() {
  echo "usage: $0 MODEL OUTDIR --size WxH --place LAT,LON [--samples N] [--frames N] [--only clear|overcast]" >&2
  exit 2
}
[ $# -ge 2 ] || usage
model=$1 outdir=$2
shift 2
size='' place='' samples=128 frames=0 only=''
while [ $# -gt 0 ]; do
  [ $# -ge 2 ] || usage
  case $1 in
    --size) size=$2 ;;
    --place) place=$2 ;;
    --samples) samples=$2 ;;
    --frames) frames=$2 ;;
    --only) only=$2 ;;
    *) usage ;;
  esac
  shift 2
done
[[ $size =~ ^[0-9]+x[0-9]+$ ]] || usage
[[ $place =~ ^-?[0-9.]+,-?[0-9.]+$ ]] || usage
[[ $samples =~ ^[0-9]+$ && $frames =~ ^[0-9]+$ ]] || usage
case $only in '' | clear | overcast) ;; *) usage ;; esac
here=$(cd "$(dirname "$0")" && pwd)
blender=${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}
if [ ! -x "$blender" ] && ! command -v "$blender" >/dev/null 2>&1; then
  echo "house3d-stills: Blender not found at $blender; install it or set BLENDER" >&2
  exit 1
fi
engine=$(git -C "$here/.." rev-parse HEAD)
# the engine copied is the working tree's
[ -z "$(git -C "$here/.." status --porcelain -- house3d)" ] || engine="$engine-dirty"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$outdir"
# the card's model and engine as a viewer folder, and what index.json carries besides the frames
bearing=$(python3 -I - "$here" "$model" "$tmp/view" "$tmp/meta.json" "$size" "$place" \
  "$engine" "$frames" "$only" <<'PY'
import json, sys
here, src, view, meta, size, place, engine, frames, only = sys.argv[1:]
sys.path.insert(0, here)
import house3d_model, house3d_viewer

model = house3d_model.card_model(house3d_model.read_layers(src))
bearing = (model.get("georef") or {}).get("x_axis_bearing_deg")
if not isinstance(bearing, (int, float)):
    sys.exit("house3d-stills: the model has no georef.x_axis_bearing_deg, so no sun to place")
out = house3d_viewer.copy_engine(view)
house3d_viewer.write_model(out, model)
lat, lon = (float(v) for v in place.split(","))
json.dump({
    "size": [int(v) for v in size.split("x")],
    "place": {"lat": lat, "lon": lon, "bearing": bearing},
    "model": house3d_model.card_model_hash(model),
    "engine": engine,
    "only": only or None,
    "limit": int(frames),
}, open(meta, "w"))
print(bearing)
PY
)
node "$here/house3d-stills-frames.mjs" --place "$place" --bearing "$bearing" \
  --frames "$frames" ${only:+--only "$only"} >"$tmp/frames.json"
node "$here/house3d-stills-export.mjs" "$tmp/view" "$tmp/export" --size "$size" --place "$place"
"$blender" -b --factory-startup --python-exit-code 1 --python "$here/house3d_stills.py" -- \
  "$tmp/export" "$tmp/frames.json" "$outdir" --meta "$tmp/meta.json" --samples "$samples"
