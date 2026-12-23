"""Start the light bake of a one-storey house in its season; scripts/house3d-bake-light.sh runs it.

Usage:  blender -b --factory-startup --python-exit-code 1 --python house3d_bake.py --
            EXPORT MODEL_JSON ROOF_JSON OUTDIR --model-hash HASH --res N --samples N [--look VIEW]
            [--trees off] [--with future,surroundings] [--season spring|summer|autumn]

house3d_bake_light.py says what EXPORT, MODEL_JSON, ROOF_JSON and OUTDIR hold.
"""

import json
import sys
from functools import partial
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from house3d_bake_light import Bake
from house3d_bake_seasons import SeasonBake

HOLDS = ("future", "surroundings")


def main(argv):
    args = argv[argv.index("--") + 1 :]
    export, model, roof, out = (Path(a).resolve() for a in args[:4])
    opt = dict(zip(args[4::2], args[5::2]))
    model = json.loads(model.read_text())
    if len(model.get("levels") or []) > 1:
        sys.exit("house3d-bake: only one-storey houses are baked; this model has several levels")
    out.mkdir(parents=True, exist_ok=True)
    roofs = json.loads(roof.read_text())
    holds = [h for h in HOLDS if h in opt.get("--with", "").split(",")]
    if "future" in holds and not (model.get("future") or {}).get("items"):
        sys.exit("house3d-bake: --with future, but the model has no future items")
    if "surroundings" in holds and not (model.get("surroundings") or {}).get("buildings"):
        sys.exit("house3d-bake: --with surroundings, but the model has no neighbouring buildings")
    season = opt.get("--season", "winter")
    if season != "winter" and holds:
        sys.exit("house3d-bake: --with has a winter set only")
    bake = Bake if season == "winter" else partial(SeasonBake, season)
    b = bake(
        export,
        model,
        roofs,
        out,
        int(opt["--res"]),
        int(opt["--samples"]),
        opt.get("--trees") != "off",
        holds,
    )
    if "--look" in opt:
        b.look(opt["--look"].split(","))
        return
    b.bake()
    b.write(opt["--model-hash"])


if __name__ == "__main__":
    main(sys.argv)
