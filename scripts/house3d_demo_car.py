"""The made-up house's car, a made-up blue electric hatchback, from curves: x forward, y to the left,
z up, metres, origin on the ground at the middle. It keeps to the demo model's profile (its size,
axles and lamp heights), so the engine's glows fall on its lamps.

house3d-car.sh puts its class Car into a baked set. By itself it renders studio pictures:
  blender -b --factory-startup --python-exit-code 1 --python house3d_demo_car.py -- OUTDIR
"""

import math
import sys
from itertools import pairwise
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.geometry import delaunay_2d_cdt


def curve(*pts):
    """A monotone cubic through (x, y) points, level beyond its ends."""
    p = np.array(sorted(pts), float)
    x, y = p[:, 0], p[:, 1]
    h = np.diff(x)
    d = np.diff(y) / h
    m = np.zeros(len(x))
    m[0], m[-1] = d[0], d[-1]
    for i in range(1, len(x) - 1):
        if d[i - 1] * d[i] > 0:
            a, b = 2 * h[i] + h[i - 1], h[i] + 2 * h[i - 1]
            m[i] = (a + b) / (a / d[i - 1] + b / d[i])

    def f(q):
        q = min(max(q, x[0]), x[-1])
        i = min(int(np.searchsorted(x, q, "right")) - 1, len(h) - 1)
        t = (q - x[i]) / h[i]
        return float(
            (1 + 2 * t) * (1 - t) ** 2 * y[i]
            + t * (1 - t) ** 2 * h[i] * m[i]
            + t * t * (3 - 2 * t) * y[i + 1]
            + t * t * (t - 1) * h[i] * m[i + 1]
        )

    return f


# the middle line from the bonnet's lip over the roof, and the edge where top meets side
TOP = curve(
    (2.21, 0.80),
    (2.0, 0.855),
    (1.6, 0.925),
    (1.3, 0.968),
    (1.15, 0.99),
    (0.95, 1.085),
    (0.6, 1.27),
    (0.25, 1.41),
    (0, 1.46),
    (-0.4, 1.492),
    (-0.9, 1.48),
    (-1.4, 1.425),
    (-1.7, 1.372),
    (-1.95, 1.315),
)
EDGE = curve(
    (2.13, 0.775),
    (2.0, 0.80),
    (1.6, 0.89),
    (1.3, 0.93),
    (1.12, 0.952),
    (0.93, 1.04),
    (0.6, 1.215),
    (0.25, 1.355),
    (0, 1.40),
    (-0.4, 1.43),
    (-0.9, 1.412),
    (-1.4, 1.352),
    (-1.7, 1.29),
    (-1.85, 1.25),
)
# half the width along the car, and how far a height stands in from it
PLAN = curve(
    (2.15, 0.79),
    (2.05, 0.83),
    (1.9, 0.862),
    (1.7, 0.879),
    (1.4, 0.885),
    (0, 0.874),
    (-1, 0.878),
    (-1.5, 0.882),
    (-1.8, 0.872),
    (-2.0, 0.848),
    (-2.15, 0.80),
)
SIDE = curve(
    (0.2, -0.07),
    (0.33, -0.022),
    (0.5, -0.032),
    (0.65, -0.02),
    (0.8, 0),
    (0.88, -0.003),
    (0.95, -0.03),
    (1.0, -0.052),
    (1.2, -0.14),
    (1.45, -0.255),
)
BOTTOM = curve((2.2, 0.21), (1.8, 0.19), (-1.8, 0.20), (-2.2, 0.25))
# how far the front and the back reach at a height: in the middle, and at the corner
NOSE = curve((0.2, 2.11), (0.35, 2.19), (0.5, 2.21), (0.65, 2.216), (0.74, 2.215), (0.8, 2.19))
NOSE_C = curve((0.2, 2.02), (0.4, 2.11), (0.6, 2.145), (0.72, 2.15), (0.8, 2.13))
TAIL = curve(
    (0.22, -2.09),
    (0.4, -2.185),
    (0.6, -2.20),
    (0.8, -2.215),
    (0.94, -2.22),
    (1.0, -2.185),
    (1.15, -2.07),
    (1.31, -1.95),
)
TAIL_C = curve(
    (0.22, -2.01),
    (0.5, -2.10),
    (0.8, -2.135),
    (0.93, -2.14),
    (1.0, -2.11),
    (1.12, -2.0),
    (1.25, -1.86),
)
# how square the ends are, seen from above: enough for the model's lamp lines to lie inside
SQUARE = 10
AXLES, R, RIM, ARCH, TRACK = (-1.397, 1.393), 0.352, 0.265, 0.388, 1.55
COWL = 1.13  # where the bonnet ends


