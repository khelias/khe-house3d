"""Bake a one-storey house's light in Blender Cycles; scripts/house3d-bake-light.sh runs it. Winter is
here; house3d_bake_seasons.py has what spring, summer and autumn change in it, and house3d_bake.py
starts either.

EXPORT is one car state of scripts/house3d-stills-export.mjs, its car parked; MODEL_JSON the card's
model; ROOF_JSON the roofs' height over a grid (the shell script asks the engine). Every dimension
is read from those three. The scene is the engine's own geometry, split by what the engine says a
mesh belongs to (its lift band, group and mover), on a dark plinth under soft snow:

  house  what stands still under the roof     lid   what lifts with it, and the roof's snow
  land   plinth, snow bed, hedges             car, gate-*, trees   one mesh each, so each can go
  blocks the neighbours, with --with surroundings

Each part gets a lightmap uv, and one PNG per state in STATES: day and night with the roof on, the
night with the rooms dark, and the same three for what the open house shows. The glass and the
LEDs are left to the engine, which draws them live, and so are the lamps a marker switches.
OUTDIR gets <part>-<state>.png, geo.bin (uint16 positions and uvs, int8 rooms, uint32 indices) and
geo.json, whose `holds` names what --with put in: the future layer joins the parts above, lit by
its own bulbs, strips and tub, and the neighbours are plain blocks, snowy in winter; its `season` names one that
is not winter. Seeds are fixed: two runs give the same geometry and pictures that differ only by the
GPU's rounding (under 0.4 of 255 in the mean).
"""

import json
import math
import random
import time
from typing import NamedTuple

import bmesh
import bpy
import mathutils
import numpy as np
from house3d_stills import Export

STATES = ("day", "night", "dark")
# the engine draws these itself, or the plinth's snow and hedges stand in for them
DROP = {
    "lawn", "outside", "farSnow", "snow", "dust", "hedgeUnder", "hedgeWinter", "hedgeCard", "tuft",
    "leafCard", "birchCard", "bareCard", "needleCard", "cable", "neighbour", "neighbourRoof", "road",
    "frondCard",
}  # fmt: skip
SEE_THROUGH = {"glass", "net", "mesh", "sheer"}
MARGIN, CORNER, PLINTH = 2.0, 1.5, 1.9  # the plinth past the lot, its corners, its height
HEDGE_H, HEDGE_W = 1.6, 0.8  # the engine's (src/compiler/build/winter-snow.ts)
SNOW = (0.86, 0.89, 0.93)
TIMBER = (0.09, 0.049, 0.032)  # the top board of a clad planter
WARM = (1.0, 0.64, 0.29)
# a room number this much higher is a surface outside that takes the room's light (set.ts OUTSIDE)
OUTSIDE = 64
NEAR = 4.0  # a window's light on the snow is lost past this many metres
BLOCK_GAP = 0.8  # a neighbour stops this far from the plinth
# what the winter sky shows in the solar panels' glass, linear RGB: without the mirror light they bake black
PANEL_SKY = (0.028, 0.034, 0.044)
PANEL_MARGIN = 0.15  # the roof's snow stays off a panel field and this much round it
FADE = 0.27  # where the engine starts to fade the floor, of its side from the middle (theme.ts)
# Tulevik's light at night, in watts: a bulb every half metre, a tub's water, a store's strip and a
# walk's strip per lamp
BULB_W, TUB_W, STORE_W, WALK_W = 4.2, 9.0, 7.0, 1.2
STRING = (1.0, 0.6, 0.27)  # the colour of its bulbs and walk strips


class Daylight(NamedTuple):
    floor: tuple  # the plain round the plinth
    sky: tuple
    sky_strength: float
    sun: float
    sun_color: tuple
    altitude: float  # the sun's, in degrees
    exposure: float
    room: float  # the rooms' lamps, seen through the windows


class Moonlight(NamedTuple):
    floor: tuple
    sky: tuple
    sky_strength: float
    moon: float
    softness: float  # the moon's shadows, in degrees


WINTER = {
    "day": Daylight((0.4, 0.51, 0.64), (0.5, 0.67, 0.95), 0.8, 6.5, (1, 0.74, 0.48), 14, 0.05, 9),
    "night": Moonlight((0.03, 0.048, 0.095), (0.13, 0.22, 0.5), 0.24, 0.16, 8),
}


def to_blender(x, y, z):
    return (x, -z, y)


def rounded(x0, x1, z0, z1, r, n=10):
    out = []
    for cx, cz, start in ((x1 - r, z1 - r, 0), (x0 + r, z1 - r, 90), (x0 + r, z0 + r, 180), (x1 - r, z0 + r, 270)):  # fmt: skip
        for k in range(n + 1):
            t = math.radians(start + 90 * k / n)
            out.append((cx + r * math.cos(t), cz + r * math.sin(t)))
    return out


def inside(p, poly):
    x, z, hit = p[:, 0], p[:, 1], np.zeros(len(p), bool)
    for (x1, z1), (x2, z2) in zip(poly, poly[1:] + poly[:1]):
        if z1 != z2:
            hit ^= ((z1 > z) != (z2 > z)) & (x < (x2 - x1) * (z - z1) / (z2 - z1) + x1)
    return hit


def nearest(p, poly):
    """Each point's distance to the polygon's edge, and the point on it."""
    best, at = np.full(len(p), 1e9), np.zeros((len(p), 2))
    for a, b in zip(poly, poly[1:] + poly[:1]):
        a, d = np.array(a, float), np.array(b, float) - np.array(a, float)
        t = np.clip(((p - a) @ d) / max(d @ d, 1e-9), 0, 1)
        q = a + t[:, None] * d
        e = np.linalg.norm(p - q, axis=1)
        near = e < best
        best[near], at[near] = e[near], q[near]
    return best, at


def ripple(x, z):
    return (
        np.sin(x * 0.55 + z * 0.31)
        + np.sin(z * 0.47 - x * 0.23 + 1.7)
        + 0.6 * np.sin(x * 1.3 + 2) * np.sin(z * 1.1 + 0.5)
        + 0.35 * np.sin(x * 2.9 + z * 2.1)
    ) / 3


