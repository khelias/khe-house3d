#!/usr/bin/env bash
# Bakes a one-storey house's light in one season for the `baked` theme (ADR-003): builds the package, a view
# folder with the card's model from MODEL and the export page, the scene exported from headless Chrome
# (house3d-stills-export.mjs), the roofs' heights from the engine, the bake in Blender Cycles
# (house3d_bake.py) and its PNGs encoded to KTX2 with basisu. OUTDIR gets the KTX2 files,
# geo.bin and geo.json, whose `model` is the card model's hash. A laptop step, never CI or run time:
# outside the Bash sandbox (Chrome's and Cycles' GPU), Node 26 with `npm ci` done, Blender and basisu.
# A real house's bake is private: never into this repo, a package or a public page.
# --look STATES renders pictures of the scene (day, night, dark, each with -open) and bakes nothing.
# --with holds in the set what the plain one leaves out: future (the model's Tulevik items, in the
# same light) and surroundings (its neighbouring buildings as plain blocks), either or both.
# --season spring, summer or autumn bakes the garden in leaf in that season's light (geo.json's `season`);
# winter, the default, is the only one with snow, and bare is winter without it; those two have festive LEDs.
# --trees off leaves the trees out, over half of geo.bin: the picture tests' small set.
# Usage: scripts/house3d-bake-light.sh MODEL OUTDIR [--res N] [--samples N] [--look day,night-open] [--trees off]
#        [--season winter|bare|spring|summer|autumn] [--with future,surroundings]
set -euo pipefail
usage() {
  echo "usage: $0 MODEL OUTDIR [--res N] [--samples N] [--look STATE[,STATE...]] [--trees off] [--season winter|bare|spring|summer|autumn] [--with future,surroundings]" >&2
  exit 2
}
[ $# -ge 2 ] || usage
model=$1 outdir=$2
shift 2
res=2048 samples=128 look='' trees=on season=winter with=''
while [ $# -gt 0 ]; do
  [ $# -ge 2 ] || usage
  case $1 in
    --res) res=$2 ;;
    --samples) samples=$2 ;;
    --look) look=$2 ;;
    --trees) trees=$2 ;;
    --season) season=$2 ;;
    --with) with=$2 ;;
    *) usage ;;
  esac
  shift 2
done
[[ $res =~ ^[0-9]+$ && $samples =~ ^[0-9]+$ ]] || usage
[[ $with =~ ^((future|surroundings)(,(future|surroundings))?)?$ ]] || usage
[[ $season =~ ^(winter|bare|spring|summer|autumn)$ ]] || usage
here=$(cd "$(dirname "$0")" && pwd)
me=house3d-bake
[ -n "$look" ] || command -v basisu >/dev/null || { echo "$me: no basisu (Homebrew basis_universal)" >&2; exit 1; }
. "$here/house3d-stills-view.sh"
mkdir -p "$outdir"
# the plan is one lit floor under one lid
python3 -I - "$tmp/view/model.json" <<'PY'
import json, sys
if len(json.load(open(sys.argv[1], encoding="utf-8")).get("levels") or []) > 1:
    sys.exit("house3d-bake: only one-storey houses are baked; this model has several levels")
PY
# the size only sets the export's camera, which the bake does not read
node "$here/house3d-stills-export.mjs" "$tmp/view" "$tmp/export" --size 740x462 --season "$season" ${with:+--with "$with"}
# a grid over each roof, its heights asked of the engine, so every roof kind it knows gets its snow
python3 -I - "$tmp/view/model.json" "$model" "$cli" "$tmp/roof.json" <<'PY'
import json, subprocess, sys
src, md, cli, out = sys.argv[1:]
STEP = 0.22
model, grids = json.load(open(src, encoding="utf-8")), []
def grid(rid, outlines, garage):
    xs, zs = ([p[k] for o in outlines for p in o] for k in (0, 1))
    nx, nz = (int((max(v) - min(v)) / STEP) + 2 for v in (xs, zs))
    pts = [[min(xs) + i * STEP, min(zs) + j * STEP] for j in range(nz) for i in range(nx)]
    grids.append({"id": rid, "garage": garage, "outlines": outlines, "step": STEP, "nx": nx, "nz": nz, "points": pts})
rect = lambda q: [[q[0], q[1]], [q[2], q[1]], [q[2], q[3]], [q[0], q[3]]]
for rid, r in model["roofs"].items():
    grid(rid, [r["outline"]] if "outline" in r else [rect(q) for q in r["rects"]], False)
ask = [[g["id"], x, z] for g in grids for x, z in g["points"]]
got = json.loads(subprocess.run(["node", cli, "roofs", "height", md], input=json.dumps(ask), capture_output=True, text=True, check=True).stdout)
at = 0
for g in grids:
    g["heights"] = [h + model["roofs"][g["id"]].get("thick", 0) for h in got[at:at + len(g["points"])]]
    at += len(g["points"])
flat = model["site"].get("garage_roof")
if flat:
    grid("garage", [rect(q) for q in flat.get("rects") or [flat["rect"]]], True)
    grids[-1]["heights"] = [max(flat["y"])] * len(grids[-1]["points"])
json.dump(grids, open(out, "w"))
PY
# built beside the output and moved in at the end, geo.json (it names the model) last: a stopped run
# never leaves new geometry over old light
mkdir "$tmp/out"
"$blender" -b --factory-startup --python-exit-code 1 --python "$here/house3d_bake.py" -- \
  "$tmp/export/parked" "$tmp/view/model.json" "$tmp/roof.json" "$tmp/out" --model-hash "$hash" \
  --res "$res" --samples "$samples" --trees "$trees" --season "$season" ${with:+--with "$with"} ${look:+--look "$look"} 2>&1 | grep -E 'house3d|Error|error|Traceback|File '
if [ -n "$look" ]; then
  mv "$tmp"/out/look-*.png "$outdir/"
  exit 0
fi
for f in "$tmp"/out/*.png; do
  # the floor and the neighbours are smooth gradients, where ETC1S leaves blocks and pink and green patches
  case $(basename "$f") in floor-* | blocks-*) codec=(-uastc -uastc_level 2) ;; *) codec=(-q 200) ;; esac
  basisu -ktx2 "${codec[@]}" -mipmap -mip_clamp -linear "$f" -output_file "${f%.png}.ktx2" >/dev/null
done
rm -f "$outdir/geo.json"
mv "$tmp"/out/*.ktx2 "$tmp/out/geo.bin" "$outdir/"
mv "$tmp/out/geo.json" "$outdir/"
echo "$me: wrote $outdir, model $hash"