def meet(f, g, z):
    """The height where the line f(z) meets the line g(x)."""
    for _ in range(60):
        z = (z + g(f(z))) / 2
    return z


NOSE_Z, TAIL_Z = meet(NOSE_C, EDGE, 0.8), meet(TAIL_C, EDGE, 1.1)  # the corners' tops
LIP_Z, GATE_Z = meet(NOSE, TOP, 0.8), meet(TAIL, TOP, 1.1)  # the middle's


def belt(x):
    """The line between the paint and the dark glasshouse."""
    return 0.972 - 0.01933 * (x - 1.0)


# ---- surfaces, each from two numbers of its own; q is -1 to 1 across the car
def width(x, z):
    haunch = 0.014 * math.exp(-(((x + 1.4) / 0.5) ** 2) - ((z - 0.86) / 0.13) ** 2)
    return PLAN(x) + SIDE(z) + haunch


def side(x, z):  # the left side
    return Vector((x, width(x, z), z))


def end(q, z, middle, corner, ztop, back):
    """The nose or the tail; |q| beyond 1 is metres along the side, towards `back`."""
    xc = corner(min(z, ztop))
    if abs(q) > 1:
        p = side(xc + back * (abs(q) - 1), z)
        p.y *= math.copysign(1, q)
        return p
    reach = (middle(z) - xc) * (1 - abs(q) ** SQUARE)
    return Vector((xc + reach, q * width(xc, min(z, ztop)), z))


def nose(q, z):
    return end(q, z, NOSE, NOSE_C, NOSE_Z, -1)


def tail(q, z):
    return end(q, z, TAIL, TAIL_C, TAIL_Z, 1)


def top(x, q, xw=None):
    """The bonnet and the roof; `xw` is where the edge stands when the middle reaches past it."""
    xw = x if xw is None else xw
    e = EDGE(xw) + (EDGE(x) - EDGE(xw)) * (1 - abs(q) ** 6)
    round_ = 3.0 if x > COWL else 2.6
    return Vector((x, q * width(xw, EDGE(xw)), e + (TOP(x) - e) * (1 - abs(q) ** round_)))


def oval(cx, cz, rx, rz):
    """An oval of 16 points, squared off."""

    def at(t):
        return math.copysign(abs(t) ** 0.5, t)

    turn = [math.pi * k / 8 for k in range(16)]
    return [(cx + rx * at(math.cos(t)), cz + rz * at(math.sin(t))) for t in turn]


def split(a, b, n):
    """The first n of the points that cut a line into n pieces."""
    return [(a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n) for k in range(n)]


def normal(fn, u, v):
    """The outward normal of a surface."""
    e = 1e-3
    c = fn(u, v)
    n = (fn(u + e, v) - fn(u - e, v)).cross(fn(u, v + e) - fn(u, v - e)).normalized()
    return -n if n.dot(c - Vector((c.x * 0.8, 0, 0.45))) < 0 else n


def laid(fn, pts, off, mirror):
    """Points `off` metres out from a surface, on the left side and, mirrored, on the right."""
    left = [fn(*p) + normal(fn, *p) * off for p in pts]
    yield left
    if mirror:
        yield [Vector((p.x, -p.y, p.z)) for p in left]


MATS = {  # colour, metallic, roughness, emission
    "paint": ((0.025, 0.115, 0.26), 0, 0.42, 0),
    "roof": ((0.014, 0.015, 0.018), 0, 0.3, 0),
    "glass": ((0.006, 0.008, 0.01), 0, 0.04, 0),
    "tyre": ((0.018, 0.018, 0.019), 0, 0.8, 0),
    "black": ((0.01, 0.01, 0.011), 0, 0.5, 0),
    "silver": ((0.42, 0.43, 0.45), 1, 0.38, 0),
    "rim": ((0.55, 0.56, 0.58), 1, 0.3, 0),
    "lamp": ((0.75, 0.78, 0.82), 0.2, 0.12, 0),
    "led": ((1, 1, 1), 0, 0.3, 4.0),
    "red": ((0.12, 0.003, 0.005), 0, 0.12, 0),
    "redled": ((0.9, 0.02, 0.015), 0, 0.3, 1.2),
    "plate": ((0.8, 0.8, 0.78), 0, 0.5, 0),
    "seam": ((0.002, 0.002, 0.002), 0, 0.9, 0),
}


