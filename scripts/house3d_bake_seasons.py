"""The bake's spring, summer, autumn and snowless winter (scripts/house3d-bake-light.sh --season): the winter bake of
house3d_bake_light.py with a lawn where its snow lies, leaves on the hedge and the trees, what the
trees drop, and each season's own light. The house, the plinth and what is written stay the same.
"""

import functools
import math
import random

import bpy
import numpy as np
from house3d_bake_light import (
    HEDGE_H,
    HEDGE_W,
    TIMBER,
    Bake,
    Daylight,
    Moonlight,
    inside,
    ripple,
    surface,
    to_blender,
)
from mathutils import Quaternion, Vector

# Colours are linear RGB. `lawn` runs from the shade to the light, `hedge` is its depth and its
# leaves; `leaf` gives each kind of tree its colours, `leaves` how many clumps and `falls` how many lie
# under it, for a tree of the size in TREE.
LOOKS = {
    "spring": {
        "lawn": ((0.13, 0.19, 0.03), (0.21, 0.29, 0.05), (0.31, 0.35, 0.10)),
        "hedge": ((0.022, 0.05, 0.02), (0.06, 0.12, 0.035)),
        "leaf": {
            # an apple in blossom, its first leaves among the flowers
            "apple": [(0.92, 0.66, 0.68)] * 5 + [(0.96, 0.88, 0.86)] * 4 + [(0.20, 0.32, 0.07)] * 3,
            "birch": [(0.30, 0.44, 0.08), (0.22, 0.36, 0.07)],
            "maple": [(0.34, 0.40, 0.08), (0.42, 0.33, 0.10)],
        },
        "leaves": {"apple": 3000, "birch": 2860, "maple": 780},
        "falls": {"apple": 130},
        "fallen": [(0.9, 0.8, 0.82)],
        "flowers": 1500,
        "day": Daylight((0.47, 0.57, 0.60), (0.55, 0.72, 0.98), 0.9, 6.2, (1, 0.86, 0.68), 31, 0.0, 0),
        "night": Moonlight((0.032, 0.05, 0.09), (0.16, 0.26, 0.52), 0.42, 0.5, 3),
    },
    "summer": {
        "lawn": ((0.045, 0.105, 0.022), (0.07, 0.15, 0.03), (0.10, 0.18, 0.04)),
        "mown": True,
        "hedge": ((0.018, 0.045, 0.016), (0.045, 0.10, 0.03)),
        "leaf": {
            "apple": [(0.065, 0.145, 0.03), (0.10, 0.20, 0.045), (0.05, 0.11, 0.025)],
            "birch": [(0.10, 0.20, 0.04), (0.15, 0.26, 0.06)],
            "maple": [(0.08, 0.17, 0.03), (0.12, 0.22, 0.04)],
        },
        "leaves": {"apple": 3750, "birch": 5200, "maple": 1560},
        "day": Daylight((0.54, 0.55, 0.50), (0.58, 0.74, 1.0), 0.85, 7.4, (1, 0.83, 0.60), 38, -0.05, 0),
        "night": Moonlight((0.05, 0.075, 0.13), (0.26, 0.35, 0.6), 0.55, 0.55, 3),
    },
    "autumn": {
        "lawn": ((0.10, 0.14, 0.03), (0.155, 0.20, 0.045), (0.24, 0.235, 0.07)),
        "hedge": ((0.018, 0.04, 0.018), (0.05, 0.085, 0.03)),
        "leaf": {
            "apple": [(0.30, 0.25, 0.04), (0.20, 0.22, 0.04), (0.42, 0.24, 0.04)],
            "birch": [(0.72, 0.44, 0.04), (0.60, 0.33, 0.03), (0.80, 0.54, 0.08)],
            "maple": [(0.66, 0.13, 0.02), (0.72, 0.24, 0.02), (0.50, 0.06, 0.02)],
        },
        "leaves": {"apple": 2100, "birch": 3900, "maple": 1300},
        "falls": {"apple": 750, "birch": 1200, "maple": 525},
        "fallen": [(0.66, 0.38, 0.05), (0.52, 0.22, 0.03), (0.40, 0.22, 0.06)],
        "apples": (0.55, 0.03, 0.02),
        # the sun is low enough for the lamps to be on
        "day": Daylight((0.50, 0.47, 0.40), (0.60, 0.70, 0.90), 0.75, 7.0, (1, 0.72, 0.44), 25, 0.1, 5),
        "night": Moonlight((0.034, 0.042, 0.075), (0.16, 0.22, 0.46), 0.36, 0.5, 3),
    },
    # winter without its snow: bare trees, a pale wet lawn, a low sun behind thin cloud, and the festive lights
    "bare": {
        "lawn": ((0.105, 0.112, 0.042), (0.17, 0.162, 0.07), (0.27, 0.235, 0.12)),
        "hedge": ((0.014, 0.03, 0.016), (0.038, 0.062, 0.028)),
        "falls": {"apple": 150, "birch": 260, "maple": 130},
        "fallen": [(0.16, 0.085, 0.035), (0.11, 0.06, 0.03), (0.22, 0.13, 0.05)],
        "day": Daylight((0.45, 0.44, 0.42), (0.58, 0.67, 0.82), 0.85, 6.0, (1, 0.76, 0.52), 15, 0.15, 9),
        "night": Moonlight((0.036, 0.044, 0.075), (0.17, 0.23, 0.45), 0.42, 0.45, 5),
    },
}  # fmt: skip
FLOWER = [(0.85, 0.6, 0.02)] * 3 + [(0.9, 0.9, 0.85)]  # dandelions, a daisy among them
PATCHES = 26  # the flowers grow in this many
# each kind's height times crown at which LOOKS counts its leaves, and half a clump's length there
TREE = {"apple": (8, 0.085), "birch": (14, 0.075), "maple": (3.75, 0.1)}
HEDGE_LEAVES = 34  # clumps to a square metre of hedge
APPLES = 26  # on a tree
SHRUB_LEAVES = 3000  # clumps on a shrub in a planter, by its radius squared in metres
# a neighbour is plain: how much lighter than the floor it stands on, by day and by night
BLOCK = {"day": 1.5, "night": 2.5}
DRIFT = (-0.4, -0.3)  # how far the wind takes what falls