def bank(d):
    """How high the roof's snow stands, 0 to 1, this far in from an edge."""
    return np.sqrt(1 - (1 - np.clip(d / 0.34, 0, 1)) ** 2)


def rect(q):
    return [(q[0], q[1]), (q[2], q[1]), (q[2], q[3]), (q[0], q[3])]


def polygon(s):
    """A plan shape as the model writes it: a rect [x0, z0, x1, z1] or a list of points."""
    return rect(s) if isinstance(s[0], (int, float)) else [tuple(p) for p in s]


def clip(poly, axis, edge, sign):
    """The part of a polygon where sign * (p[axis] - edge) >= 0 (Sutherland-Hodgman)."""
    out = []
    for a, b in zip(poly, poly[1:] + poly[:1]):
        da, db = sign * (a[axis] - edge), sign * (b[axis] - edge)
        if da >= 0:
            out.append(a)
        if (da >= 0) != (db >= 0):
            t = da / (da - db)
            out.append((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t))
    return out


def area(poly):
    return abs(sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(poly, poly[1:] + poly[:1]))) / 2


def off_plinth(poly, box):
    """A neighbour's outline, cut back to the side it mostly stands on where it meets the plinth."""
    x0, x1, z0, z1 = box
    sides = (
        (0, x0 - BLOCK_GAP, -1),
        (0, x1 + BLOCK_GAP, 1),
        (1, z0 - BLOCK_GAP, -1),
        (1, z1 + BLOCK_GAP, 1),
    )
    within = poly
    for axis, edge, sign in sides:
        within = clip(within, axis, edge, -sign)
    if area(within) < 1e-6:
        return poly
    return max((clip(poly, *side) for side in sides), key=area)


