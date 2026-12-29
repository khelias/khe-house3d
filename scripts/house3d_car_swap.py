"""Bakes a drawn car alone in the house's scene and puts it into a copy of a finished set (ADR-003 point 9).

house3d-car.sh runs it: house3d_car_swap.py -- EXPORT MODEL_JSON HASH SETDIR OUTDIR CAR_PY SAMPLES
CAR_PY has a class Car, whose `objs` are its meshes in the frame of the model's profile, turned for
Blender: x forward, y to the left, z up. Only the parts car and glass-car and car-*.png change; the
set's other parts and season stay, and its model becomes HASH."""

import importlib.util
import json
import math
import shutil
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import bpy
from house3d_bake_light import STATES, to_blender
from house3d_bake_seasons import bake_for
from mathutils import Matrix, Vector

RES = 1024  # the car's own pictures, a side
export, model_json, model_hash, src, out, car_py, samples = sys.argv[sys.argv.index("--") + 1 :]
export, src, out, car_py = (Path(p).resolve() for p in (export, src, out, car_py))
tmp = out / "tmp"
tmp.mkdir(parents=True)
head = json.loads((src / "geo.json").read_text())
t0 = time.time()
b = bake_for(head.get("season", "winter"))(
    export,
    json.loads(Path(model_json).read_text()),
    [],  # the snow on the roofs does not reach the car
    tmp,
    512,
    int(samples),
    False,
    head.get("holds", []),
)
for n in ("car", "glass-car"):
    for o in b.parts.pop(n, []):
        bpy.data.objects.remove(o)
spec = importlib.util.spec_from_file_location("drawn_car", car_py)
drawn = importlib.util.module_from_spec(spec)
spec.loader.exec_module(drawn)
car = drawn.Car().objs
parked = b.s.man["car"]
pose = Matrix.Translation(to_blender(*parked["pivot"])) @ Matrix.Rotation(parked["yaw"], 4, "Z")
bpy.context.view_layer.update()
for o in car:
    o.data.transform(pose @ o.matrix_world)
    o.matrix_world = Matrix.Identity(4)
ob = b.merge("car", car)
b.parts["car"] = [ob]
ob.data.uv_layers.active = ob.data.uv_layers.new(name="LM")
b.only(ob)
# wide enough that a lamp's red does not run into its neighbour in the small mipmaps the page draws
b.unwrap(angle_limit=math.radians(60), margin_method="FRACTION", island_margin=0.004)
print(f"house3d-car: {len(ob.data.polygons)} tris, {time.time() - t0:.0f} s", flush=True)
# the paint and glass show what they mirror from about the page's first view, between a wide screen's (27
# degrees up) and an upright one's (40). Not taken from the export: at a wide screen's own angle the side
# windows mirror nothing but the paving, and look painted.
x0, x1, z0, z1 = b.box
az, el = math.radians(22), math.radians(30)
d = Vector((math.sin(az) * math.cos(el), -math.cos(az) * math.cos(el), -math.sin(el)))
b.sc.camera = cam = bpy.data.objects.new("home", bpy.data.cameras.new("home"))
b.sc.collection.objects.link(cam)
cam.location = Vector(to_blender((x0 + x1) / 2, 0, (z0 + z1) / 2)) - d * 110
b.aim(cam, d)
b.bg, b.baked = {"day": 0, "night": 0}, ["car"]
bk = b.sc.render.bake
bk.use_pass_direct = bk.use_pass_indirect = bk.use_pass_diffuse = bk.use_pass_emit = True
bk.use_pass_glossy, bk.use_pass_transmission = True, False
bk.margin, bk.use_clear, bk.view_from = 4, True, "ACTIVE_CAMERA"
for s in STATES:
    b.state(s, True)
    b.one("car", f"car-{s}", RES)
b.parts = {"car": [ob]}
b.write(model_hash)
# the set again, its other parts byte for byte, the new car at the end
old = (src / "geo.bin").read_bytes()
new = json.loads((tmp / "geo.json").read_text())["parts"]["car"]
kept = [(n, p, old) for n, p in head["parts"].items() if n not in ("car", "glass-car")]
blob, parts = bytearray(), {}
for name, p, data in [*kept, ("car", new, (tmp / "geo.bin").read_bytes())]:
    # Bake.write puts a part's arrays one after another, pos first and idx last: they move as one
    blob.extend(b"\0" * (-len(blob) % 4))
    shift = len(blob) - p["pos"]
    blob.extend(data[p["pos"] : p["idx"] + p["idxN"] * 4])
    parts[name] = {**p, **{k: p[k] + shift for k in ("pos", "uv", "room", "idx")}}
for f in src.glob("*.ktx2"):
    if not f.name.startswith("car-"):
        shutil.copy2(f, out / f.name)
(out / "geo.bin").write_bytes(blob)
head = {**head, "model": model_hash, "parts": parts}
(out / "geo.json").write_text(json.dumps(head, separators=(",", ":")))
mb = f"{len(old) / 1e6:.1f} -> {len(blob) / 1e6:.1f} MB"
print(f"house3d-car: geo.bin {mb}, {time.time() - t0:.0f} s")
