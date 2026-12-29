#!/usr/bin/env bash
# A drawn car in place of the engine's plain one, in a copy of a finished baked set (docs/decisions/003-*.md point 9).
# Usage: house3d-car.sh MODEL SETDIR OUTDIR CAR.py [SAMPLES]   (the season and the layers are the set's own)
# CAR.py draws it in Blender (house3d_demo_car.py is the made-up house's). Same tools and place as
# house3d-bake-light.sh, outside the Bash sandbox; not while a bake runs from the same checkout: both build its
# dist/. OUTDIR must not exist and appears only when the set is whole.
# The set must be MODEL's own. After a change to `car` alone, WAS=<the model it was baked from> takes an older one.
set -euo pipefail
[ $# -ge 4 ] && [ $# -le 5 ] || { sed -n 2,8p "$0" >&2; exit 2; }
here=$(cd "$(dirname "$0")" && pwd)
model=$1 set=$2 out=$3 car=$4 samples=${5:-256} me=house3d-car
die() { echo "$me: $1" >&2; exit 1; }
[ ! -e "$out" ] || die "$out exists"
[ -f "$set/geo.json" ] || die "$set is not a set"
[ -f "$car" ] || die "no $car"
command -v basisu >/dev/null || die "no basisu (Homebrew basis_universal)"
of() { python3 -c 'import json,sys; v=json.load(open(sys.argv[1])).get(*sys.argv[2:]); print(v if isinstance(v,str) else ",".join(v))' "$set/geo.json" "$@"; }
season=$(of season winter) with=$(of holds '') was=$(of model)
. "$here/house3d-stills-view.sh"
if [ "$was" != "$hash" ]; then
  [ -n "${WAS:-}" ] || die "the set was baked from another model: bake it again (or WAS=, when only the car changed)"
  [ "$(node "$cli" model --card "$WAS" --hash)" = "$was" ] || die "the set was not baked from $WAS"
  node "$cli" model --card "$WAS" >"$tmp/was.json"
  python3 -c 'import json,sys; a,b=({**json.load(open(f)),"car":0} for f in sys.argv[1:]); sys.exit(a!=b)' \
    "$tmp/was.json" "$tmp/view/model.json" || die "more than the car differs from $WAS: bake the set again"
fi
node "$here/house3d-stills-export.mjs" "$tmp/view" "$tmp/export" --size 740x462 --season "$season" ${with:+--with "$with"}
"$blender" -b --factory-startup --python-exit-code 1 --python "$here/house3d_car_swap.py" -- \
  "$tmp/export/parked" "$tmp/view/model.json" "$hash" "$set" "$tmp/out" "$car" "$samples" >"$tmp/log" 2>&1 \
  || { tail -20 "$tmp/log" >&2; exit 1; }
grep house3d-car: "$tmp/log"
for f in "$tmp"/out/tmp/car-*.png; do
  basisu -ktx2 -q 200 -mipmap -mip_clamp -linear "$f" -output_file "$tmp/out/$(basename "${f%.png}").ktx2" >/dev/null
done
rm -rf "$tmp/out/tmp"
mv "$tmp/out" "$out"
echo "$me: wrote $out, model $hash"