def grown(t):
    """A tree's kind here, and how much larger than TREE's it is. The leaves make that up half in
    number and half in size, or a tall birch would cost more than the house."""
    kind = t["kind"] if t["kind"] in TREE else "maple"  # as the engine draws one it does not know
    return kind, math.sqrt(float(t["height"]) * float(t["crown"]) / TREE[kind][0])


@functools.cache
def leaf(colour):
    return surface("leaf", colour, 0.75)


def lawn(look):
    m = bpy.data.materials.new("lawn")
    m.use_nodes = True
    nt, link = m.node_tree, m.node_tree.links.new
    b, tc = nt.nodes["Principled BSDF"], nt.nodes.new("ShaderNodeTexCoord")
    b.inputs["Roughness"].default_value = 0.95

    def noise(scale, detail):
        n = nt.nodes.new("ShaderNodeTexNoise")
        n.inputs["Scale"].default_value, n.inputs["Detail"].default_value = scale, detail
        link(tc.outputs["Object"], n.inputs["Vector"])
        return n.outputs["Fac"]

    def scaled(value, by, plus):
        """value * by + plus, plus a number or another node's output."""
        n = nt.nodes.new("ShaderNodeMath")
        n.operation, n.inputs[1].default_value = "MULTIPLY_ADD", by
        link(value, n.inputs[0])
        if isinstance(plus, float):
            n.inputs[2].default_value = plus
        else:
            link(plus, n.inputs[2])
        return n.outputs[0]

    shade = scaled(noise(9, 8), 0.6, scaled(noise(0.35, 3), 0.4, 0.0))
    if look.get("mown"):
        wave = nt.nodes.new("ShaderNodeTexWave")
        wave.bands_direction = "X"
        wave.inputs["Scale"].default_value, wave.inputs["Distortion"].default_value = 0.26, 0.25
        link(tc.outputs["Object"], wave.inputs["Vector"])
        shade = scaled(wave.outputs["Fac"], 0.05, scaled(shade, 1.0, -0.025))
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    e, (dark, mid, light) = ramp.color_ramp.elements, look["lawn"]
    e[0].position, e[0].color = 0.38, (*dark, 1)
    e[1].position, e[1].color = 0.64, (*light, 1)
    e.new(0.51).color = (*mid, 1)
    link(shade, ramp.inputs[0])
    link(ramp.outputs[0], b.inputs["Base Color"])
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value, bump.inputs["Distance"].default_value = 0.55, 0.06
    link(noise(14, 6), bump.inputs["Height"])
    link(bump.outputs[0], b.inputs["Normal"])
    return m


