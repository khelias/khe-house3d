"""Render a winter set of stills in Blender Cycles; scripts/house3d-stills.sh runs it.

Usage:  blender -b --factory-startup --python-exit-code 1 --python house3d_stills.py --
            EXPORT FRAMES_JSON OUTDIR --meta META_JSON --samples N

EXPORT holds one folder per car state from scripts/house3d-stills-export.mjs (scene.json,
scene.bin, tex*.png, lights.json), FRAMES_JSON the car states and frames of
scripts/house3d-stills-frames.mjs, each frame with its file name per car state,
META_JSON what index.json carries besides the frames (size, place, model hash, engine commit,
only, limit). Each car's scene is merged into one mesh (three's y up to Blender's z up), its
materials rebuilt (colour x map x vertex colour, alpha, roughness
and normal maps, each map's own uv matrix; a surface photograph's mean divided out as Foto's
shader does; the cladding's board grooves widened to read at the hero's size and bumped; the
winter's snow dust thinned), a far snow plane added that fades into the horizon's light with
distance, each LED drawn as a small emissive octahedron and each outdoor luminaire as a warm point
light. Per frame: the clear sky (Blender's multiple-scattering sky with the frame's sun) or a CIE
overcast dome; the LEDs, luminaires and the rooms' glass glow scaled by the frame's night as the
engine does; one render, and the exposure, which AgX applies after it, fitted on that render
until the snow's median (the mean of R, G and B over the pixels whose ray meets snow) stands at
SNOW_P50, logged per frame. OUTDIR gets <car>-<sky>-<az>-<alt>.jpg (JPEG 88, the size at DPR 2)
and index.json, written after every frame: a run that stops is started again with the same
arguments and renders only what the index lacks. AgX view, OIDN; Cycles uses the GPU where
Blender finds one (Metal on the laptop, outside the Bash sandbox), else the CPU.
"""

import json
import math
import sys
import time
from pathlib import Path

import bpy
import mathutils
import numpy as np


def use_gpu(scene):
    """Cycles on the first GPU kind this machine has (Metal, OptiX, CUDA, HIP, oneAPI), else the CPU;
    returns the kind."""
    prefs = bpy.context.preferences.addons["cycles"].preferences
    for kind in ("METAL", "OPTIX", "CUDA", "HIP", "ONEAPI"):
        try:
            prefs.compute_device_type = kind
        except TypeError:
            continue
        prefs.get_devices()
        gpus = [d for d in prefs.devices if d.type == kind]
        if gpus:
            for d in gpus:
                d.use = True
            scene.cycles.device = "GPU"
            return kind
    scene.cycles.device = "CPU"
    return "CPU"


DPR = 2
QUALITY = 88
# the snow's median, 0 to 255, the exposure is fitted to, how near is near enough, in how many tries
SNOW_P50 = {"clear": 180, "overcast": 200}
SNOW_TOLERANCE, FIT_STEPS = 2, 8
MASK_GRID = (48, 56)  # rays across and down the frame that find the snow
# the winter layer's LEDs: emission at night and their colour's share by day (LED_DAY_LEVEL);
# the luminaires' watts at night; the lit glass's emission at night and its opacity (LIT_GLASS)
LED_STRENGTH, LED_DAY_LEVEL, LED_R = 80.0, 0.35, 0.014
LAMP_W = 60.0
GLASS_GLOW, LIT_GLASS = 12.0, 0.8
DUST = 0.3  # the snow dust's opacity over the paving, thinner than the engine's
GROOVE = 120 / 255  # the cladding's widened board grooves
HORIZON = (60.0, 260.0, 8.0)  # the far snow's fade: from, to (metres) and its glow
SKY_TINT = {"clear": (0.72, 0.82, 1.0, 1), "overcast": (0.93, 0.96, 1.0, 1)}
WARM = (1.0, 0.62, 0.3)
C = np.array([[1, 0, 0], [0, 0, -1], [0, 1, 0]], dtype=np.float64)  # three y up -> Blender z up