class Car:
    """Its objects are in `objs`, for house3d_car_swap.py."""

    def __init__(self):
        self.objs, self.mats = [], {}
        for name, (colour, metallic, rough, glow) in MATS.items():
            m = self.mats[name] = bpy.data.materials.new("car-" + name)
            m.use_nodes = True
            ins = m.node_tree.nodes["Principled BSDF"].inputs
            ins["Base Color"].default_value = (*colour, 1)
            ins["Metallic"].default_value = metallic
            ins["Roughness"].default_value = rough
            if name in ("paint", "roof"):
                ins["Coat Weight"].default_value = 0.25
                ins["Coat Roughness"].default_value = 0.2
            if glow:
                ins["Emission Color"].default_value = (*colour, 1)
                ins["Emission Strength"].default_value = glow
        self.body()
        self.windows()
        self.spoiler()
        self.front()
        self.rear()
        self.sides()
        self.wheels()
        self.mirrors()

    # ---- how parts are made
    def keep(self, name, mesh, mat, angle=None):
        mesh.materials.append(self.mats[mat])
        mesh.shade_smooth()
        if angle:
            mesh.set_sharp_from_angle(angle=math.radians(angle))
        ob = bpy.data.objects.new(name, mesh)
        bpy.context.scene.collection.objects.link(ob)
        self.objs.append(ob)
        return ob

    def mesh(self, name, verts, faces, mat, angle=35):
        me = bpy.data.meshes.new(name)
        me.from_pydata([tuple(v) for v in verts], [], faces)
        me.validate()
        bm = bmesh.new()
        bm.from_mesh(me)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=2e-4)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(me)
        bm.free()
        return self.keep(name, me, mat, angle)

    def patch(self, name, fn, outline, mat, off=0.004, step=0.05, across=1.0, mirror=False):
        """An outline in a surface's own two numbers, filled and laid on it `off` metres out."""

        def far(a, b):
            return math.hypot((b[0] - a[0]) * across, b[1] - a[1])

        rim = []
        for a, b in pairwise(outline + outline[:1]):
            rim += split(a, b, max(1, int(far(a, b) / step)))
        us, vs = zip(*rim)
        inner = [
            (u, v)
            for u in np.arange(min(us) + step / across / 2, max(us), step / across)
            for v in np.arange(min(vs) + step / 2, max(vs), step)
            if min(far((u, v), p) for p in rim) > step * 0.45
        ]
        flat = [Vector(p) for p in rim + inner]
        flat, _, faces, *_ = delaunay_2d_cdt(flat, [], [list(range(len(rim)))], 1, 1e-6)
        for verts in laid(fn, flat, off, mirror):
            self.mesh(name, verts, faces, mat, angle=60)

    def tube(self, name, pts, r, mat):
        cu = bpy.data.curves.new(name, "CURVE")
        cu.dimensions, cu.bevel_depth = "3D", r
        cu.bevel_resolution = 1 if r > 0.01 else 0  # a hair-thin line needs no more than four sides
        cu.use_fill_caps = True
        sp = cu.splines.new("POLY")
        sp.points.add(len(pts) - 1)
        for q, p in zip(sp.points, pts):
            q.co = (*p, 1)
        ob = bpy.data.objects.new(name, cu)
        bpy.context.scene.collection.objects.link(ob)
        dg = bpy.context.evaluated_depsgraph_get()
        me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
        bpy.data.objects.remove(ob)
        self.keep(name, me, mat)

    def line(self, name, fn, pts, r, mat, off=0.004, mirror=False):
        """A tube along a surface."""
        way = []
        for a, b in pairwise(pts):
            way += split(a, b, max(1, int((fn(*a) - fn(*b)).length / 0.075)))
        for verts in laid(fn, [*way, pts[-1]], off, mirror):
            self.tube(name, verts, r, mat)

    # ---- the parts
    def body(self):
        verts, faces = [], []

        def grid(rows):
            o, n = len(verts), len(rows[0])
            verts.extend(p for row in rows for p in row)
            for i in range(len(rows) - 1):
                for j in range(n - 1):
                    a = o + i * n + j
                    faces.append((a, a + 1, a + n + 1, a + n))

        along, up = np.linspace(0, 1, 58), np.linspace(0, 1, 23)
        across = np.sin(np.linspace(-math.pi / 2, math.pi / 2, 29))  # closer at the corners

        def flank(u, v):
            x = 0.0
            for _ in range(24):  # the ends lean, so where a height starts depends on itself
                z = BOTTOM(x) + (EDGE(x) - BOTTOM(x)) * v
                a, b = TAIL_C(min(z, TAIL_Z)), NOSE_C(min(z, NOSE_Z))
                x = 0.4 * x + 0.6 * (a + (b - a) * u)
            return side(x, z)

        def right(u, v):
            p = flank(u, v)
            return Vector((p.x, -p.y, p.z))

        for fn in (flank, right):
            grid([[fn(u, v) for v in up] for u in along])
        edge = {u: flank(u, 1).x for u in along}

        def roof(u, q):
            back = (TAIL(GATE_Z) - edge[along[0]]) * (1 - u) ** 14 * (1 - abs(q) ** SQUARE)
            fore = (NOSE(LIP_Z) - edge[along[-1]]) * u**14 * (1 - abs(q) ** SQUARE)
            return top(edge[u] + back + fore, q, edge[u])

        grid([[roof(u, q) for q in across] for u in along])
        for fn, u in ((tail, along[0]), (nose, along[-1])):
            heights, lip = [flank(u, v).z for v in up], [roof(u, q) for q in across]
            rows = [
                [fn(q, z + (p.z - heights[-1]) * v**4) for q, p in zip(across, lip)]
                for v, z in zip(up[:-1], heights)
            ] + [lip]
            grid(rows)
            faces.append(tuple(range(len(verts), len(verts) + len(across))))
            verts.extend(fn(q, heights[0]) for q in across)
        floor = [fn(u, 0) for u in along for fn in (flank, right)]
        o = len(verts)
        verts.extend(floor)
        faces.extend((o + i, o + i + 1, o + i + 3, o + i + 2) for i in range(0, len(floor) - 2, 2))

        ob = self.mesh("body", verts, faces, "paint")
        ob.data.materials.append(self.mats["black"])
        ob.data.materials.append(self.mats["roof"])
        for x in AXLES:
            for sign in (1, -1):
                bpy.ops.mesh.primitive_cylinder_add(
                    vertices=64,
                    radius=ARCH,
                    depth=0.5,
                    location=(x, sign * 0.86, R + 0.012),
                    rotation=(math.pi / 2, 0, 0),
                )
                hole = bpy.context.object
                hole.data.materials.append(self.mats["black"])
                m = ob.modifiers.new("arch", "BOOLEAN")
                m.object, m.operation, m.solver = hole, "DIFFERENCE", "EXACT"
                m.material_mode = "TRANSFER"
                bpy.context.view_layer.objects.active = ob
                bpy.ops.object.modifier_apply(modifier=m.name)
                bpy.data.objects.remove(hole)
        # cut along the belt and across the cowl, and everything above and behind is the dark roof
        at, up_ = Vector((0, 0, belt(0))), Vector((belt(0) - belt(1), 0, 1)).normalized()
        bm = bmesh.new()
        bm.from_mesh(ob.data)
        for co, no in ((at, up_), (Vector((COWL, 0, 0)), Vector((1, 0, 0)))):
            geom = [*bm.verts, *bm.edges, *bm.faces]
            bmesh.ops.bisect_plane(bm, geom=geom, plane_co=co, plane_no=no, dist=1e-5)
        for f in bm.faces:
            c = f.calc_center_median()
            if (c - at).dot(up_) > 0 and c.x < COWL:
                f.material_index = 2
        # nobody sees the underside, and it would take a sixth of the light map
        under = [f for f in bm.faces if f.normal.z < -0.99]
        bmesh.ops.delete(bm, geom=under, context="FACES")
        bm.to_mesh(ob.data)
        bm.free()
        ob.data.set_sharp_from_angle(angle=math.radians(38))

    def windows(self):
        def upper(x):
            return EDGE(x) - 0.035

        def lower(x):
            return belt(x) + 0.012

        xs = [x for x in np.linspace(0.90, -1.40, 34) if upper(x) > lower(x) + 0.012]
        front = xs[0] + 0.06
        glass = [(front, lower(front) + 0.002), *((x, upper(x)) for x in xs)]
        glass += [(-1.52, 1.27), (-1.68, 1.16), (-1.72, 1.10), (-1.70, 1.06)]
        glass += [(x, lower(x)) for x in np.linspace(-1.64, front, 13)[:-1]]
        self.patch("glass-side", side, glass, "glass", off=0.007, mirror=True)
        trim = [(x, belt(x) + 0.006) for x in np.linspace(0.98, -1.66, 20)]
        self.line("belt", side, trim, 0.006, "silver", mirror=True)
        pillar = [(-0.28, lower(-0.28)), (-0.33, upper(-0.33))]
        self.line("pillar", side, pillar, 0.012, "black", mirror=True)

        half = [(1.125, 0.4), (1.08, 0.84), (0.9, 0.89), (0.5, 0.895), (0.24, 0.87), (0.19, 0.5)]
        screen = [(1.135, 0), *half, (0.18, 0), *((x, -q) for x, q in half[::-1])]
        self.patch("glass-front", top, screen, "glass", step=0.07)
        sunroof = [(0.08, -0.72), (0.08, 0.72), (-1.25, 0.70), (-1.25, -0.70)]
        self.patch("sunroof", top, sunroof, "glass", off=0.002, step=0.09)
        self.line("wiper", top, [(1.09, -0.60), (1.02, 0.1)], 0.006, "black", 0.01)
        rear = [(-0.82, 1.075), (0, 1.06), (0.82, 1.075), (0.86, 1.12), (0.80, 1.235)]
        rear += [(0, 1.285), (-0.80, 1.235), (-0.86, 1.12)]
        self.patch("glass-rear", tail, rear, "glass", across=0.78, step=0.06)

    def spoiler(self):
        verts, faces, qs = [], [], np.linspace(-1, 1, 25)
        for q in qs:
            tip = Vector((-2.055 + 0.09 * abs(q) ** 3, q * 0.665, 1.318 - 0.035 * q * q))
            root = top(-1.66, q * 0.97) + Vector((0, 0, 0.005))
            verts += [root, tip, tip - Vector((-0.012, 0, 0.026)), tail(q * 0.95, 1.235)]
        for i in range(0, len(verts) - 4, 4):
            faces += [(i + k, i + k + 1, i + k + 5, i + k + 4) for k in range(3)]
        last = len(verts) - 4
        faces += [(0, 1, 2, 3), (last + 3, last + 2, last + 1, last)]
        self.mesh("spoiler", verts, faces, "roof")

    def front(self):
        def patch(name, outline, mat, **more):
            self.patch(name, nose, outline, mat, across=0.82, **more)

        # one line of light from side to side, in a dark band, and four lenses under each end
        low = [(-1.15, 0.728), (-0.6, 0.708), (0, 0.702), (0.6, 0.708), (1.15, 0.728)]
        high = [(1.24, 0.775), (1.0, 0.762), (0.6, 0.745), (0, 0.738), (-0.6, 0.745)]
        patch("band", low + high + [(-1.0, 0.762), (-1.24, 0.775)], "roof", step=0.04)
        led = [(q, 0.718 + 0.020 * q * q) for q in np.linspace(-1.14, 1.14, 41)]
        self.line("led", nose, led, 0.0065, "led", 0.009)
        lamp = [(0.50, 0.615), (0.49, 0.665), (0.94, 0.682), (0.98, 0.632)]
        patch("lamp", lamp, "roof", step=0.035, mirror=True)
        for q in (0.57, 0.68, 0.79, 0.90):
            lens = oval(q, 0.647 + 0.012 * (q - 0.5), 0.040, 0.017)
            patch("lens", lens, "lamp", off=0.009, step=0.03, mirror=True)
        # the low intake, the corners, the plate
        intake = [(-0.62, 0.27), (-0.70, 0.36), (-0.62, 0.41)]
        patch("intake", intake + [(-q, z) for q, z in intake[::-1]], "black")
        for z in (0.315, 0.36):
            self.line("bar", nose, [(-0.62, z), (0, z), (0.62, z)], 0.005, "silver", 0.008)
        corner = [(0.86, 0.33), (0.84, 0.50), (0.90, 0.52), (0.985, 0.50), (0.985, 0.36)]
        patch("corner", corner, "black", step=0.035, mirror=True)
        self.plate(nose, 0.46)
        split = [(q, 0.245) for q in np.linspace(-1.25, 1.25, 27)]
        self.line("split", nose, split, 0.018, "black", 0.002)
        shut = [(2.02, 0.60), (1.9, 0.82), (1.6, 0.90), (1.16, 0.90)]
        self.seam(top, shut, mirror=True)
        self.seam(nose, [(q, LIP_Z - 0.012 - 0.02 * q * q) for q in np.linspace(-0.6, 0.6, 13)])
        crease = [(1.18, 0.56), (1.6, 0.52), (2.0, 0.44)]
        self.line("crease", top, crease, 0.011, "paint", -0.006, mirror=True)

    def rear(self):
        # the light from side to side; its ends stop where the corner turns
        low = [(-1.04, 0.876), (0, 0.862), (1.04, 0.876)]
        high = [(1.05, 0.928), (0, 0.925), (-1.05, 0.928)]
        self.patch("tail", tail, low + high, "red", across=0.82, step=0.04)
        led = [(q, 0.905 + 0.008 * q * q) for q in np.linspace(-1.02, 1.02, 41)]
        self.line("tail-led", tail, led, 0.0085, "redled", 0.007)
        self.plate(tail, 0.62)
        lower = [(-0.92, 0.30), (-0.86, 0.45), (0.86, 0.45), (0.92, 0.30)]
        self.patch("lower", tail, lower, "black", across=0.82)
        self.seam(tail, [(0, 0.53), (0.76, 0.53), (0.83, 0.60), (0.84, 0.86)], mirror=True)

    def plate(self, fn, z):
        outline = [(-0.31, z), (-0.31, z + 0.095), (0.31, z + 0.095), (0.31, z)]
        self.patch("plate", fn, outline, "plate", off=0.012, across=0.82)

    def seam(self, fn, pts, mirror=False):
        self.line("seam", fn, pts, 0.0028, "seam", 0.0005, mirror=mirror)

    def sides(self):
        doors = [(0.98, 0.965), (1.0, 0.7), (0.97, 0.33), (0.91, 0.285), (-0.90, 0.285)]
        self.seam(side, [*doors, (-0.95, 0.50), (-1.06, 0.72), (-1.10, 0.99)], mirror=True)
        self.seam(side, [(-0.25, 0.98), (-0.23, 0.6), (-0.22, 0.285)], mirror=True)
        for x in (-0.08, -0.94):
            handle = oval(x, 0.885, 0.085, 0.011)
            self.patch("handle", side, handle, "seam", off=0.003, step=0.02, mirror=True)
            bar = [(x + 0.07, 0.885), (x - 0.07, 0.886)]
            self.line("handle-bar", side, bar, 0.006, "silver", mirror=True)
        self.line("sill", side, [(0.97, 0.245), (-0.97, 0.25)], 0.030, "black", 0.0, mirror=True)
        r = ARCH + 0.012
        for x in AXLES:
            turn = np.linspace(-0.2, math.pi + 0.2, 44)
            ring = [(x + r * math.cos(t), R + 0.012 + r * math.sin(t)) for t in turn]
            ring = [(u, z) for u, z in ring if z > BOTTOM(u) + 0.01]
            self.line("arch-lip", side, ring, 0.017, "black", -0.003, mirror=True)

    def wheels(self):
        def turned(name, profile, mat, put, n=48):
            """A profile of (radius, outwards) turned round the axle."""
            verts = [
                put(r * math.cos(2 * math.pi * k / n), y, r * math.sin(2 * math.pi * k / n))
                for r, y in profile
                for k in range(n)
            ]
            faces = [
                (i * n + k, i * n + (k + 1) % n, (i + 1) * n + (k + 1) % n, (i + 1) * n + k)
                for i in range(len(profile) - 1)
                for k in range(n)
            ]
            self.mesh(name, verts, faces, mat)

        tread = [(RIM, -0.10), (R - 0.03, -0.105), (R - 0.008, -0.09), (R, -0.06), (R, 0.06)]
        tread += [(R - 0.008, 0.088), (R - 0.03, 0.103), ((R + RIM) / 2, 0.106)]
        lip = [(RIM + 0.004, 0.092), (RIM, 0.102), (RIM - 0.012, 0.10), (RIM - 0.02, 0.07)]
        spoke = ((0.03, 0.030, 0.085), (0.12, 0.034, 0.092), (RIM - 0.010, 0.058, 0.098))
        for x in AXLES:
            for sign in (1, -1):

                def put(a, out, c, x=x, sign=sign):
                    return Vector((x + a, sign * (TRACK / 2 + out), R + c))

                turned("tyre", [*tread, (RIM + 0.004, 0.092)], "tyre", put)
                turned("rim", [*lip, (RIM - 0.022, -0.05)], "rim", put)
                turned("rim-back", [(RIM - 0.02, 0.02), (0.02, 0.02)], "black", put)
                verts, faces = [], []
                for k in range(5):
                    t = 2 * math.pi * k / 5 + math.pi / 2
                    c, s, o = math.cos(t), math.sin(t), len(verts)
                    for r, w, y in spoke:
                        for e, deep in ((-1, 0.03), (-0.75, 0), (0.75, 0), (1, 0.03)):
                            verts.append(put(r * c - w * e * s, y - deep, r * s + w * e * c))
                    for i in (o, o + 4):
                        faces += [(i + j, i + j + 1, i + j + 5, i + j + 4) for j in range(3)]
                self.mesh("spokes", verts, faces, "rim", angle=30)
                hub = [(0.05, 0.07), (0.046, 0.094), (0.02, 0.10), (0.001, 0.10)]
                turned("hub", hub, "black", put, 28)

    def mirrors(self):
        x, y, z = 0.76, 0.985, 1.04
        for sign in (1, -1):
            bpy.ops.mesh.primitive_uv_sphere_add(segments=20, ring_count=10, radius=1)
            ob = bpy.context.object
            for v in ob.data.vertices:  # a ball squared off, flat where its glass is
                for i, power in enumerate((0.8, 0.72, 0.72)):
                    v.co[i] = math.copysign(abs(v.co[i]) ** power, v.co[i])
                v.co.x = max(v.co.x, -0.5) * 0.075 + x
                v.co.y = v.co.y * 0.095 + sign * y
                v.co.z = v.co.z * 0.062 + z
            me = ob.data
            bpy.data.objects.remove(ob)
            self.keep("mirror", me, "roof", angle=40)
            foot = (x, sign * (width(x, z - 0.05) - 0.01), z - 0.05)
            self.tube("mirror-arm", [foot, (x, sign * (y - 0.03), z - 0.02)], 0.014, "black")