def bake_for(season):
    """The class that bakes a season, to be called with Bake's arguments."""
    return Bake if season == "winter" else functools.partial(SeasonBake, season)


class SeasonBake(Bake):
    # grass and leaves look sour without it; snow hides that it is missing
    sheen = True
    twigs = 4  # the leaves hide the rest

    def __init__(self, season, *args):
        self.season, self.look_of = season, LOOKS[season]
        self.light = self.look_of
        if "leaf" not in self.look_of:
            self.twigs = Bake.twigs
        super().__init__(*args)

    def materials(self):
        super().materials()
        depth, leaves = self.look_of["hedge"]
        self.ground_m = lawn(self.look_of)
        self.hedge_m = surface("hedge", depth, 0.9, (9, leaves))
        self.block_m = surface("block", (0.5, 0.5, 0.5), 0.8)
        self.as_floor.append((self.block_m, BLOCK))
        self.timber_m = surface("timber", TIMBER, 0.7)
        self.bark_m = surface("bark", (0.09, 0.065, 0.05), 0.9)
        self.birch_m = surface("birch", (0.62, 0.6, 0.56), 0.7, (5, (0.1, 0.09, 0.08)))

    def scatter(self, part, name, leaves, rng):
        """Flat clumps of leaves, each (where, facing, half its length, colour), one object a colour."""
        by_colour = {}
        for *clump, colour in leaves:
            by_colour.setdefault(colour, []).append(clump)
        for colour, clumps in sorted(by_colour.items(), key=lambda c: c[0]):
            verts, faces = [], []
            for at, facing, size in clumps:
                n = Vector(facing).normalized()
                u = n.orthogonal().normalized()
                u.rotate(Quaternion(n, rng.uniform(0, 6.28)))
                w, i = n.cross(u) * 0.62, len(verts)
                verts += [tuple(Vector(at) + d * size) for d in (-u, -w, u, w)]
                faces.append([i, i + 1, i + 2, i + 3])
            self.add(part, name, verts, faces, leaf(colour), False)

    # ---- the ground
    def bed_height(self, p, d, edge, eaves, rooms):
        h = (
            0.015
            + 0.035 * np.clip(d / 0.3, 0, 1)
            + 0.02 * ripple(p[:, 0], p[:, 1]) * np.clip(d, 0, 1)
        )
        h *= np.sqrt(np.clip(edge / 0.3, 0, 1))
        return np.where(rooms < 0.2, -0.06, h)  # fmt: skip

    def bed(self):
        super().bed()
        look, (x0, x1, z0, z1) = self.look_of, self.box
        rng, spots = random.Random(9), []
        for _ in range(PATCHES if look.get("flowers") else 0):
            x, z = rng.uniform(x0, x1), rng.uniform(z0, z1)
            n = look["flowers"] // PATCHES
            spots += [(rng.gauss(x, 1.6), rng.gauss(z, 1.6)) for _ in range(n)]
        self.strew("flowers", spots, 0.09, (0.03, 0.055), FLOWER, rng)
        rng, spots = random.Random(5), []
        for t in self.planted:
            kind, more = grown(t)
            for _ in range(int(look.get("falls", {}).get(kind, 0) * more)):
                r, a = abs(rng.gauss(0, t["crown"] * 0.75)), rng.uniform(0, 6.28)
                spots.append((
                    t["pos"][0] + r * math.cos(a) + DRIFT[0],
                    t["pos"][1] + r * math.sin(a) + DRIFT[1],
                ))  # fmt: skip
        self.strew("fallen", spots, 0.075, (0.06, 0.12), look.get("fallen"), rng)

    def strew(self, name, spots, y, sizes, colours, rng):
        """Clumps lying on the lawn, none on the paving, under a roof or past the rim."""
        if not spots:
            return
        p = np.array(spots)
        free = self.outside(p, self.clear + self.covered + self.eaves) > 0.2
        self.scatter("land", name, [
            (to_blender(x, y, z), (rng.gauss(0, 0.2), rng.gauss(0, 0.2), 1), rng.uniform(*sizes), rng.choice(colours))
            for x, z in p[free & inside(p, self.rim)]
        ], rng)  # fmt: skip

    def roof_snow(self):
        """None."""

    # ---- the garden
    def hedge_top(self, a, u, side, length):
        """Leaves on the hedge, where winter has its snow."""
        half = HEDGE_W / 2
        rng, girth = random.Random(int(length * 100)), 2 * HEDGE_H + HEDGE_W
        base = self.look_of["hedge"][1]
        colours = [tuple(v * k for v in base) for k in (1, 1.35, 0.7)]
        leaves = []
        for _ in range(int(length * girth * HEDGE_LEAVES)):
            t, w = rng.uniform(0, length), rng.uniform(0, girth)
            if w < HEDGE_H:
                q, y, (out, up) = -half, w, (-1, 0.35)
            elif w < HEDGE_H + HEDGE_W:
                q, y, (out, up) = w - HEDGE_H - half, HEDGE_H, (0, 1)
            else:
                q, y, (out, up) = half, w - HEDGE_H - HEDGE_W, (1, 0.35)
            x, z = a + u * t + side * q * 1.02
            n = Vector(to_blender(side[0] * out, up, side[1] * out)).normalized()
            n += Vector([rng.gauss(0, 0.45) for _ in range(3)])
            at = to_blender(x, y + rng.gauss(0, 0.02), z)
            leaves.append((at, n, rng.uniform(0.07, 0.145), rng.choice(colours)))
        self.scatter("land", "hedgeleaf", leaves, rng)

    def shrub_leaves(self, middle, r, rng):
        base, leaves = self.look_of["hedge"][1], []
        colours = [tuple(v * k for v in base) for k in (1.3, 1.8, 1)]
        for _ in range(int(r * r * SHRUB_LEAVES)):
            n = Vector([rng.gauss(0, 1) for _ in range(3)]).normalized()
            n.z = abs(n.z) - 0.2
            facing = n + Vector([rng.gauss(0, 0.45) for _ in range(3)])
            leaves.append((middle + n * r, facing, r * rng.uniform(0.17, 0.32), rng.choice(colours)))  # fmt: skip
        self.scatter("land", "shrubleaf", leaves, rng)

    def leaves(self, t, verts):
        """Leaves round every branch, where the season has any."""
        if "leaf" not in self.look_of:
            return
        (kind, more), height, look = grown(t), float(t["height"]), self.look_of
        size = TREE[kind][1] * math.sqrt(more)
        rng, at = random.Random(str(t["id"]) + self.season), [Vector(v) for v in verts]
        at = [v for v in at if v.z > 0.3 * height]
        foot = to_blender(t["pos"][0], 0, t["pos"][1])
        middle = Vector((foot[0], foot[1], (0.35 * height + max(v.z for v in at)) / 2))
        leaves = []
        for _ in range(int(look["leaves"][kind] * more)):
            p = rng.choice(at) + Vector([rng.gauss(0, 0.09) for _ in range(3)])
            n = (p - middle).normalized() + Vector((0, 0, 0.4))
            n += Vector([rng.gauss(0, 0.5) for _ in range(3)])
            leaves.append((p, n, size * rng.uniform(0.7, 1.35), rng.choice(look["leaf"][kind])))  # fmt: skip
        self.scatter("trees", "leaves", leaves, rng)
        for _ in range(APPLES if kind == "apple" and "apples" in look else 0):
            bpy.ops.mesh.primitive_ico_sphere_add(
                subdivisions=1, radius=0.055, location=rng.choice(at)
            )
            apple = bpy.context.object
            apple.data.materials.append(leaf(look["apples"]))
            self.parts["trees"].append(apple)