class Export:
    """A scene.json export opened in an empty Blender file: Cycles, its materials, and its meshes
    on request."""

    def __init__(self, src, samples, look):
        self.src = Path(src)
        self.man = json.loads((self.src / "scene.json").read_text())
        self.blob = (self.src / "scene.bin").read_bytes()
        self.lights = json.loads((self.src / "lights.json").read_text())
        self.images, self.glass, self.snow = {}, [], set()
        bpy.ops.wm.read_factory_settings(use_empty=True)
        sc = self.sc = bpy.context.scene
        sc.render.engine = "CYCLES"
        print("house3d-stills: device", use_gpu(sc))
        sc.cycles.max_bounces = 8
        sc.cycles.samples = samples
        sc.view_settings.view_transform = "AgX"
        sc.view_settings.look = look
        self.mats = [self.material(i, d) for i, d in enumerate(self.man["materials"])]

    def f32(self, off, n):
        return np.frombuffer(self.blob, dtype=np.float32, count=n, offset=off).astype(np.float64)

    def image(self, i, grooves=False):
        key = (i, grooves)
        if key not in self.images:
            t = self.man["textures"][i]
            im = bpy.data.images.load(str(self.src / t["name"]))
            im.colorspace_settings.name = "sRGB" if t["srgb"] else "Non-Color"
            im.alpha_mode = "STRAIGHT"
            if grooves:
                im = widen_grooves(im)
            self.images[key] = im
        return self.images[key]

    def material(self, i, d):
        m = bpy.data.materials.new(f"m{i}")
        m.use_nodes = True
        nt, link = m.node_tree, m.node_tree.links.new
        bsdf = nt.nodes["Principled BSDF"]
        uvn = nt.nodes.new("ShaderNodeUVMap")
        uvn.uv_map = "UV"
        boards = d.get("role") == "cladding" and bool(d["map"])

        def tex(ref, grooves=False):
            # the map's own uv matrix, three's 3x3 in column order
            e = ref["m"]
            sep = nt.nodes.new("ShaderNodeSeparateXYZ")
            link(uvn.outputs[0], sep.inputs[0])
            comb = nt.nodes.new("ShaderNodeCombineXYZ")
            comb.inputs[2].default_value = 1.0
            link(sep.outputs[0], comb.inputs[0])
            link(sep.outputs[1], comb.inputs[1])
            out = nt.nodes.new("ShaderNodeCombineXYZ")
            for k, row in enumerate(((e[0], e[3], e[6]), (e[1], e[4], e[7]))):
                dot = nt.nodes.new("ShaderNodeVectorMath")
                dot.operation = "DOT_PRODUCT"
                dot.inputs[1].default_value = row
                link(comb.outputs[0], dot.inputs[0])
                link(dot.outputs["Value"], out.inputs[k])
            tn = nt.nodes.new("ShaderNodeTexImage")
            tn.image = self.image(ref["id"], grooves)
            tn.extension = "REPEAT"
            link(out.outputs[0], tn.inputs[0])
            return tn

        def multiply(a, b):
            # a is a socket or a colour
            mix = nt.nodes.new("ShaderNodeMix")
            mix.data_type = "RGBA"
            mix.blend_type = "MULTIPLY"
            mix.inputs["Factor"].default_value = 1.0
            if isinstance(a, tuple):
                mix.inputs["A"].default_value = a
            else:
                link(a, mix.inputs["A"])
            link(b, mix.inputs["B"])
            return mix

        colour = d["color"]
        if d.get("mean"):
            colour = [c / v for c, v in zip(colour, d["mean"])]
        attr = nt.nodes.new("ShaderNodeAttribute")
        attr.attribute_name = "Col"
        base, alpha = multiply((*colour, 1), attr.outputs["Color"]).outputs["Result"], None
        if d["map"]:
            tn = tex(d["map"], boards)
            base, alpha = multiply(base, tn.outputs["Color"]).outputs["Result"], tn.outputs["Alpha"]
            if boards:
                bump = nt.nodes.new("ShaderNodeBump")
                bump.inputs["Strength"].default_value = 0.8
                bump.inputs["Distance"].default_value = 0.01
                link(tn.outputs["Color"], bump.inputs["Height"])
                link(bump.outputs[0], bsdf.inputs["Normal"])
        link(base, bsdf.inputs["Base Color"])
        if d["alphaMap"]:
            sep = nt.nodes.new("ShaderNodeSeparateColor")
            link(tex(d["alphaMap"]).outputs["Color"], sep.inputs[0])
            alpha = sep.outputs[1]
        opacity = DUST if d["dust"] else d["opacity"]
        glass = d.get("glass") and d["transparent"]
        if (opacity < 1 and d["transparent"]) or glass:
            mo = nt.nodes.new("ShaderNodeMath")
            mo.operation = "MULTIPLY"
            mo.inputs[1].default_value = opacity
            if alpha is not None:
                link(alpha, mo.inputs[0])
            else:
                mo.inputs[0].default_value = 1.0
            alpha = mo.outputs[0]
            if glass:
                self.glass.append((bsdf, mo, opacity, d["emissive"]))
        if alpha is not None and d["alphaTest"] > 0:
            gt = nt.nodes.new("ShaderNodeMath")
            gt.operation = "GREATER_THAN"
            gt.inputs[1].default_value = d["alphaTest"]
            link(alpha, gt.inputs[0])
            alpha = gt.outputs[0]
        if alpha is not None and (d["transparent"] or d["alphaTest"] > 0):
            link(alpha, bsdf.inputs["Alpha"])
        if d["roughnessMap"]:
            sep = nt.nodes.new("ShaderNodeSeparateColor")
            link(tex(d["roughnessMap"]).outputs["Color"], sep.inputs[0])
            mr = nt.nodes.new("ShaderNodeMath")
            mr.operation = "MULTIPLY"
            mr.inputs[1].default_value = d["rough"]
            link(sep.outputs[1], mr.inputs[0])
            link(mr.outputs[0], bsdf.inputs["Roughness"])
        else:
            bsdf.inputs["Roughness"].default_value = d["rough"]
        bsdf.inputs["Metallic"].default_value = d["metal"]
        if d["normalMap"]:
            nm = nt.nodes.new("ShaderNodeNormalMap")
            nm.uv_map = "UV"
            nm.inputs["Strength"].default_value = d["normalScale"][0]
            link(tex(d["normalMap"]).outputs["Color"], nm.inputs["Color"])
            link(nm.outputs[0], bsdf.inputs["Normal"])
        em = [c * d["emI"] for c in d["emissive"]]
        if max(em) > 0 and not glass:
            bsdf.inputs["Emission Color"].default_value = (*em, 1)
            bsdf.inputs["Emission Strength"].default_value = 1.0
        if d["snow"]:
            snowy(m)
            self.snow.add(m.name)
        return m

    def build(self, name, entries, colour_by="POINT"):
        """The export's meshes `entries` merged into one object. An entry may carry its own `index`;
        `colour_by` "CORNER" keeps each face's colour when a caller welds the corners."""
        man, f32 = self.man, self.f32
        P, N, U, K, idx_all, MI = [], [], [], [], [], []
        base = 0
        for e in entries:
            n = e["n"]
            pos = f32(e["pos"], n * 3).reshape(n, 3)
            nrm = f32(e["nrm"], n * 3).reshape(n, 3) if "nrm" in e else np.zeros((n, 3))
            uv = f32(e["uv"], n * 2).reshape(n, 2) if "uv" in e else np.zeros((n, 2))
            vc = any(man["materials"][m]["vc"] for m in e["mats"])
            col = (
                f32(e["col"], n * e["colN"]).reshape(n, e["colN"])[:, :3]
                if ("col" in e and vc)
                else np.ones((n, 3))
            )
            if "index" in e:
                idx = e["index"].astype(np.int64)
            elif "idx" in e:
                idx = np.frombuffer(self.blob, np.uint32, e["idxN"], e["idx"]).astype(np.int64)
            else:
                idx = np.arange(n, dtype=np.int64)
            tri_mat = np.full(len(idx) // 3, e["mats"][0], dtype=np.int64)
            for start, count, mi in e["groups"]:
                if mi is not None and mi < len(e["mats"]):
                    tri_mat[start // 3 : (start + count) // 3] = e["mats"][mi]
            M = np.array(e["matrix"], dtype=np.float64).reshape(4, 4).T
            A = M[:3, :3]
            if abs(np.linalg.det(A)) < 1e-12:
                continue
            nn = nrm @ np.linalg.inv(A)
            ln = np.linalg.norm(nn, axis=1, keepdims=True)
            P.append((pos @ A.T + M[:3, 3]) @ C.T)
            N.append((nn / np.where(ln > 0, ln, 1)) @ C.T)
            U.append(uv)
            K.append(col)
            idx_all.append(idx + base)
            MI.append(tri_mat)
            base += n
        P, N, U, K, idx_all, MI = (np.concatenate(x) for x in (P, N, U, K, idx_all, MI))
        ntri = len(idx_all) // 3
        used = sorted(set(MI.tolist()))
        remap = {m: k for k, m in enumerate(used)}
        me = bpy.data.meshes.new(name)
        me.vertices.add(len(P))
        me.vertices.foreach_set("co", P.astype(np.float32).ravel())
        me.loops.add(len(idx_all))
        me.loops.foreach_set("vertex_index", idx_all.astype(np.int32))
        me.polygons.add(ntri)
        me.polygons.foreach_set("loop_start", np.arange(0, len(idx_all), 3, dtype=np.int32))
        for m in used:
            me.materials.append(self.mats[m])
        me.polygons.foreach_set(
            "material_index", np.array([remap[m] for m in MI.tolist()], dtype=np.int32)
        )
        me.update(calc_edges=True)
        me.uv_layers.new(name="UV").data.foreach_set("uv", U[idx_all].astype(np.float32).ravel())
        ca = me.color_attributes.new("Col", "FLOAT_COLOR", colour_by)
        K = K[idx_all] if colour_by == "CORNER" else K
        ca.data.foreach_set(
            "color", np.hstack([K, np.ones((len(K), 1))]).astype(np.float32).ravel()
        )
        me.polygons.foreach_set("use_smooth", np.ones(ntri, dtype=bool))
        me.normals_split_custom_set_from_vertices(N.astype(np.float32))
        ob = bpy.data.objects.new(name, me)
        self.sc.collection.objects.link(ob)
        print("house3d-stills:", name, "verts", len(P), "tris", ntri)
        return ob

    def led_object(self, name, leds):
        """Every LED as a small glowing octahedron; `self.led` is their one strength."""
        led = np.array(leds, dtype=np.float64).reshape(-1, 3) @ C.T
        r = LED_R
        off = np.array([[r, 0, 0], [-r, 0, 0], [0, r, 0], [0, -r, 0], [0, 0, r], [0, 0, -r]])
        faces = [
            (0, 2, 4),
            (2, 1, 4),
            (1, 3, 4),
            (3, 0, 4),
            (2, 0, 5),
            (1, 2, 5),
            (3, 1, 5),
            (0, 3, 5),
        ]
        me = bpy.data.meshes.new(name)
        me.from_pydata(
            (led[:, None, :] + off[None]).reshape(-1, 3).tolist(),
            [],
            [tuple(6 * k + i for i in f) for k in range(len(led)) for f in faces],
        )
        m = bpy.data.materials.get("led")
        if not m:
            m = bpy.data.materials.new("led")
            m.use_nodes = True
            b = m.node_tree.nodes["Principled BSDF"]
            b.inputs["Base Color"].default_value = (1, 0.83, 0.6, 1)
            b.inputs["Emission Color"].default_value = (1, 0.72, 0.42, 1)
            self.led = b.inputs["Emission Strength"]
        me.materials.append(m)
        ob = bpy.data.objects.new(name, me)
        self.sc.collection.objects.link(ob)
        return ob

    def lamp_lights(self):
        self.lamps = []
        for k, lamp in enumerate(self.lights["lamps"]):
            ld = bpy.data.lights.new(f"lamp{k}", "POINT")
            ld.color = WARM
            ld.shadow_soft_size = 0.06
            lo = bpy.data.objects.new(f"lamp{k}", ld)
            p = C @ np.array(lamp["p"])
            lo.location = (p[0], p[1], p[2] - 0.08)
            self.sc.collection.objects.link(lo)
            self.lamps.append(lo)
        print("house3d-stills: lamps", len(self.lamps))


class Scene(Export):
    """One car state's export as a still draws it, with the handles a frame changes."""

    def __init__(self, src, size, samples):
        super().__init__(src, samples, "None")
        sc = self.sc
        sc.cycles.use_denoising = True
        sc.render.use_persistent_data = True
        sc.render.resolution_x, sc.render.resolution_y = size[0] * DPR, size[1] * DPR
        sc.render.image_settings.file_format = "JPEG"
        sc.render.image_settings.quality = QUALITY
        self.mesh()
        self.far_snow()
        self.camera()
        self.led_object("leds", self.lights["leds"])
        self.lamp_lights()
        self.worlds = {"clear": self.clear_world(), "overcast": self.overcast_world()}
        self.mask = self.snow_mask()

    def mesh(self):
        ob = self.build("scene", [e for e in self.man["meshes"] if e["group"] != "cuts"])
        self.me = ob.data
        z = np.empty(len(self.me.vertices) * 3, dtype=np.float32)
        self.me.vertices.foreach_get("co", z)
        self.ground = float(np.percentile(z[2::3], 2)) - 0.02

    def far_snow(self):
        # the snow beyond the lot, which the engine draws with its own shader; it fades into the
        # horizon's light with distance
        bpy.ops.mesh.primitive_plane_add(size=600, location=(0, 0, self.ground))
        ob = bpy.context.object
        ob.name = "far-snow"
        m = bpy.data.materials.new("far-snow")
        m.use_nodes = True
        nodes, link = m.node_tree.nodes, m.node_tree.links.new
        b = nodes["Principled BSDF"]
        b.inputs["Base Color"].default_value = (0.8, 0.82, 0.85, 1)
        snowy(m)
        cam = nodes.new("ShaderNodeCameraData")
        fade = nodes.new("ShaderNodeMapRange")
        fade.interpolation_type = "SMOOTHSTEP"
        fade.inputs["From Min"].default_value, fade.inputs["From Max"].default_value = HORIZON[:2]
        fade.inputs["To Max"].default_value = 0.85
        link(cam.outputs["View Distance"], fade.inputs["Value"])
        self.haze = nodes.new("ShaderNodeEmission")
        self.haze.inputs["Strength"].default_value = HORIZON[2]
        mix = nodes.new("ShaderNodeMixShader")
        link(fade.outputs["Result"], mix.inputs["Fac"])
        link(b.outputs[0], mix.inputs[1])
        link(self.haze.outputs[0], mix.inputs[2])
        link(mix.outputs[0], nodes["Material Output"].inputs["Surface"])
        ob.data.materials.append(m)
        self.snow.add(m.name)

    def camera(self):
        # three's camera looks down -z with y up, as Blender's does
        cm = np.array(self.man["camera"]["matrix"], dtype=np.float64).reshape(4, 4).T
        cb = np.eye(4)
        cb[:3, :3] = C @ cm[:3, :3]
        cb[:3, 3] = C @ cm[:3, 3]
        cd = bpy.data.cameras.new("cam")
        cd.sensor_fit = "VERTICAL"
        cd.angle_y = math.radians(self.man["camera"]["fov"])
        cd.clip_end = 400
        self.cam = bpy.data.objects.new("cam", cd)
        self.cam.matrix_world = mathutils.Matrix(cb.tolist())
        self.sc.collection.objects.link(self.cam)
        self.sc.camera = self.cam

    def clear_world(self):
        w = bpy.data.worlds.new("clear")
        w.use_nodes = True
        sky = w.node_tree.nodes.new("ShaderNodeTexSky")
        for kind in ("MULTIPLE_SCATTERING", "SINGLE_SCATTERING", "NISHITA"):
            try:
                sky.sky_type = kind
                break
            except TypeError:
                continue
        sky.sun_disc = True
        sky.altitude = 50
        w.node_tree.links.new(sky.outputs[0], w.node_tree.nodes["Background"].inputs[0])
        self.sky = sky
        return w

    def overcast_world(self):
        # CIE overcast: luminance (1 + 2 sin(elevation)) / 3 over the horizon
        w = bpy.data.worlds.new("overcast")
        w.use_nodes = True
        nodes, link = w.node_tree.nodes, w.node_tree.links.new
        tc, sep = nodes.new("ShaderNodeTexCoord"), nodes.new("ShaderNodeSeparateXYZ")
        link(tc.outputs["Generated"], sep.inputs[0])
        up = nodes.new("ShaderNodeMath")
        up.operation = "MAXIMUM"
        up.inputs[1].default_value = 0.0
        link(sep.outputs[2], up.inputs[0])
        lum = nodes.new("ShaderNodeMath")
        lum.operation = "MULTIPLY_ADD"
        lum.inputs[1].default_value, lum.inputs[2].default_value = 2 / 3, 1 / 3
        link(up.outputs[0], lum.inputs[0])
        tint = nodes.new("ShaderNodeMix")
        tint.data_type = "RGBA"
        tint.blend_type = "MULTIPLY"
        tint.inputs["Factor"].default_value = 1.0
        tint.inputs["A"].default_value = SKY_TINT["overcast"]
        link(lum.outputs[0], tint.inputs["B"])
        link(tint.outputs["Result"], nodes["Background"].inputs[0])
        return w

    def snow_mask(self):
        """The image's pixels, as rows and columns from 0 to 1, whose ray first meets snow."""
        dg = bpy.context.evaluated_depsgraph_get()
        fr = self.cam.data.view_frame(scene=self.sc)
        mw = self.cam.matrix_world
        tl, tr, bl = (mw @ fr[3], mw @ fr[0], mw @ fr[2])
        org = mw.translation
        rows, cols = [], []
        gx, gy = MASK_GRID
        for j in range(gy):
            for i in range(gx):
                u, v = (i + 0.5) / gx, (j + 0.5) / gy
                d = (tl + (tr - tl) * u + (bl - tl) * v - org).normalized()
                ok, _, _, fi, ob, _ = self.sc.ray_cast(dg, org, d)
                if not ok:
                    continue
                if ob.name == "scene":
                    name = self.me.materials[self.me.polygons[fi].material_index].name
                else:
                    name = ob.active_material.name if ob.active_material else ""
                if name in self.snow:
                    rows.append(v)
                    cols.append(u)
        print("house3d-stills: snow rays", len(rows), "of", gx * gy)
        return np.array(rows), np.array(cols)

    def set_frame(self, f):
        sky, night = f["sky"], f["night"]
        self.sc.world = self.worlds[sky]
        self.haze.inputs["Color"].default_value = SKY_TINT[sky]
        if sky == "clear":
            sb = C @ np.array(f["dir"], dtype=np.float64)
            self.sky.sun_elevation = math.asin(max(-1.0, min(1.0, sb[2] / np.linalg.norm(sb))))
            # the sky turns from +y towards +x
            self.sky.sun_rotation = math.atan2(sb[0], sb[1])
        self.led.default_value = LED_STRENGTH * (LED_DAY_LEVEL + (1 - LED_DAY_LEVEL) * night)
        for lo in self.lamps:
            lo.data.energy = LAMP_W * night
            lo.hide_render = night <= 0
        for bsdf, mo, day, emissive in self.glass:
            opacity = day + (LIT_GLASS - day) * min(1.0, night)
            mo.inputs[1].default_value = opacity
            bsdf.inputs["Emission Color"].default_value = (*emissive, 1)
            bsdf.inputs["Emission Strength"].default_value = GLASS_GLOW * night / max(opacity, 1e-3)

    def save(self, path, exposure):
        """The last render written as a JPEG at an exposure."""
        self.sc.view_settings.exposure = exposure
        bpy.data.images["Render Result"].save_render(str(path), scene=self.sc)

    def snow_p50(self, path):
        im = bpy.data.images.load(str(path))
        w, h = im.size
        px = np.empty(w * h * 4, dtype=np.float32)
        im.pixels.foreach_get(px)
        bpy.data.images.remove(im)
        # Blender's pixels run from the bottom row up
        img = px.reshape(h, w, 4)[::-1, :, :3].mean(axis=2) * 255
        rows, cols = self.mask
        if not len(rows):
            return None
        return float(np.median(img[(rows * h).astype(int), (cols * w).astype(int)]))

    def fit_exposure(self, f, start, probe):
        """The tried exposure that put the last render's snow median nearest SNOW_P50, and that
        median."""
        target, e, last, best = SNOW_P50[f["sky"]], start, None, None
        for _ in range(FIT_STEPS):
            self.save(probe, e)
            seen = self.snow_p50(probe)
            if seen is None:
                return e, None
            if best is None or abs(seen - target) < abs(best[1] - target):
                best = (e, seen)
            if abs(seen - target) <= SNOW_TOLERANCE:
                break
            gap = math.log2(target / max(seen, 1.0))
            # AgX flattens the top, so a stop moves the median by less than a stop: once there
            # are two tries, step by the slope they show
            slope = 0.75
            if last and abs(e - last[0]) > 1e-3:
                slope = (math.log2(max(seen, 1.0)) - math.log2(max(last[1], 1.0))) / (e - last[0])
                slope = max(0.2, min(1.5, slope))
            last = (e, seen)
            e += max(-2.0, min(2.0, gap / slope))
        return best


def snowy(m):
    nt, link = m.node_tree, m.node_tree.links.new
    b = nt.nodes["Principled BSDF"]
    tc, nz, bp = (
        nt.nodes.new(k) for k in ("ShaderNodeTexCoord", "ShaderNodeTexNoise", "ShaderNodeBump")
    )
    nz.inputs["Scale"].default_value = 1.5
    nz.inputs["Detail"].default_value = 8
    link(tc.outputs["Object"], nz.inputs["Vector"])
    bp.inputs["Strength"].default_value = 0.08
    link(nz.outputs["Fac"], bp.inputs["Height"])
    link(bp.outputs["Normal"], b.inputs["Normal"])
    b.inputs["Roughness"].default_value = 0.75


def widen_grooves(im):
    """A copy of a board texture with each groove 3 px wide at GROOVE, to read at the hero's size."""
    w, h = im.size
    px = np.empty(w * h * 4, dtype=np.float32)
    im.pixels.foreach_get(px)
    px = px.reshape(h, w, 4)
    groove = px[:, :, 0] < 0.99
    wide = groove.copy()
    for axis in (0, 1):
        for step in (-1, 1):
            wide |= np.roll(groove, step, axis=axis)
    px[wide, :3] = GROOVE
    out = bpy.data.images.new(im.name + "-grooves", w, h, alpha=True)
    out.colorspace_settings.name = im.colorspace_settings.name
    out.pixels.foreach_set(px.ravel())
    out.pack()
    return out


def main(argv):
    args = argv[argv.index("--") + 1 :]
    export, frames_path, outdir = (Path(a) for a in args[:3])
    opt = dict(zip(args[3::2], args[4::2]))
    meta = json.loads(Path(opt["--meta"]).read_text())
    samples = int(opt["--samples"])
    plan = json.loads(frames_path.read_text())
    cars, frames = plan["cars"], plan["frames"]
    outdir.mkdir(parents=True, exist_ok=True)
    index_path = outdir / "index.json"
    head = {"format": 1, **meta, "dpr": DPR, "samples": samples, "cars": cars}
    old = json.loads(index_path.read_text()) if index_path.is_file() else {}
    same = all(old.get(k) == v for k, v in head.items() if k != "camera")
    done = {f["file"]: f for f in old.get("frames", [])} if same else {}
    probe = Path(bpy.app.tempdir or "/tmp") / "house3d-stills-probe.jpg"
    for car in cars:
        todo = [f for f in frames if f["files"][car] not in done]
        if not todo:
            continue
        scene = Scene(export / car, meta["size"], samples)
        head["camera"] = scene.man["home"]
        last = {}
        for f in todo:
            name, t0 = f["files"][car], time.time()
            scene.set_frame(f)
            bpy.ops.render.render()
            exposure, p50 = scene.fit_exposure(f, last.get(f["sky"], f["exposure"]), probe)
            last[f["sky"]] = exposure
            scene.save(outdir / name, exposure)
            done[name] = {
                **{k: f[k] for k in ("sky", "az", "alt", "night") if k in f},
                "car": car,
                "file": name,
                "exposure": round(exposure, 3),
                "snow": None if p50 is None else round(p50, 1),
            }
            print(
                f"house3d-stills: {name} exposure {exposure:.2f} snow p50 {p50} {time.time() - t0:.0f} s"
            )
            index = {**head, "frames": sorted(done.values(), key=lambda x: x["file"])}
            index_path.write_text(json.dumps(index, indent=1))
    print("house3d-stills: wrote", index_path)


if __name__ == "__main__":
    main(sys.argv)