def surface(name, color, rough, noise=None, snow_from=None, bump=None):
    """A plain material: a colour, mottled to a second one, white where it faces up."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt, link = m.node_tree, m.node_tree.links.new
    b, tc = nt.nodes["Principled BSDF"], nt.nodes.new("ShaderNodeTexCoord")
    b.inputs["Roughness"].default_value = rough
    b.inputs["Base Color"].default_value = (*color, 1)

    def noisy(scale, detail):
        n = nt.nodes.new("ShaderNodeTexNoise")
        n.inputs["Scale"].default_value, n.inputs["Detail"].default_value = scale, detail
        link(tc.outputs["Object"], n.inputs["Vector"])
        return n.outputs["Fac"]

    out = None
    if noise:
        ramp = nt.nodes.new("ShaderNodeValToRGB")
        for e, at, c in zip(ramp.color_ramp.elements, (0.35, 0.68), (color, noise[1])):
            e.position, e.color = at, (*c, 1)
        link(noisy(noise[0], 6), ramp.inputs[0])
        out = ramp.outputs[0]
    if snow_from is not None:
        g, sep = nt.nodes.new("ShaderNodeNewGeometry"), nt.nodes.new("ShaderNodeSeparateXYZ")
        link(g.outputs["Normal"], sep.inputs[0])
        up = nt.nodes.new("ShaderNodeMapRange")
        up.inputs["From Min"].default_value = snow_from
        up.inputs["From Max"].default_value = snow_from + 0.18
        link(sep.outputs[2], up.inputs[0])
        mix = nt.nodes.new("ShaderNodeMix")
        mix.data_type = "RGBA"
        mix.inputs["A"].default_value, mix.inputs["B"].default_value = (*color, 1), (*SNOW, 1)
        link(up.outputs[0], mix.inputs["Factor"])
        if out:
            link(out, mix.inputs["A"])
        out = mix.outputs["Result"]
    if out:
        link(out, b.inputs["Base Color"])
    if bump:
        bp = nt.nodes.new("ShaderNodeBump")
        bp.inputs["Strength"].default_value, bp.inputs["Distance"].default_value = bump[1], 0.05
        link(noisy(bump[0], 8), bp.inputs["Height"])
        link(bp.outputs[0], b.inputs["Normal"])
    return m


def outwards(ob):
    """Its faces turned to look out: one that looks inwards bakes black."""
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(ob.data)
    bm.free()


def welded(rows, columns):
    """The quads of a sheet of `rows` + 1 lines of `columns` points each, as from_pydata takes them."""
    return [
        [i * columns + k, (i + 1) * columns + k, (i + 1) * columns + k + 1, i * columns + k + 1]
        for i in range(rows)
        for k in range(columns - 1)
    ]


class Bake:
    season, light = "winter", WINTER
    # whether the sky's sheen on what it lights is baked too, as seen from straight ahead
    sheen = False
    # a branch grown this many times over is not drawn: every one is in winter
    twigs = 6

    def __init__(self, export, model, roof, out, res, samples, trees, holds):
        self.model, self.site, self.roof, self.out = model, model["site"], roof, out
        self.res, self.holds = res, holds
        self.indoor = [(i, r) for i, r in enumerate(model["rooms"]) if r.get("floor") != "paving"]
        s = self.s = Export(export, samples, "AgX - Medium High Contrast")
        sc = self.sc = s.sc
        sc.cycles.use_adaptive_sampling = False
        sc.cycles.seed = 1
        for m in s.mats:
            # the bake takes no mirror light, so a metal has only its colour to show
            m.node_tree.nodes["Principled BSDF"].inputs["Metallic"].default_value = 0
        items = model["future"]["items"] if "future" in holds else []
        self.future = s.lights.get("future", {})
        self.panels = []  # (roof, the field on the plan)
        for i, it in enumerate(items):
            if i in self.future.get("panels", []):
                w, d = it["size"][::-1] if it.get("rot", 0) % 180 else it["size"]
                x, z = it["pos"]
                w, d = w / 2 + PANEL_MARGIN, d / 2 + PANEL_MARGIN
                self.panels.append((it["roof"], rect((x - w, z - d, x + w, z + d))))
        self.planted = self.site.get("trees", []) if trees else []
        self.parts = {}
        self.engine_parts()
        self.materials()
        self.plan()
        self.reach = 0  # how far the farthest block stands from the plinth's middle
        if "surroundings" in holds:
            self.blocks()
        self.bed()
        for a, b in self.site.get("hedges", []):
            self.hedge(a, b)
        self.trees()
        self.planters()
        self.roof_snow()
        self.lights()
        self.join()

    # ---- the engine's own geometry, by what it belongs to
    def engine_parts(self):
        mats, groups = self.s.man["materials"], {}
        skip = {"surroundings", "icicles", "fans", "trees"}
        if "future" not in self.holds:
            skip.add("future")
        elif not self.sheen:
            self.s.mats.append(surface("panel", PANEL_SKY, 0.4))
            mats.append({"role": "panel", "vc": False})
            for e in self.s.man["meshes"]:
                if e["group"] == "future":
                    black = [mats[m]["role"] == "blackGlass" for m in e["mats"]]
                    e["mats"] = [len(mats) - 1 if b else m for b, m in zip(black, e["mats"])]
        for e in self.s.man["meshes"]:
            if e["group"] in skip:
                continue
            part = (
                ("car" if e["mover"] == "car" else f"gate-{e['mover']}")
                if e["mover"]
                else "lid" if e["band"] >= 0 else "house"
            )  # fmt: skip
            index = np.frombuffer(self.s.blob, np.uint32, e["idxN"], e["idx"])
            for clear in (False, True):
                kept, spans, at = [], [], 0
                for start, count, mi in e["groups"]:
                    role = mats[e["mats"][mi]]["role"]
                    if role in DROP or (role in SEE_THROUGH) != clear:
                        continue
                    kept.append(index[start : start + count])
                    spans.append([at, count, mi])
                    at += count
                if not kept:
                    continue
                piece = {**e, "index": np.concatenate(kept), "groups": spans}
                groups.setdefault(f"glass-{part}" if clear else part, []).append(piece)
        for name, entries in groups.items():
            ob = self.s.build(name, entries, "CORNER")
            # a flat-shaded box keeps its corners, and shared corners make the uv islands whole
            bm = bmesh.new()
            bm.from_mesh(ob.data)
            bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
            bm.to_mesh(ob.data)
            bm.free()
            ob.data.polygons.foreach_set("use_smooth", [False] * len(ob.data.polygons))
            self.parts[name] = [ob]

    def materials(self):
        self.ground_m = surface("bed", SNOW, 0.62, bump=(3.0, 0.18))
        self.hedge_m = surface("hedge", (0.018, 0.04, 0.02), 0.9, (9, (0.055, 0.095, 0.042)), 0.62)
        self.bark_m = surface("bark", (0.06, 0.043, 0.034), 0.9, snow_from=0.55)
        self.birch_m = surface("birch", (0.62, 0.6, 0.56), 0.7, (5, (0.1, 0.09, 0.08)), 0.7)
        self.timber_m = surface("timber", TIMBER, 0.7, snow_from=0.55)
        self.plinth_m = surface("plinth", (0.03, 0.022, 0.018), 0.42, (1.2, (0.05, 0.035, 0.027)))
        self.floor_m = surface("floor", (0.5, 0.5, 0.5), 0.9)
        # what takes the floor's colour of the state, and how much lighter
        self.as_floor = [(self.floor_m, {"day": 1, "night": 1})]
        self.block_m = surface("block", (0.60, 0.66, 0.74), 0.8, snow_from=0.7)

    def add(self, part, name, verts, faces, material, smooth=True):
        me = bpy.data.meshes.new(name)
        me.from_pydata(verts, [], faces)
        me.materials.append(material)
        me.update()
        me.polygons.foreach_set("use_smooth", [smooth] * len(me.polygons))
        ob = bpy.data.objects.new(name, me)
        self.sc.collection.objects.link(ob)
        self.parts.setdefault(part, []).append(ob)
        return ob

    # ---- the plan: the lot with a margin, and what the snow bed leaves clear
    def plan(self):
        site, walls = self.site, self.model["walls"]
        porch = [site["porch"]] if site.get("porch") else []
        self.clear = [polygon(s) for s in site.get("paving", []) + site.get("decks", []) + porch]
        self.clear += [rect(q) for q in self.future.get("clear", [])]
        lot = site.get("lot") or [p for w in walls for p in (w["a"], w["b"])]
        pts = np.array(lot, float)
        # paving may run on past the lot, out through its gate: the plinth holds it all the same
        paved = np.array([*lot, *(p for poly in self.clear for p in poly)], float)
        (x0, z0) = np.minimum(pts.min(0) - MARGIN, paved.min(0) - 0.4)
        (x1, z1) = np.maximum(pts.max(0) + MARGIN, paved.max(0) + 0.4)
        self.box = (x0, x1, z0, z1)
        self.edge = rounded(x0, x1, z0, z1, CORNER)
        self.covered = [polygon(o) for r in self.roof if r["garage"] for o in r["outlines"]]
        self.eaves = [polygon(o) for r in self.roof if not r["garage"] for o in r["outlines"]]
        bm = bmesh.new()
        face = bm.faces.new([bm.verts.new(to_blender(x, -PLINTH, z)) for x, z in self.edge])
        top = bmesh.ops.extrude_face_region(bm, geom=[face])["geom"]
        for v in top:
            if isinstance(v, bmesh.types.BMVert):
                v.co.z = -0.06
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        rim = [e for e in bm.edges if all(abs(v.co.z + 0.06) < 1e-6 for v in e.verts)]
        bmesh.ops.bevel(bm, geom=rim, offset=0.1, segments=4, profile=0.5, affect="EDGES")
        me = bpy.data.meshes.new("plinth")
        bm.to_mesh(me)
        bm.free()
        me.materials.append(self.plinth_m)
        ob = bpy.data.objects.new("plinth", me)
        self.sc.collection.objects.link(ob)
        self.parts["land"] = [ob]
        under = rounded(x0 + 0.2, x1 - 0.2, z0 + 0.2, z1 - 0.2, CORNER)
        flat = [to_blender(x, -0.035, z) for x, z in under]
        self.add("land", "under", flat, [list(reversed(range(len(flat))))], self.ground_m, False)

    def blocks(self):
        """The neighbours from the model's surroundings, at their full height with rounded edges."""
        x0, x1, z0, z1 = self.box
        middle = ((x0 + x1) / 2, (z0 + z1) / 2)
        for b in self.model["surroundings"]["buildings"]:
            poly = off_plinth([tuple(p) for p in b["outline"]], self.box)
            poly = [p for p, q in zip(poly, poly[1:] + poly[:1]) if math.dist(p, q) > 1e-3]
            if len(poly) < 3 or area(poly) < 1:
                continue
            bm = bmesh.new()
            face = bm.faces.new([bm.verts.new(to_blender(x, -PLINTH, z)) for x, z in poly])
            for g in bmesh.ops.extrude_face_region(bm, geom=[face])["geom"]:
                if isinstance(g, bmesh.types.BMVert):
                    g.co.z = b["height"]
            bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
            rim = [e for e in bm.edges if all(v.co.z > 0.1 - PLINTH for v in e.verts)]
            bmesh.ops.bevel(
                bm,
                geom=rim,
                offset=0.35,
                segments=5,
                profile=0.5,
                affect="EDGES",
                clamp_overlap=True,
            )
            me = bpy.data.meshes.new("block")
            bm.to_mesh(me)
            bm.free()
            me.materials.append(self.block_m)
            ob = bpy.data.objects.new("block", me)
            self.sc.collection.objects.link(ob)
            self.parts.setdefault("blocks", []).append(ob)
            self.reach = max(self.reach, *(math.dist(p, middle) for p in poly))

    def bed(self, step=0.24):
        """What lies on the plinth: a sheet that stays off what is kept clear and goes under the rooms."""
        x0, x1, z0, z1 = self.box
        xs, zs = np.arange(x0 - 0.1, x1 + 0.2, step), np.arange(z0 - 0.1, z1 + 0.2, step)
        gx, gz = np.meshgrid(xs, zs)
        p = np.stack([gx.ravel(), gz.ravel()], 1)
        rim = self.rim = rounded(x0 + 0.12, x1 - 0.12, z0 + 0.12, z1 - 0.12, CORNER)
        d, at = np.full(len(p), 1e9), np.zeros((len(p), 2))
        for poly in self.clear + self.covered:
            e, q = nearest(p, poly)
            e = np.where(inside(p, poly), -e, e)
            near = e < d
            d[near], at[near] = e[near], q[near]
        eaves = self.outside(p, self.eaves)
        rooms = self.outside(p, [rect(q) for _, r in self.indoor for q in r["rects"]])
        edge, on_rim = nearest(p, rim)
        within = inside(p, rim)
        h = self.bed_height(p, d, edge, eaves, rooms)
        outer = ~within & (edge < step * 1.45)
        p[outer], h[outer] = on_rim[outer], -0.07
        inner = (d < 0) & (d > -step * 1.45)
        p[inner], h[inner] = at[inner], -0.02
        keep = ((d >= 0) | inner) & (within | outer)
        self.sheet("land", "bed", p, h, keep, len(xs), len(zs))

    def bed_height(self, p, d, edge, eaves, rooms):
        """The snow's height at each point, by how far it is from the cleared ground, the rim, the eaves
        and the rooms."""
        t = np.clip(np.minimum(d, eaves + 0.3) / 0.55, 0, 1)
        wave = ripple(p[:, 0], p[:, 1])
        h = 0.02 + 0.26 * np.sqrt(1 - (1 - t) ** 2) + 0.055 * wave * t
        # the shovelled bank beside what is kept clear
        h += np.exp(-(((d - 0.75) / 0.42) ** 2)) * 0.1 * (0.7 + 0.6 * ripple(*(p * 1.7).T))
        h *= np.sqrt(np.clip(edge / 0.3, 0, 1))
        # no snow indoors: it goes under the floor inside the walls
        return np.where(rooms < 0.2, -0.06, h * np.clip((rooms - 0.2) / 0.25, 0, 1))

    def outside(self, p, polys):
        """How far outside the nearest polygon each point is, less than 0 inside one."""
        best = np.full(len(p), 1e9)
        for poly in polys:
            e, _ = nearest(p, poly)
            best = np.minimum(best, np.where(inside(p, poly), -e, e))
        return best

    def sheet(self, part, name, p, y, keep, nx, nz):
        ids = np.full(len(p), -1)
        ids[keep] = np.arange(keep.sum())
        g = ids.reshape(nz, nx)
        quads = np.stack([g[:-1, :-1], g[1:, :-1], g[1:, 1:], g[:-1, 1:]], -1).reshape(-1, 4)
        faces = quads[(quads >= 0).all(1)].tolist()
        verts = [to_blender(a, h, b) for (a, b), h in zip(p[keep], y[keep])]
        self.add(part, name, verts, faces, self.ground_m)

    def roof_snow(self, inset=0.1, thick=0.24):
        """A soft layer on every roof: its top from the engine's own roof heights."""
        for k, r in enumerate(self.roof):
            nx, nz, outlines = r["nx"], r["nz"], [polygon(o) for o in r["outlines"]]
            p, top = np.array(r["points"], float), np.array(r["heights"], float)
            within = np.any([inside(p, o) for o in outlines], axis=0)
            # wings are one roof: the edge of one inside another is no edge
            rim = np.array([
                q
                for o in outlines
                for a, b in zip(o, o[1:] + o[:1])
                for q in np.linspace(a, b, max(2, int(math.dist(a, b) / 0.05)))
            ])  # fmt: skip
            hidden = [self.outside(rim, [w]) < -1e-3 for w in outlines]
            rim = rim[~np.any(hidden, axis=0)]
            gap = np.linalg.norm(p[:, None] - rim[None], axis=2)
            at, d = rim[gap.argmin(1)], gap.min(1)
            e = np.where(within, d, -d) - inset
            # a panel field is one more edge the snow banks up to
            for field in [q for roof, q in self.panels if roof == r["id"]]:
                beside, on = nearest(p, field)
                beside = np.where(inside(p, field), -beside, beside)
                closer = beside < e
                e[closer], at[closer] = beside[closer], on[closer]
            near = (e < 0) & (e > -r["step"] * 1.45)
            middle = rim.mean(0)
            p[near] = at[near] + (middle - at[near]) * 0.004
            e[near] = 0
            h = thick * bank(e) * (1 + 0.16 * ripple(*(p * 1.2).T))
            self.sheet("lid", f"roofsnow{k}", p, top + h + 0.005, e > -1e-3, nx, nz)

    # ---- the garden
    def hedge(self, a, b):
        a, b = np.array(a, float), np.array(b, float)
        length = float(np.linalg.norm(b - a))
        if length < 0.05:
            return
        u = (b - a) / length
        side = np.array([-u[1], u[0]])
        rng = np.random.default_rng(int(abs(a[0] * 31 + a[1] * 17) * 10))
        n, step, half = max(2, int(length / 0.17) + 1), 0.17, HEDGE_W / 2
        left = [(-half, y) for y in np.arange(0, HEDGE_H - 0.12, step)]
        for k in range(5):
            t = math.radians(180 - 45 * k / 2)
            left.append((-half + 0.14 + 0.14 * math.cos(t), HEDGE_H - 0.14 + 0.14 * math.sin(t)))
        flat = [(q, HEDGE_H) for q in np.arange(-half + 0.2, half - 0.15, step)]
        profile = left + flat + [(-q, y) for q, y in reversed(left)]
        m, verts = len(profile), []
        for i in range(n + 1):
            c, k = a + u * length * i / n, 0.93 if i in (0, n) else 1.0
            for q, y in profile:
                j = rng.normal(0, 0.022, 3)
                g = c + side * (q * k + j[0]) + u * j[1]
                verts.append(to_blender(g[0], y + j[2] * (y > 0.05), g[1]))
        faces = [list(range(m)), [n * m + k for k in reversed(range(m))], *welded(n, m)]
        ob = self.add("land", "hedge", verts, faces, self.hedge_m)
        outwards(ob)
        self.hedge_top(a, u, side, length)

    def hedge_top(self, a, u, side, length):
        """The snow along the hedge."""
        half, n, m, verts = HEDGE_W / 2, max(2, int(length / 0.17) + 1), 9, []
        for i in range(n + 1):
            c, end = a + u * length * i / n, min(1, min(i, n - i) * length / n / 0.25) ** 0.5
            lift = 0.2 + 0.05 * float(ripple(c[0] * 2, c[1] * 2))
            for k in range(m):
                t = math.pi * k / (m - 1)
                g = c + side * (half + 0.03) * math.cos(t) * (0.75 + 0.25 * end)
                y = HEDGE_H - 0.05 + lift * max(0.0, math.sin(t)) ** 0.6 * end
                verts.append(to_blender(g[0], y, g[1]))
        self.add("land", "hedgecap", verts, welded(n, m), self.ground_m)

    def trees(self):
        for t in self.planted:
            self.tree(t, random.Random(str(t["id"])))

    def tree(self, t, rng):
        birch, height = t["kind"] == "birch", float(t["height"])
        verts, faces, V = [], [], mathutils.Vector
        depths = []  # each face's: how many times over its branch has grown

        def tube(p, q, r0, r1, n, depth=0):
            ax = (q - p).normalized()
            s1 = ax.orthogonal().normalized()
            s2, first = ax.cross(s1), len(verts)
            for c, r in ((p, r0), (q, r1)):
                for k in range(n):
                    w = 2 * math.pi * k / n
                    verts.append(tuple(c + s1 * r * math.cos(w) + s2 * r * math.sin(w)))
            for k in range(n):
                j = (k + 1) % n
                faces.append([first + k, first + j, first + n + j, first + n + k])
                depths.append(depth)

        def grow(p, d, length, r, depth):
            for i in range(3):
                bend = V([rng.gauss(0, 0.11) for _ in range(3)])
                lift = 0.05 if depth < 4 else -0.05 if birch else 0.02
                d = (d + bend + V((0, 0, lift))).normalized()
                q, r2 = p + d * length / 3, r * (0.86 if i < 2 else 0.72)
                tube(p, q, r, r2, 7 if depth < 2 else 4 if depth < 4 else 3, depth)
                p, r = q, r2
                if depth < 5 and (i > 0 or depth > 0):
                    for _ in range(2 if depth > 1 else 1):
                        ax = d.orthogonal().normalized()
                        ax.rotate(mathutils.Quaternion(d, rng.uniform(0, 6.28)))
                        nd = (d * math.cos(0.75) + ax * math.sin(0.75)).normalized()
                        if rng.random() < 0.7:
                            grow(p, nd, length * rng.uniform(0.55, 0.75), r * 0.6, depth + 1)
            if depth < 5:
                grow(p, d, length * 0.72, r * 0.9, depth + 1)

        foot = V(to_blender(t["pos"][0], 0, t["pos"][1]))
        if birch:
            p, r, n = foot, 0.025 * height, 9
            for i in range(n):
                lean = V((rng.gauss(0, 0.05), rng.gauss(0, 0.05), 1))
                q = p + lean * height / n
                tube(p, q, r, r * 0.86, 9)
                p, r = q, r * 0.86
                for _ in range(3 if i > 1 else 0):
                    w = rng.uniform(0, 6.28)
                    d = V((math.cos(w) * 0.8, math.sin(w) * 0.8, 0.75)).normalized()
                    grow(p, d, (1.5 - 0.11 * i) * height / 4, r * 0.42, 3)
        else:
            grow(foot, V((0, 0, 1)), height * 0.3, 0.021 * height + 0.02, 0)
        # grown freely, then spread to the crown the model gives it
        x, y = foot.x, foot.y
        reach = max(math.hypot(v[0] - x, v[1] - y) for v in verts)
        k = max(0.6, min(1.6, float(t["crown"]) / 2 / max(reach, 1e-6)))
        verts = [(x + (v[0] - x) * k, y + (v[1] - y) * k, v[2]) for v in verts]
        self.leaves(t, verts)
        faces = [f for f, d in zip(faces, depths) if d < self.twigs]
        material = self.birch_m if birch else self.bark_m
        self.add("trees", f"tree-{t['id']}", verts, faces, material)

    def leaves(self, t, verts):
        """None in winter."""

    def planters(self):
        """A clad planter's timber top, and a row of shrubs in a low one, whose ferns the engine draws
        as see-through cards."""
        for k, p in enumerate(self.site.get("planters", [])):
            (x0, z0, x1, z1), top = p["rect"], p["y"][1]
            if p.get("finish") == "cladding":
                verts = [
                    to_blender(x, y, z)
                    for y in (top - 0.03, top + 0.01)
                    for x, z in rect((x0 - 0.02, z0 - 0.02, x1 + 0.02, z1 + 0.02))
                ]
                faces = [[0, 1, 2, 3], [7, 6, 5, 4]]
                faces += [[i, i + 4, (i + 1) % 4 + 4, (i + 1) % 4] for i in range(4)]
                ob = self.add("land", "top", verts, faces, self.timber_m, False)
                outwards(ob)
            if p.get("plant") == "low":
                self.shrubs((x0, z0, x1, z1), top, k)

    def shrubs(self, q, top, k):
        (x0, z0, x1, z1), rng = q, random.Random(k)
        side, length, along = min(x1 - x0, z1 - z0), max(x1 - x0, z1 - z0), x1 - x0 >= z1 - z0
        n = max(1, round(1.35 * length / side))
        for i in range(n):
            r = side * rng.uniform(0.42, 0.58)
            # the end ones stay inside the planter's ends
            t = min(max((i + rng.uniform(0.3, 0.7)) / n, r / length), 1 - r / length)
            x, z = (x0 + t * length, (z0 + z1) / 2) if along else ((x0 + x1) / 2, z0 + t * length)
            bm = bmesh.new()
            bmesh.ops.create_icosphere(bm, subdivisions=3, radius=r)
            for v in bm.verts:
                v.co *= rng.uniform(0.9, 1.1)
            foot = mathutils.Vector(to_blender(x, top + 0.3 * r, z))
            # none of it below the rim, where it would come out through the sides
            verts = [(*(v.co + foot).xy, max(v.co.z + foot.z, top)) for v in bm.verts]
            faces = [[v.index for v in f.verts] for f in bm.faces]
            bm.free()
            self.add("land", "shrub", verts, faces, self.hedge_m)
            # leaves of their own seed: the shrubs stand alike in every season
            self.shrub_leaves(foot, r, random.Random(f"{k} {i}"))

    def shrub_leaves(self, middle, r, rng):
        """None in winter."""

    # ---- the light
    def lights(self):
        self.rooms, ceiling = [], float(self.model["ceiling"])
        for _, r in self.indoor:
            q = max(r["rects"], key=lambda k: (k[2] - k[0]) * (k[3] - k[1]))
            lamp = bpy.data.lights.new("room", "AREA")
            lamp.size, lamp.color = 1.2, WARM
            ob = bpy.data.objects.new("room", lamp)
            ob.location = to_blender((q[0] + q[2]) / 2, ceiling - 0.18, (q[1] + q[3]) / 2)
            self.sc.collection.objects.link(ob)
            self.rooms.append((ob, max(2.5, min((q[2] - q[0]) * (q[3] - q[1]), 22))))

        # what hangs from the roof goes with it; the garden's own strings stay
        def key(v):
            return {tuple(v[i : i + 3]) for i in range(0, len(v), 3)}

        leds, up = self.s.lights["leds"], self.s.lights["roofLeds"]
        low = [c for q in sorted(key(leds) - key(up)) for c in q]
        self.roof_leds = self.s.led_object("roof-leds", up)
        self.s.led_object("garden-leds", low)
        for name in [n for n in self.parts if n.startswith("glass-")]:
            for ob in self.parts[name]:
                ob.hide_render = True  # drawn live; the bake lets the light through
        far = 600
        square = [to_blender(x, -PLINTH - 0.02, z) for x, z in rect((-far, -far, far, far))]
        self.add("backdrop", "far", square, [[0, 1, 2, 3]], self.floor_m, False)
        x0, x1, z0, z1 = self.box
        cx, cz, r = (x0 + x1) / 2, (z0 + z1) / 2, 1.5 * max(x1 - x0, z1 - z0)
        # its fade starts past the farthest block, and its lightmap grows with it
        grown = max(r, self.reach / (2 * FADE))
        self.floor_res = self.res // 4
        if grown > r:
            self.floor_res = min(self.res, 4 * math.ceil(self.floor_res * grown / r / 4))
            r = grown
        near = rect((cx - r, cz - r, cx + r, cz + r))
        self.floor = near
        square = [to_blender(x, -PLINTH, z) for x, z in reversed(near)]
        self.add("floor", "floor", square, [[0, 1, 2, 3]], self.floor_m, False)
        world = bpy.data.worlds.new("w")
        world.use_nodes = True
        self.sc.world, self.sky = world, world.node_tree.nodes["Background"]
        self.sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
        self.sc.collection.objects.link(self.sun)
        self.tulevik()

    def tulevik(self):
        """The future layer's own lights: its glows are not exported, the engine draws them live."""
        self.lamps, self.bulb = [], None

        def lamp(at, watt, color, radius):
            light = bpy.data.lights.new("tulevik", "POINT")
            light.color, light.shadow_soft_size = color, radius
            ob = bpy.data.objects.new("tulevik", light)
            ob.location = to_blender(*at)
            self.sc.collection.objects.link(ob)
            self.lamps.append((light, watt))

        bulbs = self.future.get("bulbs", [])
        if bulbs:
            m = bpy.data.materials.new("bulb")
            m.use_nodes = True
            b = m.node_tree.nodes["Principled BSDF"]
            b.inputs["Emission Color"].default_value = (*STRING, 1)
            self.bulb = b.inputs["Emission Strength"]
        for x, y, z in bulbs:
            bpy.ops.mesh.primitive_ico_sphere_add(
                subdivisions=2, radius=0.05, location=to_blender(x, y, z)
            )
            bpy.context.object.data.materials.append(m)
            lamp((x, y - 0.08, z), BULB_W, STRING, 0.05)
        for x, y, z in self.future.get("tubs", []):  # over the water, just above the rim
            lamp((x, y + 0.267, z), TUB_W, (0.25, 0.6, 1), 0.3)
        for s in self.future.get("strips", []):
            (x, y, z), (hx, hz), (ox, oz) = s["at"], s["half"], s["out"]
            if s["kind"] == "woodstore":
                lamp((x, y - 0.1, z), STORE_W, (1, 0.62, 0.3), 0.1)
                continue
            n = max(1, round(2 * math.hypot(hx, hz) / 0.6))
            for k in range(n):
                t = (2 * k + 1) / n - 1
                at = (x + t * hx + 0.01 * ox, 0.12, z + t * hz + 0.01 * oz)
                lamp(at, WALK_W, STRING, 0.03)

    def aim(self, ob, d):
        ob.rotation_euler = mathutils.Vector(d).to_track_quat("-Z", "Y").to_euler()

    def state(self, name, lid):
        sun, sky = self.sun.data, self.sky.inputs
        when = "day" if name == "day" else "night"
        k = self.light[when]
        for m, lighter in self.as_floor:
            color = m.node_tree.nodes["Principled BSDF"].inputs["Base Color"]
            color.default_value = (*(min(0.9, v * lighter[when]) for v in k.floor), 1)
        sky[0].default_value = (*k.sky, 1)
        sky[1].default_value = k.sky_strength
        if name == "day":
            sun.energy, sun.color, sun.angle = k.sun, k.sun_color, math.radians(1.6)
            el, az = math.radians(k.altitude), math.radians(42)
            down = -math.sin(el)
            self.aim(self.sun, (math.sin(az) * math.cos(el), math.cos(az) * math.cos(el), down))
            self.sc.view_settings.exposure, leds, room = k.exposure, 6, k.room if lid else 0
        else:
            sun.energy, sun.color, sun.angle = k.moon, (0.55, 0.7, 1), math.radians(k.softness)
            self.aim(self.sun, (0.45, 0.55, -0.72))
            self.sc.view_settings.exposure, leds, room = 0.9, 13, 15 if name == "night" else 0
        self.s.led.default_value = leds
        for light, watt in self.lamps:
            light.energy = 0 if name == "day" else watt
        if self.bulb:
            self.bulb.default_value = 1.5 if name == "day" else 25
        for ob, area in self.rooms:
            ob.data.energy = room * area
        for ob in [*self.parts["lid"], self.roof_leds]:
            ob.hide_render = not lid

    # ---- parts to one mesh each, unwrapped
    def join(self):
        for name, obs in self.parts.items():
            for ob in obs:
                if "UV" not in ob.data.uv_layers:
                    ob.data.uv_layers.new(name="UV")
            self.parts[name] = [self.merge(name, obs)]
        self.baked = [n for n in self.parts if not n.startswith("glass-") and n != "backdrop"]
        for name in self.baked:
            ob, t0 = self.parts[name][0], time.time()
            self.only(ob)
            lm = ob.data.uv_layers.new(name="LM")
            ob.data.uv_layers.active = lm
            ob.data.uv_layers["UV"].active_render = True
            if name == "floor":
                self.flat_uv(ob, lm)
                continue
            self.unwrap(angle_limit=math.radians(66), island_margin=0.0006)
            tris = len(ob.data.polygons)
            print(f"house3d-bake: {name} {tris} tris, unwrapped in {time.time() - t0:.0f} s")

    def merge(self, name, obs):
        bpy.ops.object.select_all(action="DESELECT")
        for ob in obs:
            ob.select_set(True)
        bpy.context.view_layer.objects.active = obs[0]
        if len(obs) > 1:
            bpy.ops.object.join()
        ob = obs[0]
        ob.name = name
        bm = bmesh.new()
        bm.from_mesh(ob.data)
        bmesh.ops.triangulate(bm, faces=bm.faces)
        bm.to_mesh(ob.data)
        bm.free()
        return ob

    def unwrap(self, **options):
        """Lays the active object's faces out on its active uv layer."""
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.select_all(action="SELECT")
        bpy.ops.uv.smart_project(
            area_weight=0, correct_aspect=False, scale_to_bounds=False, **options
        )
        bpy.ops.object.mode_set(mode="OBJECT")

    def flat_uv(self, ob, layer):
        """The floor's uv is its plan, so the engine can fade it out round its middle."""
        (x0, z0), (x1, z1) = self.floor[0], self.floor[2]
        for loop, uv in zip(ob.data.loops, layer.data):
            v = ob.data.vertices[loop.vertex_index].co
            uv.uv = ((v.x - x0) / (x1 - x0), (-v.y - z0) / (z1 - z0))

    def only(self, ob):
        bpy.ops.object.select_all(action="DESELECT")
        ob.select_set(True)
        bpy.context.view_layer.objects.active = ob

    def bake(self):
        self.bg = {}
        bk = self.sc.render.bake
        bk.use_pass_direct = bk.use_pass_indirect = bk.use_pass_diffuse = bk.use_pass_emit = True
        bk.use_pass_glossy, bk.use_pass_transmission = self.sheen, False
        bk.margin, bk.use_clear = 6, True
        size = {
            "house": self.res,
            "land": self.res,
            "lid": self.res // 2,
            "blocks": self.res // 2,
            "trees": self.res // 4,
            "floor": self.floor_res,
        }
        for lid in (True, False):
            for name in STATES:
                self.state(name, lid)
                # outside the house an open roof changes little: only the house has its own set
                for part in self.baked if lid else ["house"]:
                    side = size.get(part, self.res // 8)
                    self.one(part, f"{part}-{name}{'' if lid else '-open'}", side)

    def one(self, part, name, res):
        ob, t0 = self.parts[part][0], time.time()
        im = bpy.data.images.new(name, res, res, float_buffer=True)
        for m in ob.data.materials:
            nodes = m.node_tree.nodes
            target = nodes.get("BAKE") or nodes.new("ShaderNodeTexImage")
            target.name, target.image = "BAKE", im
            for n in nodes:
                n.select = n == target
            nodes.active = target
        # the car comes and goes: only its own pictures have it, and the engine draws its shade
        for name_, obs in self.parts.items():
            if name_ in ("car", "glass-car"):
                obs[0].hide_render = part != "car" or name_ != "car"
        self.only(ob)
        ob.data.uv_layers.active = ob.data.uv_layers["LM"]
        bpy.ops.object.bake(type="COMBINED")
        st = self.sc.render.image_settings
        st.file_format, st.color_mode = "PNG", "RGB"
        path = str(self.out / f"{name}.png")
        im.save_render(path, scene=self.sc)
        if part == "floor":
            seen = bpy.data.images.load(path)
            seen.colorspace_settings.name = "Non-Color"
            self.bg[name.removeprefix("floor-")] = self.far(seen, res)
            bpy.data.images.remove(seen)
        bpy.data.images.remove(im)
        print(f"house3d-bake: {name} {res} px {time.time() - t0:.0f} s", flush=True)

    def far(self, floor, res):
        """The floor's colour where the engine fades it into the page; its very edge bakes darker."""
        px = np.empty(res * res * 4, np.float32)
        floor.pixels.foreach_get(px)
        side = (np.arange(res) + 0.5) / res - 0.5
        out = np.hypot(side[:, None], side)
        ring = px.reshape(res, res, 4)[(out > 0.4) & (out < 0.48)]
        return [round(float(v), 4) for v in np.median(ring[:, :3], axis=0)]

    # ---- what the engine reads
    def windows(self):
        """Each room's glazed openings, their middle in the plan."""
        out = []
        for w in self.model["walls"]:
            a, b = np.array(w["a"], float), np.array(w["b"], float)
            u = (b - a) / max(np.linalg.norm(b - a), 1e-9)
            for o in w.get("openings", []):
                if o["kind"] == "door" and not o.get("glass") and not o.get("sidelights"):
                    continue
                at = a + u * float(o["c"])
                for side in (0.4, -0.4):
                    q = (at + np.array([-u[1], u[0]]) * side)[None]
                    hit = [
                        i for i, r in self.indoor if any(inside(q, rect(s))[0] for s in r["rects"])
                    ]
                    out += [(at, i) for i in hit[:1]]
        return out

    def room_of(self, p, windows):
        """Per triangle corner (x, y, z): the room its triangle is in, else OUTSIDE plus the room of
        the window nearest the corner, else -1. By triangle indoors, so rooms do not run into each
        other at a shared wall; by corner outdoors, so a window's light fades over the snow."""
        room, xz = np.full(len(p), -1, np.int16), p[:, [0, 2]]
        far = np.full(len(p), NEAR)
        for at, i in windows:
            d = np.linalg.norm(xz - at, axis=1)
            near = d < far
            far[near], room[near] = d[near], OUTSIDE + i
        mid = p.reshape(-1, 3, 3).mean(1)
        low = mid[:, 1] <= float(self.model["ceiling"]) + 0.02
        for i, r in self.indoor:
            for q in r["rects"]:
                room[np.repeat(low & inside(mid[:, [0, 2]], rect(q)), 3)] = i
        return room

    def write(self, model_hash):
        head = {"format": 1, "model": model_hash, "states": list(STATES), "parts": {}}
        windows, blob = self.windows(), bytearray()

        def put(arr):
            blob.extend(b"\0" * (-len(blob) % 4))
            at = len(blob)
            blob.extend(arr.tobytes())
            return at

        for name, (ob,) in self.parts.items():
            if name == "backdrop":
                continue
            me = ob.data
            n = len(me.loops)
            co, vi = np.empty(len(me.vertices) * 3, np.float32), np.empty(n, np.int32)
            me.vertices.foreach_get("co", co)
            me.loops.foreach_get("vertex_index", vi)
            p = co.reshape(-1, 3)[vi][:, [0, 2, 1]] * (1, 1, -1)
            uv = np.zeros(n * 2, np.float32)
            if name in self.baked:
                me.uv_layers["LM"].data.foreach_get("uv", uv)
            lo, hi = p.min(0), p.max(0)
            quant = np.round((p - lo) / (hi - lo + 1e-9) * 65535).astype(np.uint16)
            uvq = np.round(np.clip(uv.reshape(-1, 2), 0, 1) * 65535).astype(np.uint16)
            room = self.room_of(p, windows).astype(np.uint16)  # -1 as 65535, back in int8 below
            table = np.hstack([quant, uvq, room[:, None]])
            rows, index = np.unique(table, axis=0, return_inverse=True)
            pos = np.zeros((len(rows), 4), np.uint16)
            pos[:, :3] = rows[:, :3]
            head["parts"][name] = {
                "n": len(rows), "lo": [round(float(v), 5) for v in lo], "hi": [round(float(v), 5) for v in hi],
                "pos": put(pos), "uv": put(rows[:, 3:5].astype(np.uint16)), "room": put(rows[:, 5].astype(np.int8)),
                "idx": put(index.astype(np.uint32).ravel()), "idxN": n, "baked": name in self.baked,
            }  # fmt: skip
        head["bg"] = {k: self.bg[k] for k in ("day", "night")}
        head["plinth"] = [round(float(v), 3) for v in self.box]
        if self.holds:
            head["holds"] = self.holds
        if self.season != "winter":
            head["season"] = self.season
        (self.out / "geo.bin").write_bytes(blob)
        (self.out / "geo.json").write_text(json.dumps(head, separators=(",", ":")))
        print(f"house3d-bake: geo.bin {len(blob) / 1e6:.1f} MB")

    def look(self, views):
        """A quick picture of the scene itself, before any bake is paid for."""
        x0, x1, z0, z1 = self.box
        cd = bpy.data.cameras.new("look")
        cam = bpy.data.objects.new("look", cd)
        self.sc.collection.objects.link(cam)
        self.sc.camera, cd.angle_y, cd.clip_end = cam, math.radians(21), 2000
        span = max(x1 - x0, z1 - z0, 1.5 * self.reach)
        az, el = math.radians(22), math.radians(39)
        d = mathutils.Vector((math.sin(az) * math.cos(el), math.cos(az) * math.cos(el), -math.sin(el)))  # fmt: skip
        cam.location = mathutils.Vector(to_blender((x0 + x1) / 2, 0, (z0 + z1) / 2)) - d * span * 3.4  # fmt: skip
        self.aim(cam, d)
        self.sc.render.resolution_x, self.sc.render.resolution_y = 960, 760
        self.sc.cycles.use_denoising = True
        for v in views:
            name, _, opened = v.partition("-")
            self.state(name, not opened)
            self.sc.render.image_settings.file_format = "PNG"
            self.sc.render.filepath = str(self.out / f"look-{v}.png")
            bpy.ops.render.render(write_still=True)