def studio(out):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    from house3d_stills import use_gpu

    use_gpu(sc)
    car = Car()
    print(
        "house3d-demo-car: tris",
        sum(len(p.vertices) - 2 for o in car.objs for p in o.data.polygons),
    )
    sc.world = bpy.data.worlds.new("studio")
    sc.world.use_nodes = True
    sky = sc.world.node_tree.nodes["Background"].inputs
    sky[0].default_value, sky[1].default_value = (0.75, 0.8, 0.88, 1), 0.42
    bpy.ops.mesh.primitive_plane_add(size=60)
    grey = bpy.data.materials.new("ground")
    grey.use_nodes = True
    grey.node_tree.nodes["Principled BSDF"].inputs[0].default_value = (0.3, 0.3, 0.3, 1)
    bpy.context.object.data.materials.append(grey)

    def aimed(name, data, at):
        ob = bpy.data.objects.new(name, data)
        sc.collection.objects.link(ob)
        ob.location = at
        look = Vector((0, 0, 0.66)) - Vector(at)
        ob.rotation_euler = look.to_track_quat("-Z", "Y").to_euler()
        return ob

    for at, watt, size in (((2, 5, 5), 260, 4), ((5, -5, 4), 160, 3), ((-6, 1, 5), 200, 4)):
        lamp = bpy.data.lights.new("lamp", "AREA")
        lamp.energy, lamp.size = watt, size
        aimed("lamp", lamp, at)
    sc.cycles.samples, sc.cycles.use_denoising = 48, True
    sc.render.resolution_x, sc.render.resolution_y = 1000, 620
    sc.view_settings.view_transform, sc.view_settings.exposure = "AgX", 0.35
    views = {
        "front": ((6.4, 4.4, 1.7), 60),
        "rear": ((-6.4, 4.4, 2.0), 60),
        "side": ((0, 14, 1.1), 92),
    }
    for name, (at, lens) in views.items():
        cam = bpy.data.cameras.new(name)
        cam.lens = lens
        sc.camera = aimed(name, cam, at)
        sc.render.filepath = f"{out}/{name}.png"
        bpy.ops.render.render(write_still=True)


if __name__ == "__main__":
    studio(sys.argv[sys.argv.index("--") + 1])
