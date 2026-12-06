"""Tests for scripts/house3d_model.py and scripts/house3d_viewer.py, on the synthetic fixture.

Run from the repo root: python3 -I -m unittest discover -s tests/house3d -v
"""
import copy, importlib.util, json, math, os, re, shutil, subprocess, sys, tempfile, unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
FIXTURE = ROOT / "tests/house3d/fixture-model.md"
TWOSTOREY = ROOT / "tests/house3d/fixture-twostorey.md"
ENGINE = ROOT / "house3d"
BUILD = ROOT / "scripts/house3d_viewer.py"

_spec = importlib.util.spec_from_file_location("house3d_model", ROOT / "scripts/house3d_model.py")
hm = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(hm)
_bspec = importlib.util.spec_from_file_location("house3d_viewer", BUILD)
hb = importlib.util.module_from_spec(_bspec)
_bspec.loader.exec_module(hb)


def layers():
    return hm.read_layers(FIXTURE)


def run(*args, env=None):
    return subprocess.run([sys.executable, "-I", str(BUILD), *map(str, args)], capture_output=True, text=True, env=env)


class FixtureModel(unittest.TestCase):
    def test_fixture_validates(self):
        self.assertEqual(hm.validate(layers()), [])

    def test_card_model_hash_is_stable_and_follows_the_model(self):
        model = hm.card_model(layers())
        h = hm.card_model_hash(model)
        self.assertRegex(h, r"^[0-9a-f]{64}$")
        self.assertEqual(hm.card_model_hash(hm.card_model(layers())), h, "the same model")
        reordered = json.loads(json.dumps(dict(reversed(list(model.items())))))
        self.assertEqual(hm.card_model_hash(reordered), h, "key order does not count")
        moved = copy.deepcopy(model)
        moved["rooms"][0]["name"] += " x"
        self.assertNotEqual(hm.card_model_hash(moved), h, "a changed room")
        self.assertNotIn("room_names", model)
        self.assertNotIn("showcase", json.dumps(sorted(model)))

    def test_merge_is_a_union_of_keys(self):
        L = layers()
        model = hm.merge(L, hm.LAYERS)
        for name, layer in L.items():
            for key in layer:
                self.assertIn(key, model)
        self.assertNotIn("devices", hm.merge(L, hm.PUBLIC))

    def test_with_room_names_replaces_neutral_names(self):
        L = layers()
        model = hm.with_room_names(hm.merge(L, hm.LAYERS))
        names = {r["id"]: r["name"] for r in model["rooms"]}
        self.assertEqual(names["r1"], L["private"]["room_names"]["r1"])
        self.assertEqual(names["r2"], L["private"]["room_names"]["r2"])
        self.assertEqual(names["carport"], "Varjualune")
        self.assertNotIn("room_names", model)
        # the shareable rooms layer keeps its neutral names
        self.assertEqual(L["rooms"]["rooms"][0]["name"], "Köök-elutuba")

    def test_private_strings(self):
        L = layers()
        out = hm.private_strings(hm.merge(L, hm.LAYERS))
        for d in L["private"]["devices"]:
            self.assertIn(d["entity"], out)
            self.assertIn(d["name"], out)
        for name in L["private"]["room_names"].values():
            self.assertIn(name, out)
        self.assertIn(L["private"]["car"]["entity"], out)
        self.assertIn(L["private"]["car"]["name"], out)


def _walls(L):
    return L["geometry"]["walls"]


def _gr(L):
    return L["geometry"]["site"]["garage_roof"]


def _no_sill(L):
    del _walls(L)[0]["openings"][0]["sill"]


def _bad_kind(L):
    _walls(L)[0]["openings"][0]["kind"] = "hatch"


def _both(L):
    _gr(L)["rect"] = [12.8, 0.8, 17.2, 7.2]


def _neither(L):
    del _gr(L)["rects"]


def _empty(L):
    _gr(L)["rects"] = []


def _three(L):
    _gr(L)["rects"][0] = [12.8, 0.8, 17.2]


def _y_reversed(L):
    _gr(L)["y"] = [2.8, 2.6]


def _x_reversed(L):
    _gr(L)["rects"][1] = [14, 7.2, 12.8, 9]


def _no_private(L):
    del L["private"]


def _twice(L):
    L["rooms"]["ceiling"] = 2.6


def _bad_finish(L):
    _walls(L)[6]["finish"] = "brick"


def _bad_floor(L):
    L["rooms"]["rooms"][0]["floor"] = "carpet"


def _short_path(L):
    L["private"]["car"]["path"][0] = [35.213, -7.137]


def _site(L):
    return L["geometry"]["site"]


def _bar_fence_point(L):
    _site(L)["bar_fences"][0] = [[0, -6]]


def _trampoline_flat(L):
    _site(L)["trampoline"]["height"] = 0


def _trampoline_rect(L):
    _site(L)["trampoline"]["rect"] = [10, 12, 8, 13]


def _slide_three(L):
    _site(L)["swing"]["slide"] = [1, 2, 3]


def _planter_y(L):
    _site(L)["planters"][0]["y"] = [0.5, 0]


def _planter_plant(L):
    _site(L)["planters"][0]["plant"] = "palm"


def _opening_finish(L):
    _walls(L)[0]["openings"][2]["finish"] = "frame"


def _glass_on_window(L):
    _walls(L)[0]["openings"][0]["glass"] = 0.2


def _glass_too_wide(L):
    _walls(L)[0]["openings"][2]["glass"] = 0.7


def _glass_c_outside(L):
    o = _walls(L)[0]["openings"][2]
    o.update(glass=0.2, glass_c=o["c"] + o["w"] / 2 - 0.1)


def _panes(L, j, panes):
    _walls(L)[0]["openings"][j]["panes"] = panes


def _lights(L, lights, j=2):
    _walls(L)[0]["openings"][j]["sidelights"] = lights


def _hinge_on_window(L):
    _walls(L)[0]["openings"][0].update(hinge="a", swing=[0, 1])


def _swing_along_wall(L):
    w = _walls(L)[0]
    w["openings"][2].update(hinge="b", swing=[w["b"][0] - w["a"][0], w["b"][1] - w["a"][1]])


def _hinge_without_swing(L):
    _walls(L)[0]["openings"][2]["hinge"] = "a"


def _open_too_far(L):
    w = _walls(L)[0]
    w["openings"][2].update(hinge="a", swing=[-(w["b"][1] - w["a"][1]), w["b"][0] - w["a"][0]], open=200)


def _chair_two_backs(L):
    L["geometry"]["furniture"][0].update(kind="chair", back=["x0", "z0"])


def _bloom_on_table(L):
    L["geometry"]["furniture"][0].update(kind="table", bloom=True)


def _picture_on_floor(L):
    f = L["geometry"]["furniture"][0]
    f.update(kind="picture", y=[0, 1])


def _art_too_high(L):
    L["geometry"]["furniture"][0].update(kind="picture", y=[1, 1.5], art=4)


def _open_without_hinge(L):
    _walls(L)[0]["openings"][2]["open"] = 90


def _kitchen_finish_on_desk(L):
    L["geometry"]["furniture"][0].update(kind="desk", finish="anthracite")


def _light_kind(L):
    _site(L)["lights"][0]["kind"] = "spot"


def _light_face(L):
    del _site(L)["lights"][1]["face"]


def _light_off_lot(L):
    _site(L)["lights"][0]["pos"] = [4, 2, 30]


def _festive_one_point(L):
    _site(L)["festive"]["icicles"][0]["path"] = [[33.28, 2.48, -3.02]]


def _festive_off_lot(L):
    _site(L)["festive"]["icicles"][1]["path"][0] = [31.32, 2.72, -7]


def _festive_drop(L):
    _site(L)["festive"]["icicles"][0]["drop"] = 2


def _christmas_tree_off_lot(L):
    _site(L)["festive"]["christmas_trees"][0]["pos"] = [24.9, 40]


def _christmas_tree_wide(L):
    _site(L)["festive"]["christmas_trees"][0]["base"] = 2.5


def _planter_finish(L):
    _site(L)["planters"][1]["finish"] = "brick"


def _step_height(L):
    _site(L)["steps"][0]["height"] = -0.1


def _planter_list(L):
    _site(L)["planters"][0] = [11, -1, 11.6, -0.4]


def _step_rect(L):
    _site(L)["steps"][0]["rect"] = [11, 1.3, 10, 1.8]


def _future(L, i=None):
    items = L["private"]["future"]["items"]
    return items if i is None else next(it for it in items if it["id"] == i)


def _future_kind(L):
    _future(L, "tub")["kind"] = "sauna"


def _future_dup(L):
    _future(L, "tub")["id"] = "pv"


def _future_pos(L):
    _future(L, "tub")["pos"] = [9.113]


def _future_off_lot(L):
    _future(L, "greenhouse")["pos"] = [43.113, 12.113]


def _future_off_walls(L):
    del L["geometry"]["site"]["lot"]
    _future(L, "greenhouse")["pos"] = [15.113, 12.113]


def _future_rot(L):
    _future(L, "charger")["rot"] = 45


def _future_size(L):
    _future(L, "greenhouse")["size"] = [3, 0]


def _future_pv_size(L):
    del _future(L, "pv")["size"]


def _future_roof(L):
    _future(L, "pv")["roof"] = "roofX"


def _future_off_roof(L):
    _future(L, "pv")["pos"] = [31.013, 13.013]


def _future_off_notch(L):
    # a notch cut into the roof's north edge under the panels: every corner stays inside, an edge crosses
    outline = L["geometry"]["roofs"]["wingN"]["outline"]
    x = outline[1][0]
    outline[2:2] = [[x, 12], [35, 12], [35, 14], [x, 14]]


def _future_kwp(L):
    _future(L, "pv")["kwp"] = 0


def _future_panels(L):
    _future(L, "pv")["panels"] = 12.5


def _future_too_many(L):
    _future(L, "pv")["panels"] = 21


def _future_facts(L):
    _future(L, "pv")["facts"] = ["rida"] * 7


def _future_fact_long(L):
    _future(L, "pv")["facts"][0] = "x" * 81


def _future_as_of(L):
    L["private"]["future"]["as_of"] = "15.01.2026"


def _future_name(L):
    _future(L, "tub")["name"] = ""


def _furniture_kind(L):
    L["geometry"]["furniture"][0]["kind"] = "sink"


def _units(L):
    """The first furniture item as a valid 1.2 m run of base units along x."""
    f = L["geometry"]["furniture"][0]
    f.pop("circle", None)
    f.update(
        kind="base_units",
        rect=[1, 1, 2.2, 1.6],
        y=[0, 0.9],
        along="x",
        fronts=[["door", 0.6], ["drawers", 0.6]],
    )
    return f


def _front_type(L):
    _units(L)["fronts"][0][0] = "hatch"


def _front_width(L):
    _units(L)["fronts"][1][1] = 0


def _front_shape(L):
    _units(L)["fronts"][0] = "door"


def _no_along(L):
    del _units(L)["along"]


def _bad_along(L):
    _units(L)["along"] = "y"


def _no_fronts(L):
    del _units(L)["fronts"]


def _fronts_sum(L):
    _units(L)["fronts"][1][1] = 0.65


def _fronts_sum_on_z(L):
    _units(L)["along"] = "z"


def _fronts_on_table(L):
    f = _units(L)
    f["kind"] = "table"
    del f["along"]


def _along_on_table(L):
    f = _units(L)
    f["kind"] = "table"
    del f["fronts"]


def _units_circle(L):
    f = _units(L)
    del f["rect"]
    f["circle"] = [1, 1, 0.5]


def _sofa_edge(L):
    f = L["geometry"]["furniture"][0]
    f["kind"] = "sofa"
    f["back"] = ["north"]


def _back_on_table(L):
    f = L["geometry"]["furniture"][0]
    f["kind"] = "table"
    f["arm"] = ["x0"]


def _back_on_circle(L):
    f = L["geometry"]["furniture"][0]
    f.pop("rect", None)
    f.update(kind="sofa", circle=[1, 1, 0.5], back=["x0"])


def _vanity(L):
    """The first furniture item as a valid wall-hung vanity of two basins."""
    f = _units(L)
    f.update(kind="vanity", y=[0.45, 0.85], basins=2, finish="anthracite")
    return f


def _vanity_no_basins(L):
    del _vanity(L)["basins"]


def _vanity_three_basins(L):
    _vanity(L)["basins"] = 3


def _basins_on_table(L):
    f = L["geometry"]["furniture"][0]
    f["kind"] = "table"
    f["basins"] = 1


def _unknown_finish(L):
    _vanity(L)["finish"] = "oak"


def _finish_on_bed(L):
    f = L["geometry"]["furniture"][0]
    f["kind"] = "bed"
    f["finish"] = "white"


def _stove_circle(L):
    f = L["geometry"]["furniture"][0]
    f.pop("rect", None)
    f.update(kind="stove", circle=[1, 1, 0.3])


def _mirror_on_floor(L):
    f = L["geometry"]["furniture"][0]
    f.update(kind="mirror", y=[0, 1.8])


def _props(L, *changes):
    _site(L)["props"] = [{"id": "bin_1", "kind": "bin", "at": [2, -4]}, {"id": "lamp_1", "kind": "lamp_post", "at": [3, -4], "rot": 90}]
    for i, change in changes:
        _site(L)["props"][i].update(change)


MUTATIONS = [
    ("props not a list", lambda L: _site(L).update(props={"id": "x"}), "site.props: not a list"),
    ("a prop without an id", lambda L: _props(L, (0, {"id": ""})), "site.props[0]: id is not a non-empty string"),
    ("two props of one id", lambda L: _props(L, (1, {"id": "bin_1"})), "site.props: id 'bin_1' is not unique"),
    ("a prop of no known kind", lambda L: _props(L, (0, {"kind": "gnome"})), "site.props[0]: kind 'gnome' is not one of bin, mailbox"),
    ("a prop without at", lambda L: _props(L, (0, {"at": [2]})), "site.props[0]: at must be [x, z]"),
    ("a prop outside the lot", lambda L: _props(L, (0, {"at": [2, -9]})), "site.props[0]: at is outside the lot"),
    ("a prop turned 45", lambda L: _props(L, (1, {"rot": 45})), "site.props[1]: rot 45 is not one of 0, 90, 180, 270"),
    ("window without sill", _no_sill, "a window needs a sill"),
    ("unknown opening kind", _bad_kind, "is not window, door or glassdoor"),
    ("garage_roof with rect and rects", _both, "site.garage_roof: needs either rect or rects"),
    ("garage_roof with neither", _neither, "site.garage_roof: needs either rect or rects"),
    ("garage_roof with empty rects", _empty, "site.garage_roof.rects: not a non-empty list"),
    ("garage_roof rect of three numbers", _three, "site.garage_roof.rects[0]: rect"),
    ("garage_roof y reversed", _y_reversed, "site.garage_roof: y must be [y0, y1]"),
    ("rect with x0 > x1", _x_reversed, "site.garage_roof.rects[1]: rect"),
    ("a rim too high", lambda L: _gr(L).update(rim=0.3), "site.garage_roof: rim 0.3 is not between 0 and 0.2 m"),
    ("five bands", lambda L: _gr(L).update(bands=5), "site.garage_roof: bands 5 is not a whole number 1 to 4"),
    ("bands too thin", lambda L: _gr(L).update(y=[2.69, 2.7], bands=3), "site.garage_roof: 3 bands do not fit in y [2.69, 2.7]"),
    ("posts not a list", lambda L: L["geometry"]["site"].update(posts={}), "site.posts: not a list"),
    ("a post without top", lambda L: L["geometry"]["site"].update(posts=[{"at": [34, 0]}]), "site.posts[0]: top is not a height over 0.6 m"),
    ("a post off the lot", lambda L: L["geometry"]["site"].update(posts=[{"at": [-500, 0], "top": 2.5}]), "site.posts[0]: at is outside the lot"),
    ("a brace of no direction", lambda L: L["geometry"]["site"].update(posts=[{"at": [34, 0], "top": 2.5, "braces": [[0, 0]]}]), "site.posts[0]: braces must be a list of [dx, dz] directions"),
    ("a post with an unknown key", lambda L: L["geometry"]["site"].update(posts=[{"at": [34, 0], "top": 2.5, "colour": 1}]), "site.posts[0]: unknown key 'colour'"),
    ("private layer missing", _no_private, "layer private is missing"),
    ("key in two layers", _twice, "key ceiling is in more than one layer"),
    ("car path does not clear the drive gate", _short_path, "car: path starts"),
    ("unknown wall finish", _bad_finish, "walls[6]: finish 'brick' is not panel"),
    ("unknown floor finish", _bad_floor, "room r1: floor 'carpet' is not one of tile, paving"),
    ("bar fence of one point", _bar_fence_point, "site.bar_fences[0]: must be [[x, z], [x, z]]"),
    ("trampoline without height", _trampoline_flat, "site.trampoline: height is not a positive number"),
    ("trampoline rect reversed", _trampoline_rect, "site.trampoline: rect"),
    ("slide of three numbers", _slide_three, "site.swing: slide must be [x, z]"),
    ("planter y reversed", _planter_y, "site.planters[0]: y must be [y0, y1]"),
    ("unknown plant", _planter_plant, "site.planters[0]: plant 'palm' is not one of thuja, low"),
    ("unknown opening finish", _opening_finish, "walls[0].openings[2]: finish 'frame' is not one of cladding"),
    ("glass on a window", _glass_on_window, "walls[0].openings[0]: glass is a door's strip"),
    ("a glass strip too wide for its door", _glass_too_wide, "walls[0].openings[2]: glass is a door's strip"),
    ("a glass strip off its leaf", _glass_c_outside, "walls[0].openings[2]: glass is a door's strip"),
    ("panes on a door", lambda L: _panes(L, 2, {}), "walls[0].openings[2]: panes is a window's or glass door's"),
    ("panes as a number", lambda L: _panes(L, 0, 3), "walls[0].openings[0]: panes is a window's or glass door's"),
    ("panes with an unknown key", lambda L: _panes(L, 0, {"x": [0.5]}), "walls[0].openings[0]: panes is"),
    ("a pane bar on the edge", lambda L: _panes(L, 0, {"v": [0, 0.5]}), "walls[0].openings[0]: panes is"),
    ("pane bars out of order", lambda L: _panes(L, 0, {"h": [0.6, 0.4]}), "walls[0].openings[0]: panes is"),
    ("seven pane bars", lambda L: _panes(L, 0, {"v": [i / 8 for i in range(1, 8)]}), "walls[0].openings[0]: panes is"),
    ("a pane bar that is no number", lambda L: _panes(L, 0, {"v": ["0.5"]}), "walls[0].openings[0]: panes is"),
    ("pane bars not a list", lambda L: _panes(L, 0, {"v": 0.5}), "walls[0].openings[0]: panes is"),
    ("sidelights on a window", lambda L: _lights(L, [{"end": "a", "w": 0.2}], 0), "walls[0].openings[0]: sidelights is a door's"),
    ("sidelights empty", lambda L: _lights(L, []), "walls[0].openings[2]: sidelights is a door's"),
    ("a sidelight at no end", lambda L: _lights(L, [{"end": "c", "w": 0.2}]), "walls[0].openings[2]: sidelights is"),
    ("two sidelights at one end", lambda L: _lights(L, [{"end": "a", "w": 0.1}, {"end": "a", "w": 0.1}]), "walls[0].openings[2]: sidelights is"),
    ("a sidelight of no width", lambda L: _lights(L, [{"end": "a", "w": 0}]), "walls[0].openings[2]: sidelights is"),
    ("a sidelight thinner than its frame", lambda L: _lights(L, [{"end": "a", "w": 0.05}]), "walls[0].openings[2]: sidelights is"),
    ("a sidelight that leaves no leaf", lambda L: _lights(L, [{"end": "a", "w": 0.8}]), "walls[0].openings[2]: sidelights is"),
    ("a sidelight beside a glass strip", lambda L: (_lights(L, [{"end": "a", "w": 0.2}]), _walls(L)[0]["openings"][2].update(glass=0.1)), "walls[0].openings[2]: sidelights is"),
    ("a sidelight on an open door", lambda L: (_lights(L, [{"end": "a", "w": 0.2}]), _walls(L)[0]["openings"][2].update(hinge="a", swing=[0, 1])), "walls[0].openings[2]: sidelights is"),
    ("ground above the floor", lambda L: L["geometry"].update(ground=0.3), "geometry: ground 0.3 is not 0 or -1.5 to -0.2"),
    ("ground a hair under the floor", lambda L: L["geometry"].update(ground=-0.1), "geometry: ground -0.1 is not 0 or"),
    ("ground too low", lambda L: L["geometry"].update(ground=-2), "geometry: ground -2 is not 0 or"),
    ("ground a word", lambda L: L["geometry"].update(ground="low"), "geometry: ground 'low' is not 0 or"),
    ("a hinge on a window", _hinge_on_window, "walls[0].openings[0]: an open door has hinge a or b"),
    ("a swing along the wall", _swing_along_wall, "walls[0].openings[2]: an open door has hinge a or b"),
    ("a hinge without a swing", _hinge_without_swing, "walls[0].openings[2]: an open door has hinge a or b"),
    ("a door opened past 180", _open_too_far, "walls[0].openings[2]: an open door has hinge a or b"),
    ("unknown light kind", _light_kind, "site.lights[0]: kind 'spot' is not one of ceiling, wall"),
    ("wall light without face", _light_face, "site.lights[1]: a wall light needs face [dx, dz], its outward direction"),
    ("light off the lot", _light_off_lot, "site.lights[0]: pos is outside the lot"),
    ("icicle path of one point", _festive_one_point, "site.festive.icicles[0]: path must be two or more [x, y, z] points"),
    ("icicle point off the lot", _festive_off_lot, "site.festive.icicles[1]: a point is outside the lot"),
    ("icicle drop of 2", _festive_drop, "site.festive.icicles[0]: drop must be above 0 and at most 1"),
    ("christmas tree off the lot", _christmas_tree_off_lot, "site.festive.christmas_trees[0]: pos is outside the lot"),
    ("christmas tree wider than tall", _christmas_tree_wide, "site.festive.christmas_trees[0]: base must be above 0 and at most the height"),
    ("unknown planter finish", _planter_finish, "site.planters[1]: finish 'brick' is not one of frame, cladding"),
    ("step without height", _step_height, "site.steps[0]: height is not a positive number"),
    ("planter not an object", _planter_list, "site.planters[0]: not a JSON object"),
    ("step rect reversed", _step_rect, "site.steps[0]: rect"),
    ("unknown future kind", _future_kind, "future item tub: kind 'sauna' is not one of"),
    ("future id twice", _future_dup, "future.items: id 'pv' is not unique"),
    ("future pos of one number", _future_pos, "future item tub: pos must be [x, z]"),
    ("future item off the lot", _future_off_lot, "future item greenhouse: pos is outside the lot"),
    ("future item outside the walls' box without a lot", _future_off_walls, "future item greenhouse: pos is outside the lot"),
    ("future rot of 45", _future_rot, "future item charger: rot 45 is not one of"),
    ("future size not positive", _future_size, "future item greenhouse: size must be [w, d]"),
    ("pv without size", _future_pv_size, "future item pv: size must be [w, d]"),
    ("pv on an unknown roof", _future_roof, "future item pv: roof 'roofX' is not a roof"),
    ("pv over the roof's edge", _future_off_roof, "future item pv: its rectangle is not inside roof wingN's outline"),
    ("pv over a notch in the roof", _future_off_notch, "future item pv: its rectangle is not inside roof wingN's outline"),
    ("pv kwp zero", _future_kwp, "future item pv: kwp is not a positive number"),
    ("pv panels not whole", _future_panels, "future item pv: panels is not a positive whole number"),
    ("pv panels do not fit", _future_too_many, "future item pv: 21 panels do not fit in 3.5 x 11.5 m (at most 20)"),
    ("seven facts", _future_facts, "future item pv: facts must be a list of at most 6 lines"),
    ("a fact of 81 characters", _future_fact_long, "future item pv: every fact must be a line of 1 to 80 characters"),
    ("as_of not ISO", _future_as_of, "future: as_of '15.01.2026' is not a date YYYY-MM-DD"),
    ("future name empty", _future_name, "future item tub: name missing"),
    ("unknown furniture kind", _furniture_kind, "furniture[0]: kind 'sink' is not one of bed, headboard"),
    ("unknown front type", _front_type, "furniture[0].fronts[0]: type 'hatch' is not one of door, drawers"),
    ("front of no width", _front_width, "furniture[0].fronts[1]: width 0 is not a positive number"),
    ("front not a pair", _front_shape, "furniture[0].fronts[0]: must be [type, width]"),
    ("units without along", _no_along, "furniture[0]: along None is not x or z"),
    ("units along y", _bad_along, "furniture[0]: along 'y' is not x or z"),
    ("units without fronts", _no_fronts, "furniture[0]: fronts must be a list of [type, width]"),
    ("fronts that miss the width", _fronts_sum, "furniture[0]: fronts sum to 1.250 m, the item is 1.200 m on x"),
    ("fronts measured on along", _fronts_sum_on_z, "furniture[0]: fronts sum to 1.200 m, the item is 0.600 m on z"),
    ("fronts on a table", _fronts_on_table, "furniture[0]: fronts is only for base_units"),
    ("along on a table", _along_on_table, "furniture[0]: along is only for base_units"),
    ("units on a circle", _units_circle, "furniture[0]: a run of units needs a rect"),
    ("sofa back on an unknown edge", _sofa_edge, "furniture[0]: back must be a list of x0, x1, z0, z1"),
    ("arm on a table", _back_on_table, "furniture[0]: arm is only for sofa"),
    ("a chair with two backs", _chair_two_backs, "furniture[0]: a chair's back is 1 edge"),
    ("sofa back on a circle", _back_on_circle, "furniture[0]: back needs a rect"),
    ("vanity without basins", _vanity_no_basins, "furniture[0]: basins None is not 1 or 2"),
    ("vanity of three basins", _vanity_three_basins, "furniture[0]: basins 3 is not 1 or 2"),
    ("basins on a table", _basins_on_table, "furniture[0]: basins is only for vanity"),
    ("unknown finish", _unknown_finish, "furniture[0]: finish 'oak' is not one of kitchen, anthracite, white"),
    ("finish on a bed", _finish_on_bed, "furniture[0]: finish is only for base_units"),
    ("stove on a circle", _stove_circle, "furniture[0]: a stove needs a rect"),
    ("mirror on the floor", _mirror_on_floor, "furniture[0]: a mirror hangs on the wall, its y0 above its floor 0"),
    ("picture on the floor", _picture_on_floor, "furniture[0]: a picture hangs on the wall, its y0 above its floor 0"),
    ("bloom on a table", _bloom_on_table, "furniture[0]: bloom is true or false on a plant"),
    ("art past the palettes", _art_too_high, "furniture[0]: art is 0 to 3 on a picture"),
    ("open without a hinge", _open_without_hinge, "walls[0].openings[2]: an open door has hinge a or b"),
    ("a kitchen finish on a desk", _kitchen_finish_on_desk, "furniture[0]: finish 'anthracite' is not one of dark_oak, medium_oak"),
]


class Mutations(unittest.TestCase):
    def test_props_of_every_kind_validate(self):
        L = layers()
        _site(L)["props"] = [{"id": f"p{i}", "kind": k, "at": [2 + i, 2], "rot": [0, 90, 180, 270][i % 4]} for i, k in enumerate(hm.PROP_KINDS)]
        self.assertEqual([p for p in hm.validate(L) if "props" in p], [])

    def test_panes_sidelights_and_ground_validate(self):
        for panes in ({}, {"v": []}, {"v": [0.22]}, {"h": [0.5]}, {"v": [0.1, 0.9], "h": [0.3, 0.6]}):
            L = layers()
            _panes(L, 0, panes)
            self.assertEqual(hm.validate(L), [], panes)
        for lights in ([{"end": "a", "w": 0.3}], [{"end": "a", "w": 0.15}, {"end": "b", "w": 0.2}]):
            L = layers()
            _walls(L)[0]["openings"][2].update(w=1.0)
            _lights(L, lights)
            self.assertEqual(hm.validate(L), [], lights)
        for ground in (0, -0.2, -1.5):
            L = layers()
            L["geometry"]["ground"] = ground
            self.assertEqual(hm.validate(L), [], ground)

    def test_each_mutation_reports_its_problem(self):
        base = layers()
        for name, mutate, problem in MUTATIONS + LOOK_MUTATIONS:
            with self.subTest(name):
                L = copy.deepcopy(base)
                mutate(L)
                problems = hm.validate(L)
                self.assertTrue(any(problem in p for p in problems), f"{problem!r} not in {problems}")


TUB_FULL = {
    "shape": "octagon", "deck": {"size": [3.6, 3.2], "offset": [-0.4, 0]}, "screens": ["n", "e"], "stove": "n",
    "walks": [[-6, 0, -2, 1], [-3, 0.5, -2, 1.7]], "walk_leds": [0],
}
FESTOON = {
    "id": "festoon", "kind": "festoon", "name": "Garland", "pos": [20, 14], "rot": 0, "as_of": "2026-01-01",
    "path": [[0, 2.7, 0], [3, 2.7, 1], [3, 2.8, -2]], "posts": [[0, 0, 2.8], [3, -2, 2.8]], "facts": [],
}


class FutureTub(unittest.TestCase):
    def problems(self, tub=None, festoon=None, rot=None, pos=None, drop=()):
        L = layers()
        it = _future(L, "tub")
        it.update(copy.deepcopy(TUB_FULL) if tub is None else tub)
        for k in drop:
            it.pop(k, None)
        if rot is not None:
            it["rot"] = rot
        if pos is not None:
            it["pos"] = pos
        if festoon is not None:
            _future(L).append({**copy.deepcopy(FESTOON), **festoon})
        return hm.validate(L)

    def test_an_octagon_tub_with_its_deck_and_a_festoon_pass(self):
        self.assertEqual(self.problems(festoon={}), [])

    def test_each_wrong_tub_field_is_refused(self):
        for name, tub, problem in [
            ("shape", {"shape": "square"}, "shape 'square' is not one of"),
            ("deck size", {"deck": {"size": [0, 3], "offset": [0, 0]}}, "deck must be"),
            ("deck not holding the tub", {"deck": {"size": [1.5, 1.5], "offset": [0, 0]}}, "the deck does not hold the tub"),
            ("edge", {"screens": ["x"]}, "screens must be distinct edges"),
            ("repeated edge", {"screens": ["n", "n"]}, "screens must be distinct edges"),
            ("stove edge", {"stove": "up"}, "stove must be one edge"),
            ("walk reversed", {"walks": [[-2, 0, -6, 1]]}, "walks must be"),
            ("walk off the lot", {"walks": [[-40, 0, -6, 1]]}, "a walk is outside the lot"),
            ("repeated led", {"walk_leds": [0, 0]}, "walk_leds must be distinct indexes"),
            ("led past the walks", {"walk_leds": [2]}, "walk_leds must be distinct indexes"),
            ("as_of", {"as_of": "6.12.2026"}, "as_of '6.12.2026' is not a date"),
        ]:
            with self.subTest(name):
                self.assertTrue(any(problem in p for p in self.problems(tub=dict(TUB_FULL, **tub))), name)

    def test_a_deck_outside_the_lot_is_refused(self):
        tub = dict(TUB_FULL, walks=[[-0.5, 0, 1, 1]], walk_leds=[0])
        self.assertIn("future item tub: the deck is outside the lot", self.problems(tub=tub, pos=[1, 14]))

    def test_the_deck_fields_need_an_octagon(self):
        self.assertIn("future item tub: deck, screens, stove, walks and walk_leds need shape octagon", self.problems(tub=dict(TUB_FULL, shape="round")))

    def test_screens_stove_and_walks_need_a_deck(self):
        for key in ("screens", "stove", "walks"):
            with self.subTest(key):
                self.assertIn(f"future item tub: {key} needs a deck", self.problems(drop=("deck",)))

    def test_tub_fields_on_another_kind_are_refused(self):
        for key, value in dict(TUB_FULL).items():
            with self.subTest(key):
                L = layers()
                _future(L, "greenhouse")[key] = value
                self.assertIn(f"future item greenhouse: {key} not allowed on kind greenhouse", [p.replace(", ".join(k for k in (*hm.TUB_FIELDS, "path", "posts") if k in _future(L, "greenhouse")), key) for p in hm.validate(L)])

    def test_a_woodstore_is_sized_like_a_greenhouse_and_has_no_other_fields(self):
        L = layers()
        _future(L).append({"id": "store", "kind": "woodstore", "name": "Store", "pos": [22.0, 24.0], "size": [2, 0.75], "rot": 90, "facts": []})
        self.assertEqual(hm.validate(L), [])
        _future(L, "store")["path"] = [[0, 2, 0], [1, 2, 0]]
        self.assertIn("future item store: path not allowed on kind woodstore", hm.validate(L))
        del _future(L, "store")["path"]
        _future(L, "store")["size"] = [2, 0]
        self.assertIn("future item store: size must be [w, d], both positive", hm.validate(L))

    def test_the_deck_turns_with_the_item_as_the_engine_turns_it(self):
        # at rot 90 (dx, dz) lands at (-dz, dx): this deck reaches 4.6 m east of pos only unturned
        tub = dict(TUB_FULL, deck={"size": [3, 3], "offset": [0.2, 0]}, walks=[[-1, -1, 21, 1]])
        self.assertEqual(self.problems(tub=tub, pos=[18, 14], rot=0), [])
        self.assertTrue(any("a walk is outside the lot" in p for p in self.problems(tub=tub, pos=[18, 14], rot=90)))
        # unturned, its x reach is 21 m east of 18; turned it is 21 m south of 14, inside; so move the
        # tub to where only the turned one leaves the lot
        self.assertTrue(any("a walk is outside the lot" in p for p in self.problems(tub=tub, pos=[10, 20], rot=90)))
        self.assertEqual(self.problems(tub=tub, pos=[10, 20], rot=0), [])

    def test_a_deck_corner_leaves_the_lot_only_when_turned_the_engines_way(self):
        # the deck's north-most point is 1.85 m from pos at rot 0 and 2.25 m at rot 90, where
        # (dx, dz) lands at (-dz, dx); the lot's edge is at z -6
        tub = dict(TUB_FULL, walks=[[-1, -1, 1, 1]], walk_leds=[0])
        pos = [22, -3.9]
        self.assertEqual(self.problems(tub=tub, pos=pos, rot=0), [])
        self.assertIn("future item tub: the deck is outside the lot", self.problems(tub=tub, pos=pos, rot=90))

    def test_festoon_refusals(self):
        for name, change, problem in [
            ("one point", {"path": [[0, 2, 0]]}, "path must be two or more"),
            ("y 0", {"path": [[0, 0, 0], [1, 2, 0]]}, "path must be two or more"),
            ("y 7", {"path": [[0, 7, 0], [1, 2, 0]]}, "path must be two or more"),
            ("point off the lot", {"path": [[0, 2, 0], [90, 2, 0]]}, "a path point is outside the lot"),
            ("post h 0", {"posts": [[0, 0, 0]]}, "posts must be"),
            ("post off the lot", {"posts": [[90, 0, 2]]}, "a post is outside the lot"),
            ("size", {"size": [1, 1]}, "size does not belong to a festoon"),
            ("tub field", {"deck": {"size": [1, 1], "offset": [0, 0]}}, "deck does not belong to a festoon"),
        ]:
            with self.subTest(name):
                self.assertTrue(any(problem in p for p in self.problems(festoon=change)), name)

    def test_path_on_another_kind_is_refused(self):
        L = layers()
        _future(L, "tub")["path"] = [[0, 1, 0], [1, 1, 0]]
        self.assertTrue(any("path" in p for p in hm.validate(L)))

    def test_walks_need_walk_leds_to_index_them(self):
        self.assertIn("future item tub: walk_leds must be distinct indexes into walks", self.problems(drop=("walks", "stove", "screens"), tub={"walk_leds": [0]}))


def twostorey():
    return hm.read_layers(TWOSTOREY)


def _geo(L):
    return L["geometry"]


# mutations of the two-storey fixture: (name, mutate(layers), substring of the problem)
TWO_MUTATIONS = [
    ("a roof kind that does not exist", lambda L: _geo(L)["roofs"]["main"].update(kind="mansard"), "roof main: kind 'mansard' is not one of"),
    ("wings that only touch", lambda L: _geo(L)["roofs"]["main"].update(rects=[[0, 0, 6, 8], [6, 0, 12, 8]]), "roof main: rects[0] and rects[1] only touch"),
    ("wings that only meet at a corner", lambda L: _geo(L)["roofs"]["main"].update(rects=[[0, 0, 6, 8], [6, 8, 12, 14]]), "only touch"),
    ("wings apart", lambda L: _geo(L)["roofs"]["main"].update(rects=[[0, 0, 6, 8], [7, 0, 12, 8]]), "roof main: its wings do not overlap into one roof"),
    ("a reversed wing", lambda L: _geo(L)["roofs"]["main"]["rects"].__setitem__(0, [12, 0, 0, 8]), "roof main: rects[0]"),
    ("a gable ridge that is no axis", lambda L: _geo(L)["roofs"]["garage"].update(ridge="y"), "roof garage: a gable roof's ridge must be x or z"),
    ("a hip roof without eave_y", lambda L: _geo(L)["roofs"]["main"].pop("eave_y"), "roof main: eave_y is not a number"),
    ("a hip roof without a pitch", lambda L: _geo(L)["roofs"]["main"].pop("pitch_deg"), "roof main: needs pitch_deg or slope"),
    ("a flat roof without y", lambda L: _geo(L)["roofs"]["porch"].pop("y"), "roof porch: a flat roof needs y"),
    ("a hip roof with an outline", lambda L: _geo(L)["roofs"]["main"].update(outline=[[0, 0], [1, 0], [1, 1]]), "roof main: a hip roof has rects, not an outline"),
    ("levels not ascending", lambda L: _geo(L).update(levels=[0, 3, 2]), "geometry: levels [0, 3, 2] must be ascending"),
    ("levels not from 0", lambda L: _geo(L).update(levels=[0.5, 3]), "must be ascending floor heights holding 0"),
    ("levels without 0", lambda L: _geo(L).update(levels=[-2.5, 3]), "must be ascending floor heights holding 0"),
    ("levels with a word, furniture standing", lambda L: _geo(L).update(levels=[0, "up"]), "must be ascending floor heights holding 0"),
    ("ceilings not a list", lambda L: _geo(L).update(ceilings=3), "ceilings must be one number per level"),
    ("ceilings not one per level", lambda L: _geo(L).update(ceilings=[2.6]), "geometry: ceilings must be one number per level (2)"),
    ("a ceiling too low", lambda L: _geo(L).update(ceilings=[2.6, 1.5]), "geometry: ceilings[1] 1.5 is not more than 1.8"),
    ("the ground ceiling not ceiling", lambda L: _geo(L).update(ceilings=[2.4, 2.5]), "geometry: ceilings[0] is not ceiling 2.6"),
    ("a cut into the storey above", lambda L: (_geo(L).update(ceiling=2.95, ceilings=[2.95, 2.5])), "geometry: level 0's cut 2.95 is not 0.1 under level 1's floor 3 over it"),
    ("a room type that does not exist", lambda L: L["rooms"]["rooms"][3].update(type="ballroom"), "room bed: type 'ballroom' is not one of"),
    ("furnish not a boolean", lambda L: L["rooms"]["rooms"][3].update(furnish="no"), "room bed: furnish is true or false"),
    ("a stair without up", lambda L: _geo(L)["furniture"].append({"kind": "stair", "rect": [1, 1, 2, 4], "y": [0, 3]}), "a stair's up None is not one of"),
    ("up on a table", lambda L: _geo(L)["furniture"].append({"kind": "table", "rect": [1, 1, 2, 2], "y": [0, 0.75], "up": "x0"}), "up is only for stair"),
    ("a landing without a rect", lambda L: _geo(L)["furniture"].append({"kind": "landing", "circle": [1, 1, 0.5], "y": [1.2, 1.4]}), "a landing needs a rect"),
    ("furniture below the lowest floor", lambda L: _geo(L)["furniture"].append({"rect": [1, 1, 2, 2], "y": [-0.5, 0.5]}), "y0 -0.5 is below the lowest floor 0"),
    ("furniture on a level that does not exist", lambda L: _geo(L)["furniture"].append({"rect": [1, 1, 2, 2], "y": [0, 0.5], "level": 4}), "level 4 is not an index into levels"),
    ("level_names not a level", lambda L: L["showcase"]["showcase"].update(level_names={"5": "Katusealune"}), "showcase.level_names: '5' is not a level index"),
    ("a level name too long", lambda L: L["showcase"]["showcase"].update(level_names={"1": "x" * 30}), "showcase.level_names[1]: a name of 1 to 24 characters"),
    ("a basement outside the house", lambda L: (_geo(L).update(levels=[-2.6, 0, 3]), [w.update(level=w.get("level", 0) + 1) for w in _geo(L)["walls"]], [c.update(level=c.get("level", 0) + 1) for c in _geo(L)["chimneys"]], [r.update(level=r.get("level", 0) + 1) for r in L["rooms"]["rooms"]], L["rooms"]["rooms"].append({"id": "pit", "name": "Kelder", "level": 0, "rects": [[30, 30, 33, 33]]})), "room pit: a room below ground must lie inside the ground storey's rooms' box"),
    ("a wall on a level that does not exist", lambda L: _geo(L)["walls"][9].update(level=2), "walls[9]: level 2 is not an index into levels"),
    ("a room on a level that does not exist", lambda L: L["rooms"]["rooms"][3].update(level=-1), "room bed: level -1 is not an index"),
    ("an upper wall's top under its floor", lambda L: _geo(L)["walls"][15].update(top=2.8), "walls[15]: top 2.8 is not above its level's floor 3"),
    ("an upper wall under a roof below its floor", lambda L: _geo(L)["walls"][9].update(top="garage"), "walls[9]: roof garage runs below its level's floor 3"),
    ("chimneys not a list", lambda L: _geo(L).update(chimneys={}), "geometry: chimneys is not a list"),
    ("a chimney not an object", lambda L: _geo(L)["chimneys"].append([1, 2]), "chimneys[4]: is not a JSON object"),
    ("a chimney without an id", lambda L: _geo(L)["chimneys"][0].pop("id"), "chimneys[0]: id is not a name"),
    ("two chimneys with one id", lambda L: _geo(L)["chimneys"][1].update(id="hearth"), "chimneys: id 'hearth' is not unique"),
    ("a reversed chimney rect", lambda L: _geo(L)["chimneys"][0].update(rect=[3.6, 6, 3, 6.6]), "chimneys[0]: rect [3.6, 6, 3, 6.6] is not"),
    ("a chimney on a level that does not exist", lambda L: _geo(L)["chimneys"][3].update(level=2), "chimneys[3]: level 2 is not an index into levels"),
    ("a chimney top too near its floor", lambda L: _geo(L)["chimneys"][3].update(top=3.4), "chimneys[3]: top 3.4 is not 0.5 or more above its floor 3"),
    ("a chimney without a top", lambda L: _geo(L)["chimneys"][0].pop("top"), "chimneys[0]: top None is not"),
    ("an unknown chimney key", lambda L: _geo(L)["chimneys"][0].update(what="x"), "chimneys[0]: unknown key 'what'"),
]


class RoofKinds(unittest.TestCase):
    def test_the_two_storey_fixture_validates(self):
        self.assertEqual(hm.validate(twostorey()), [])

    def test_chimneys_are_optional_and_may_stand_outside_the_walls(self):
        L = twostorey()
        self.assertEqual(_geo(L)["chimneys"][1]["rect"][0], -0.8)
        _geo(L).pop("chimneys")
        self.assertEqual(hm.validate(L), [])

    def test_each_mutation_reports_its_problem(self):
        base = twostorey()
        for name, mutate, problem in TWO_MUTATIONS:
            with self.subTest(name):
                L = copy.deepcopy(base)
                mutate(L)
                problems = hm.validate(L)
                self.assertTrue(any(problem in p for p in problems), f"{problem!r} not in {problems}")

    def _pv_on(self, roof, **item):
        L = layers()
        L["geometry"]["roofs"]["wingN"] = roof
        _future(L, "pv").update(item)
        return L, [p for p in hm.validate(L) if p.startswith("future item pv")]

    def test_pv_on_a_gable_face(self):
        gable = {"kind": "gable", "ridge": "x", "rects": [[30, 3, 38, 23]], "eave_y": 4, "slope": 0.2, "thick": 0.3}
        # on the +z face, and one corner on the ridge still counts
        self.assertEqual(self._pv_on(gable, pos=[34.013, 18.013], size=[7, 4], panels=8)[1], [])
        self.assertEqual(self._pv_on(gable, pos=[34.013, 15.013], size=[7, 4.026], panels=8)[1], [])
        problems = self._pv_on(gable, pos=[34.013, 13.013], size=[7, 4], panels=8)[1]
        self.assertEqual(problems, ["future item pv: its rectangle is not on one face of roof wingN"])
        problems = self._pv_on(gable, pos=[39.013, 18.013], size=[3.5, 4], panels=2)[1]
        self.assertEqual(problems, ["future item pv: its rectangle is not on one face of roof wingN"], "off the wing")

    def test_pv_on_a_hip_face(self):
        hip = {"kind": "hip", "rects": [[30, 3, 38, 23]], "eave_y": 4, "slope": 0.2, "thick": 0.3}
        self.assertEqual(self._pv_on(hip, pos=[34.013, 4.013], size=[1.8, 1.2], panels=1)[1], [], "on the end face")
        # across a hip's diagonal onto the end face
        problems = self._pv_on(hip, pos=[34.013, 6.513], size=[7, 2.4], panels=2)[1]
        self.assertEqual(problems, ["future item pv: its rectangle is not on one face of roof wingN"])

    def test_pv_half_under_a_higher_wing_is_refused(self):
        roof = {"kind": "gable", "ridge": "x", "rects": [[30, 3, 38, 9], [32, 0, 36, 26]], "eave_y": 4, "slope": 0.2, "thick": 0.3}
        self.assertEqual(self._pv_on(roof, pos=[31.013, 7.513], size=[1.4, 2.2], panels=1)[1], [])
        self.assertEqual(self._pv_on(roof, pos=[34.013, 7.513], size=[1.4, 2.2], panels=1)[1], [], "on the higher wing's face")
        problems = self._pv_on(roof, pos=[32.013, 7.513], size=[1.4, 2.2], panels=1)[1]
        self.assertEqual(problems, ["future item pv: its rectangle is not on one face of roof wingN"])
        # the higher wing crosses the middle, every corner on the lower wing
        problems = self._pv_on(roof, pos=[34.013, 7.513], size=[6, 2], panels=2)[1]
        self.assertEqual(problems, ["future item pv: its rectangle is not on one face of roof wingN"])
        hip = {"kind": "hip", "rects": [[20, 4, 40, 14], [28, -6, 32, 24]], "eave_y": 4, "slope": 0.2, "thick": 0.3}
        problems = self._pv_on(hip, pos=[30.013, 12.513], size=[10, 1.6], panels=2)[1]
        self.assertEqual(problems, ["future item pv: its rectangle is not on one face of roof wingN"])

    def test_pv_fits_along_the_slope(self):
        # 1.7 m of plan up a 45 degree face is 2.4 m of roof: two landscape rows, not one
        steep = {"kind": "gable", "ridge": "x", "rects": [[30, 3, 38, 23]], "eave_y": 4, "slope": 1.0, "thick": 0.3}
        L, problems = self._pv_on(steep, pos=[34.013, 20.013], size=[3.5, 1.7], panels=4)
        self.assertEqual(problems, [])
        self.assertAlmostEqual(hm.pv_size(_future(L, "pv"), steep)[1], 1.7 * math.sqrt(2))
        turned = self._pv_on(steep, pos=[34.013, 20.013], size=[1.7, 3.5], rot=90, panels=4)[1]
        self.assertEqual(turned, [])
        self.assertIn("5 panels do not fit", self._pv_on(steep, pos=[34.013, 20.013], size=[3.5, 1.7], panels=5)[1][0])

    def test_pv_on_a_flat_roof_is_refused(self):
        flat = {"kind": "flat", "rects": [[30, 3, 38, 23]], "y": 4, "thick": 0.3}
        self.assertEqual(self._pv_on(flat)[1], ["future item pv: roof wingN is flat; PV lies on a shed, hip or gable roof"])

    def test_heights_of_each_kind(self):
        roofs = _geo(twostorey())["roofs"]
        main, porch, garage = roofs["main"], roofs["porch"], roofs["garage"]
        slope = math.tan(math.radians(22))
        # hip: eave at the edge, rising by the distance to the nearest edge
        self.assertAlmostEqual(hm.roof_height(main, -0.5, 4), 5.4)
        self.assertAlmostEqual(hm.roof_height(main, 0.5, 4), 5.4 + slope)
        self.assertAlmostEqual(hm.roof_height(main, 6, 4), 5.4 + 4.5 * slope, msg="the long wing's ridge")
        self.assertAlmostEqual(hm.roof_height(main, 12, 4), 5.4 + 0.5 * slope, msg="its hipped end")
        # gable, ridge along z: across x only, so the gable end stands at the ridge's height
        gs = math.tan(math.radians(30))
        self.assertAlmostEqual(hm.roof_height(garage, 18, 0.6), 2.5 + 3.3 * gs)
        self.assertAlmostEqual(hm.roof_height(garage, 15, 5), 2.5 + 0.3 * gs)
        # flat
        self.assertEqual(hm.roof_height(porch, 13, 4), 3.3)
        # outside every wing: the nearest wing at the nearest point
        self.assertAlmostEqual(hm.roof_height(main, -3, 4), 5.4)
        self.assertAlmostEqual(hm.roof_height(garage, 18, -1), 2.5 + 3.3 * gs)

    def test_the_l_valley_is_both_wings_roofs(self):
        main = _geo(twostorey())["roofs"]["main"]
        slope = math.tan(math.radians(22))
        a, b = main["rects"]
        wing = lambda q, x, z: 5.4 + slope * min(x - q[0], q[2] - x, z - q[1], q[3] - z)
        # the inner corner (6.5, 8.5): on its 45-degree diagonal into the overlap both wings agree
        for t in (0.5, 1.5, 3):
            x, z = 6.5 - t, 8.5 - t
            self.assertAlmostEqual(wing(a, x, z), wing(b, x, z))
            self.assertAlmostEqual(hm.roof_height(main, x, z), wing(a, x, z))
        # off the diagonal the higher wing wins
        self.assertAlmostEqual(hm.roof_height(main, 3, 7), max(wing(a, 3, 7), wing(b, 3, 7)))

    def test_rects_bbox_and_area(self):
        roofs = _geo(twostorey())["roofs"]
        self.assertEqual(hm.roof_bbox(roofs["main"]), [-0.5, -0.5, 12.5, 14.5])
        self.assertAlmostEqual(hm.roof_area(roofs["main"]), 13 * 9 + 7 * 6)
        self.assertEqual(hm.roof_rects(roofs["garage"]), [[14.7, 0.6, 21.3, 8.4]])
        wing_n = _geo(layers())["roofs"]["wingN"]
        self.assertEqual(hm.roof_bbox(wing_n), [30.7, 3.7, 37.3, 22.3])
        self.assertEqual(hm.roof_rects(wing_n), [hm.roof_bbox(wing_n)])
        self.assertAlmostEqual(hm.roof_area(wing_n), 6.3 * 18.6 + 0.3 * 8)
        # a shed roof's height is its plane, the same at every z
        self.assertAlmostEqual(hm.roof_height(wing_n, 37.3, 5), 5)
        self.assertAlmostEqual(hm.roof_height(wing_n, 31, 20), 5 - 6.3 * math.tan(math.radians(7)))

    def test_shed_four_directions_and_roof_planes(self):
        outline = [[0, 0], [10, 0], [10, 8], [0, 8]]
        slope = 0.2
        cases = [
            ("east", {"high_x": 0, "high_y": 4.0}, (0, 0, 4.0), (10, 5, 2.0), (-slope, 0.0, 4.0)),
            ("west", {"high_x": 10, "high_y": 4.0}, (10, 0, 4.0), (0, 5, 2.0), (slope, 0.0, 2.0)),
            ("south", {"high_z": 0, "high_y": 4.0}, (5, 0, 4.0), (5, 8, 2.4), (0.0, -slope, 4.0)),
            ("north", {"high_z": 8, "high_y": 4.0}, (5, 8, 4.0), (5, 0, 2.4), (0.0, slope, 2.4)),
        ]
        for falls, ref, (x0, z0, y0), (x1, z1, y1), plane in cases:
            r = {"outline": outline, "slope": slope, "falls": falls, "thick": 0.2, **ref}
            self.assertEqual(hm._roof_problems("r", r), [], falls)
            self.assertAlmostEqual(hm.roof_height(r, x0, z0), y0)
            self.assertAlmostEqual(hm.roof_height(r, x1, z1), y1)
            planes = hm.roof_planes(r)
            self.assertEqual(len(planes), 1)
            for got, want in zip(planes[0][0], plane):
                self.assertAlmostEqual(got, want)
        bad_dir = {"outline": outline, "slope": slope, "falls": "up", "high_x": 0, "high_y": 4.0, "thick": 0.2}
        self.assertTrue(any("east, west, north or south" in p for p in hm._roof_problems("r", bad_dir)))
        missing_hz = {"outline": outline, "slope": slope, "falls": "north", "high_x": 0, "high_y": 4.0, "thick": 0.2}
        self.assertTrue(any("high_z is not a number" in p for p in hm._roof_problems("r", missing_hz)))
        # wing roofs return one plane list per wing aligned with roof_rects()
        roofs = _geo(twostorey())["roofs"]
        main = roofs["main"]
        main_planes = hm.roof_planes(main)
        self.assertEqual(len(main_planes), len(hm.roof_rects(main)))
        for q, ps in zip(hm.roof_rects(main), main_planes):
            cx, cz = (q[0] + q[2]) / 2, (q[1] + q[3]) / 2
            self.assertAlmostEqual(min(a * cx + b * cz + c for a, b, c in ps), hm._wing_height(main, q, cx, cz))
        self.assertEqual(hm.roof_planes(roofs["porch"]), [[(0.0, 0.0, float(roofs["porch"]["y"]))]])


def _fixture(L, i):
    return _geo(L)["fixtures"][i]


def _living_light(L):
    return next(d for d in L["private"]["devices"] if d["entity"] == "light.test_living")


# mutations of the test house's fixtures: (name, mutate(layers), substring of the problem)
FIXTURE_MUTATIONS = [
    ("fixtures not a list", lambda L: _geo(L).update(fixtures={}), "geometry: fixtures is not a list"),
    ("a fixture not an object", lambda L: _geo(L)["fixtures"].append([1, 2]), "fixtures[3]: not a JSON object"),
    ("a fixture without an id", lambda L: _fixture(L, 0).pop("id"), "fixtures[0]: id is not a name"),
    ("two fixtures with one id", lambda L: _fixture(L, 1).update(id="sofa-wash"), "fixtures: id 'sofa-wash' is not unique"),
    ("an unknown kind", lambda L: _fixture(L, 0).update(kind="floor_lamp"), "fixture sofa-wash: kind 'floor_lamp' is not one of"),
    ("an unknown finish", lambda L: _fixture(L, 2).update(finish="brass"), "fixture bed-pendant: finish 'brass' is not one of"),
    ("an unknown key", lambda L: _fixture(L, 0).update(colour="red"), "fixture sofa-wash: unknown key 'colour'"),
    ("night not a boolean", lambda L: _fixture(L, 1).update(night="no"), "fixture bed-spot: night is true or false"),
    ("a level that does not exist", lambda L: _fixture(L, 0).update(level=3), "fixture sofa-wash: level 3 is not an index"),
    ("pos not a point", lambda L: _fixture(L, 0).update(pos=[1, 2]), "fixture sofa-wash: pos must be [x, y, z]"),
    ("a fixture in no room", lambda L: _fixture(L, 2).update(pos=[10, 2.2, 10]), "fixture bed-pendant: pos (10, 10) is in no room of storey 0"),
    ("a wall fixture without face", lambda L: _fixture(L, 0).pop("face"), "fixture sofa-wash: a wall fixture needs face"),
    ("a wall fixture with a zero face", lambda L: _fixture(L, 1).update(face=[0, 0]), "fixture bed-spot: a wall fixture needs face"),
    ("a wall fixture off the wall", lambda L: _fixture(L, 0).update(pos=[28.6, 1.9, 19.0]), "fixture sofa-wash: its back (28.600, 19.090) is"),
    ("a wall fixture facing into the wall", lambda L: _fixture(L, 1).update(face=[1, 0], pos=[36.4, 1.2, 11.7]), "fixture bed-spot: its back (36.270, 11.700) is"),
    ("a wall fixture facing its wall from inside it", lambda L: _fixture(L, 1).update(face=[1, 0], pos=[36.75, 1.2, 11.7]), "fixture bed-spot: face [1, 0] points into its wall"),
    ("a wall fixture above the ceiling", lambda L: _fixture(L, 0).update(pos=[28.6, 2.8, 21.71]), "fixture sofa-wash: pos y 2.8 is not between its storey's floor 0 and ceiling 2.7"),
    ("a wall fixture under the floor", lambda L: _fixture(L, 1).update(pos=[36.67, -0.2, 11.7], level=0), "fixture bed-spot: pos y -0.2 is not between"),
    ("a device whose fixture is a list", lambda L: _living_light(L).update(fixture=["sofa-wash"]), "device light.test_living: fixture ['sofa-wash'] is not a fixture"),
    ("a pendant on the floor", lambda L: _fixture(L, 2).update(pos=[35.4, 0.1, 13.0], level=0), "fixture bed-pendant: its shade's bottom -0.075 is not above its storey's floor 0"),
    ("a pendant with a face", lambda L: _fixture(L, 2).update(face=[0, 1]), "fixture bed-pendant: face is only for a wall fixture"),
    ("a pendant above the ceiling", lambda L: _fixture(L, 2).update(pos=[35.4, 2.6, 13.0]), "fixture bed-pendant: its shade's top 2.775 is above its storey's ceiling 2.7"),
    ("a device naming a missing fixture", lambda L: _living_light(L).update(fixture="nowhere"), "device light.test_living: fixture 'nowhere' is not a fixture"),
    ("a fixture on a sensor", lambda L: next(d for d in L["private"]["devices"] if d["entity"] == "sensor.test_living_temp").update(fixture="sofa-wash"), "device sensor.test_living_temp: fixture is only for a light, not type 'sensor'"),
]


class Fixtures(unittest.TestCase):
    def test_the_test_house_has_one_of_each_kind(self):
        L = layers()
        self.assertEqual(sorted(f["kind"] for f in _geo(L)["fixtures"]), sorted(hm.FIXTURE_KINDS))
        self.assertEqual(_living_light(L)["fixture"], "sofa-wash")

    def test_each_mutation_reports_its_problem(self):
        base = layers()
        for name, mutate, problem in FIXTURE_MUTATIONS:
            with self.subTest(name):
                L = copy.deepcopy(base)
                mutate(L)
                problems = hm.validate(L)
                self.assertTrue(any(problem in p for p in problems), f"{problem!r} not in {problems}")

    def test_fixtures_are_optional(self):
        L = layers()
        del _geo(L)["fixtures"]
        _living_light(L).pop("fixture")
        self.assertEqual(hm.validate(L), [])

    def test_a_fixtures_storey(self):
        m = {
            "levels": [0, 3],
            "ceiling": 2.6,
            "rooms": [{"id": "low", "rects": [[0, 0, 4, 4]]}, {"id": "up", "level": 1, "rects": [[0, 0, 4, 4]]}],
        }
        self.assertEqual(hm.fixture_level(m, {"pos": [1, 1.9, 1]}), (0, "low"))
        self.assertEqual(hm.fixture_level(m, {"pos": [1, 4.9, 1]}), (1, "up"))
        self.assertEqual(hm.fixture_level(m, {"pos": [1, 1.9, 1], "level": 1}), (1, "up"))
        self.assertEqual(hm.fixture_level(m, {"pos": [9, 1.9, 9]}), (0, None))

    def test_an_upper_storey_fixture_on_the_storeys_house(self):
        L = hm.read_layers(ROOT / "tests/house3d/fixture-storeys.md")
        self.assertEqual(hm.validate(L), [])
        m = {**_geo(L), "rooms": L["rooms"]["rooms"]}
        ground, _ = hm.storeys(m)
        self.assertTrue(any(hm.fixture_level(m, f)[0] > ground for f in _geo(L)["fixtures"]))

    def test_an_attic_lamp_on_a_ground_wall_rising_to_the_roof(self):
        L = hm.read_layers(ROOT / "tests/house3d/fixture-storeys.md")
        walls = _geo(L)["walls"]
        attic_west = next(w for w in walls if w.get("level") == 2 and w["a"] == [0, 8] and w["b"] == [0, 0])
        ground_west = next(w for w in walls if "level" not in w and w["a"] == [0, 8] and w["b"] == [0, 0])
        walls.remove(attic_west)
        self.assertTrue(any("from the nearest wall face" in p for p in hm.validate(L)), "no wall of its own")
        ground_west["top"] = "main"
        self.assertEqual([p for p in hm.validate(L) if "attic-spot" in p], [])


class Storeys(unittest.TestCase):
    def test_floor_and_cut_per_storey(self):
        m = {"levels": [-2.6, 0, 2.9], "ceiling": 2.6, "ceilings": [2.3, 2.6, 2.4]}
        ground, st = hm.storeys(m)
        self.assertEqual(ground, 1)
        self.assertEqual([round(s["cut"], 6) for s in st], [-0.3, 2.6, 5.3])
        self.assertEqual(hm.storeys({"ceiling": 2.7}), (0, [{"floor": 0, "cut": 2.7}]))
        # without ceilings a storey takes ceiling above its own floor
        self.assertAlmostEqual(hm.storeys({"levels": [0, 3], "ceiling": 2.6})[1][1]["cut"], 5.6)

    def test_an_items_storey(self):
        m = {
            "levels": [0, 1.4, 2.8],
            "ceiling": 2.6,
            "rooms": [
                {"id": "low", "rects": [[0, 0, 4, 4]]},
                {"id": "half", "level": 1, "rects": [[4, 0, 8, 4]]},
                {"id": "up", "level": 2, "rects": [[0, 0, 4, 4]]},
            ],
        }
        # a mirror at 1.5 over the low room stays on storey 0, not on the half level at 1.4
        self.assertEqual(hm.item_level(m, {"rect": [1, 0, 2, 0.05], "y": [1.5, 2.2]}), 0)
        self.assertEqual(hm.item_level(m, {"rect": [5, 1, 6, 2], "y": [1.4, 2]}), 1)
        self.assertEqual(hm.item_level(m, {"rect": [1, 1, 2, 2], "y": [2.8, 3.4]}), 2)
        self.assertEqual(hm.item_level(m, {"rect": [1, 1, 2, 2], "y": [0, 1], "level": 1}), 1)
        # outside every room: the highest storey whose floor is at or below y0
        self.assertEqual(hm.item_level(m, {"rect": [20, 20, 21, 21], "y": [1.5, 2]}), 1)

    def test_a_split_level_and_a_basement_mirror_are_valid(self):
        L = twostorey()
        _geo(L).update(levels=[0, 1.4, 3])
        for w in _geo(L)["walls"]:
            if w.get("level"):
                w["level"] = 2
        for c in _geo(L)["chimneys"]:
            if c.get("level"):
                c["level"] = 2
        for r in L["rooms"]["rooms"]:
            if r.get("level"):
                r["level"] = 2
        _geo(L)["furniture"].append({"kind": "mirror", "rect": [1, 0.3, 2, 0.35], "y": [1.5, 2.2]})
        self.assertEqual(hm.validate(L), [])

    def test_the_basement_and_attic_house_is_valid(self):
        L = hm.read_layers(ROOT / "tests/house3d/fixture-storeys.md")
        self.assertEqual(hm.validate(L), [])
        # its mirror at -1.2 hangs on the basement's floor, not the ground's
        mirror = next(f for f in _geo(L)["furniture"] if f["kind"] == "mirror")
        self.assertEqual(hm.item_level({**_geo(L), "rooms": L["rooms"]["rooms"]}, mirror), 0)


class Festive(unittest.TestCase):
    def test_every_key_is_optional(self):
        for key in ("icicles", "planters"):
            with self.subTest(key):
                L = layers()
                del _site(L)["festive"][key]
                self.assertEqual(hm.validate(L), [])
        L = layers()
        del _site(L)["festive"]
        self.assertEqual(hm.validate(L), [])


class FurnitureKind(unittest.TestCase):
    def test_kind_is_optional(self):
        L = layers()
        for f in L["geometry"]["furniture"]:
            f.pop("kind", None)
        self.assertEqual(hm.validate(L), [])

    def test_fronts_fill_the_run_within_a_centimetre(self):
        L = layers()
        f = _units(L)
        self.assertEqual(hm.validate(L), [])
        f["fronts"][1][1] = 0.609
        self.assertEqual(hm.validate(L), [])

    def test_a_vanity_and_a_finished_bookcase_pass(self):
        L = layers()
        _vanity(L)
        self.assertEqual(hm.validate(L), [])
        f = L["geometry"]["furniture"][0]
        for key in ("along", "fronts", "basins"):
            del f[key]
        f.update(kind="bookcase", finish="white")
        self.assertEqual(hm.validate(L), [])


class FuturePanels(unittest.TestCase):
    def test_panel_fit_takes_the_better_orientation(self):
        # landscape 4 x 3, portrait 6 x 2: 12 either way; the fixture's strip holds 20 landscape
        self.assertEqual(hm.panel_fit(7.2, 3.6), 12)
        self.assertEqual(hm.panel_fit(3.5, 11.5), 20)
        # 1.8 m deep holds one row either way: two panels landscape, three portrait
        self.assertEqual(hm.panel_fit(3.5, 1.8), 3)
        self.assertEqual(hm.panel_fit(1.0, 1.0), 0)

    def test_future_corners_turn_with_rot(self):
        it = {"pos": [10, 20], "size": [4, 2], "rot": 90}
        self.assertEqual(hm.future_corners(it), [[9, 18], [11, 18], [11, 22], [9, 22]])


def _look(**look):
    def mutate(L):
        L["geometry"]["look"] = look

    return mutate


# mutations of the fixture's look, run with MUTATIONS: (name, mutate(layers), substring of the problem)
LOOK_MUTATIONS = [
    ("not an object", lambda L: L["geometry"].update(look=[]), "look: is not a JSON object"),
    ("an unknown key", _look(colours={}), "look: unknown key 'colours'"),
    ("an unknown surface", _look(surfaces={"brick": "#aa0000"}), "look.surfaces.brick: 'brick' is not an engine surface"),
    ("a bad hex", _look(surfaces={"roof": "#abc"}), "look.surfaces.roof: color '#abc' is not #rrggbb"),
    ("a trailing newline", _look(surfaces={"roof": "#7b8083\n"}), "is not #rrggbb"),
    ("a colour name", _look(surfaces={"roof": {"color": "grey"}}), "color 'grey' is not #rrggbb"),
    ("roughness over 1", _look(surfaces={"roof": {"color": "#7b8083", "roughness": 1.5}}), "look.surfaces.roof: roughness 1.5 is not between 0 and 1"),
    ("metalness below 0", _look(surfaces={"roof": {"color": "#7b8083", "metalness": -0.1}}), "metalness -0.1 is not between 0 and 1"),
    ("an unknown surface key", _look(surfaces={"roof": {"color": "#7b8083", "sheen": 1}}), "look.surfaces.roof: unknown key 'sheen'"),
    ("an unknown pattern", _look(cladding={"pattern": "brick"}), "look.cladding: pattern 'brick' is not one of plain, boards"),
    ("boards at 30", _look(cladding={"pattern": "boards", "angle_deg": 30}), "look.cladding: angle_deg 30 is not one of 0, 45, 90"),
    ("an angle on plain", _look(cladding={"pattern": "plain", "angle_deg": 45}), "look.cladding: unknown key 'angle_deg' for plain"),
    ("boards too narrow", _look(cladding={"pattern": "boards", "board": 0.05}), "look.cladding: board 0.05 is not between 0.08 and 0.4"),
    ("a groove too wide", _look(cladding={"pattern": "boards", "groove": 0.3}), "look.cladding: groove 0.3 is not between 0.02 and 0.25"),
    ("a board width on plain", _look(cladding={"pattern": "plain", "board": 0.2}), "look.cladding: unknown key 'board' for plain"),
    ("a fascia as a string", _look(trims={"fascia": "yes"}), "look.trims.fascia: 'yes' is not true or false"),
    ("roof look not an object", _look(roof="seam"), "look.roof: is not a JSON object"),
    ("an unknown roof pattern", _look(roof={"pattern": "shingle"}), "look.roof: pattern 'shingle' is not one of plain, seam, tile"),
    ("an unknown roof key", _look(roof={"pattern": "seam", "pitch": 0.5}), "look.roof: unknown key 'pitch'"),
    ("a trim as a string", _look(trims={"openings": "yes"}), "look.trims.openings: 'yes' is not true or false"),
    ("an unknown trim", _look(trims={"gutters": True}), "look.trims: unknown key 'gutters'"),
    ("a base as a string", _look(trims={"base": "yes"}), "look.trims.base: 'yes' is not true, false or {\"height\": h}"),
    ("a base too low", _look(trims={"base": {"height": 0.04}}), "look.trims.base: {'height': 0.04} is not"),
    ("a base too high", _look(trims={"base": {"height": 1.2}}), "with 0.05 <= h <= 1.0"),
    ("a base height as a string", _look(trims={"base": {"height": "0.4"}}), "look.trims.base: {'height': '0.4'} is not"),
    ("a base with another key", _look(trims={"base": {"height": 0.4, "colour": "#000000"}}), "look.trims.base: {'height': 0.4, 'colour'"),
]


class Look(unittest.TestCase):
    def test_every_key_is_optional(self):
        for look in (
            {}, {"surfaces": {}}, {"cladding": {"pattern": "plain"}}, {"cladding": {"pattern": "boards"}},
            {"roof": {"pattern": "plain"}}, {"roof": {"pattern": "seam"}}, {"roof": {"pattern": "tile"}},
            {"trims": {"base": True}},
            {"trims": {"base": False}}, {"trims": {"base": {"height": 0.05}}}, {"trims": {"base": {"height": 1.0}}},
            {"surfaces": {"base": "#4a4c4e", "chimney": {"color": "#8a8a86", "roughness": 0.9}}},
            {"surfaces": {"trim": "#b0b2b4"}, "trims": {"fascia": True}},
            {"cladding": {"pattern": "boards", "angle_deg": 0, "board": 0.18, "groove": 0.08}},
        ):
            with self.subTest(look):
                L = layers()
                L["geometry"]["look"] = look
                self.assertEqual(hm.validate(L), [])
        L = layers()
        L["geometry"].pop("look", None)
        self.assertEqual(hm.validate(L), [])

    def test_a_full_look_passes(self):
        L = layers()
        L["geometry"]["look"] = {
            "surfaces": {"cladding": "#bebeb8", "roof": {"color": "#7b8083", "roughness": 0.7, "metalness": 0.1}},
            "cladding": {"pattern": "boards", "angle_deg": 90},
            "roof": {"pattern": "seam"},
            "trims": {"openings": True, "corners": False, "base": True},
        }
        self.assertEqual(hm.validate(L), [])


class BuildAndScan(unittest.TestCase):
    def test_build_keeps_the_bearing_and_leaves_out_georef_and_devices(self):
        with tempfile.TemporaryDirectory() as tmp:
            r = run(FIXTURE, tmp)
            self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
            model = json.loads((Path(tmp) / "model.json").read_text(encoding="utf-8"))
            self.assertNotIn("georef", model)
            self.assertEqual(model["orientation"], {"x_axis_bearing_deg": 354})
            self.assertNotIn("devices", model)
            self.assertNotIn("car", model)
            self.assertNotIn("surroundings", model)
            sources = json.loads((ENGINE / "assets" / "sources.json").read_text(encoding="utf-8"))
            for name in sources["files"]:
                self.assertTrue((Path(tmp) / "assets" / name).is_file(), name)

    def test_build_copies_a_bake_and_scans_its_json(self):
        with tempfile.TemporaryDirectory() as tmp:
            bake, out = Path(tmp) / "bake", Path(tmp) / "out"
            bake.mkdir()
            (bake / "bake.json").write_text('{"format":1,"meshes":{}}', encoding="utf-8")
            (bake / "bake-ao.png").write_bytes(b"\x89PNG\r\n\x1a\n")
            r = run(FIXTURE, out, "--bake", bake)
            self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
            self.assertEqual((out / "bake-ao.png").read_bytes(), b"\x89PNG\r\n\x1a\n")
            page = (out / "index.html").read_text(encoding="utf-8")
            self.assertIn('<meta name="house3d-bake" content="./bake.json">', page)
            entity = layers()["private"]["devices"][0]["entity"]
            (bake / "bake.json").write_text(f'{{"note":"{entity}"}}', encoding="utf-8")
            r = run(FIXTURE, out, "--bake", bake)
            self.assertEqual(r.returncode, 1, "the scan reads bake.json")
            r = run(FIXTURE, out)
            self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
            self.assertFalse((out / "bake.json").exists(), "a build without a bake drops the old one")
            (bake / "bake-ao.png").unlink()
            r = run(FIXTURE, Path(tmp) / "half", "--bake", bake)
            self.assertNotEqual(r.returncode, 0, "a bake without its atlas")
            self.assertFalse((Path(tmp) / "half").exists(), "nothing is written before the check")

    def test_scan_of_the_engine_is_clean(self):
        r = run("--scan", FIXTURE, ENGINE)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)

    def test_scan_finds_an_entity_id(self):
        entity = layers()["private"]["devices"][0]["entity"]
        with tempfile.TemporaryDirectory() as tmp:
            f = Path(tmp) / "house3d.js"
            shutil.copyfile(ENGINE / "house3d.js", f)
            with f.open("a", encoding="utf-8") as out:
                out.write(f"\n// {entity}\n")
            r = run("--scan", FIXTURE, f)
            self.assertEqual(r.returncode, 1, r.stdout + r.stderr)
            self.assertIn(f"private string {entity!r}", r.stdout)

    def test_scan_reads_a_binary_gltfs_names(self):
        entity = layers()["private"]["devices"][0]["entity"]
        with tempfile.TemporaryDirectory() as tmp:
            body = json.dumps({"asset": {"version": "2.0"}, "nodes": [{"name": entity}]}).encode()
            body += b" " * (-len(body) % 4)
            f = Path(tmp) / "x.glb"
            f.write_bytes(b"glTF" + (2).to_bytes(4, "little") + (20 + len(body)).to_bytes(4, "little") + len(body).to_bytes(4, "little") + b"JSON" + body)
            r = run("--scan", FIXTURE, f)
            self.assertEqual(r.returncode, 1, r.stdout + r.stderr)
            self.assertIn(f"private string {entity!r}", r.stdout)

    def test_scan_finds_a_future_item_position(self):
        x, z = next(it for it in layers()["private"]["future"]["items"] if it["id"] == "tub")["pos"]
        with tempfile.TemporaryDirectory() as tmp:
            f = Path(tmp) / "model.json"
            f.write_text(f'{{"pos":[{x},{z}]}}', encoding="utf-8")
            r = run("--scan", FIXTURE, f)
            self.assertEqual(r.returncode, 1, r.stdout + r.stderr)
            self.assertIn(f"{f}:1: future item 4 position", r.stdout)
            self.assertNotIn(str(x), r.stdout)

    def test_scan_skips_whole_metre_future_positions(self):
        model = hm.merge(layers(), hm.LAYERS)
        model["future"]["items"][4]["pos"] = [9, 12]
        labels = [label for label, _ in hb.patterns(model)]
        self.assertNotIn("future item 4 position", labels)
        self.assertIn("future item 0 position", labels)

    def test_scan_allows_a_devices_key_only_in_the_named_file(self):
        with tempfile.TemporaryDirectory() as tmp:
            allowed, other = Path(tmp) / "model.json", Path(tmp) / "other.json"
            entity = layers()["private"]["devices"][0]["entity"]
            allowed.write_text(f'{{"devices": ["{entity}"]}}', encoding="utf-8")
            other.write_text('{"devices": []}', encoding="utf-8")
            r = run("--scan", "--allow-devices-key", allowed, FIXTURE, tmp)
            self.assertEqual(r.returncode, 1, r.stdout + r.stderr)
            self.assertIn(f"{other}:1: a devices key", r.stdout)
            self.assertNotIn(f"{allowed}:1: a devices key", r.stdout)
            self.assertIn(f"{allowed}:1: private string {entity!r}", r.stdout)

    def test_scan_allows_a_test_house_device_name_only_in_the_named_file(self):
        device = layers()["private"]["devices"][0]
        with tempfile.TemporaryDirectory() as tmp:
            allowed, other = Path(tmp) / "model.json", Path(tmp) / "other.json"
            for f in (allowed, other):
                f.write_text(f'"{device["name"]}"', encoding="utf-8")
            r = run("--scan", "--allow-device-name", device["entity"], allowed, FIXTURE, tmp)
            self.assertEqual(r.returncode, 1, r.stdout + r.stderr)
            self.assertIn(f"{other}:1: private string {device['name']!r}", r.stdout)
            self.assertNotIn(str(allowed), r.stdout)
            r = run("--scan", "--allow-device-name", "light.nowhere", allowed, FIXTURE, tmp)
            self.assertIn("no device light.nowhere", r.stderr)


class SnowGuards(unittest.TestCase):
    def test_valid_snow_guards_on_shed_and_wing_roofs(self):
        L = layers()
        r = next(iter(_geo(L)["roofs"].values()))
        xs = [p[0] for p in r["outline"]]
        zs = [p[1] for p in r["outline"]]
        r["snow_guards"] = [{"a": [max(xs) - 0.25, min(zs) + 0.1], "b": [max(xs) - 0.25, max(zs) - 0.1]}]
        self.assertEqual(hm.validate(L), [])

        T = twostorey()
        main = _geo(T)["roofs"]["main"]
        q = main["rects"][0]
        main["snow_guards"] = [{"a": [q[0] + 0.5, q[1] + 0.2], "b": [q[2] - 0.5, q[1] + 0.2]}]
        self.assertEqual(hm.validate(T), [])

    def test_invalid_snow_guards_are_refused(self):
        for bad_val, msg in [
            ("nope", "must be a list"),
            ([{"a": [1, 1]}], "needs a and b"),
            ([{"a": [1, 1], "b": [2, 1], "extra": 1}], "unknown keys"),
            ([{"a": [1, 1], "b": [1.02, 1]}], "too short"),
            ([{"a": [999, 999], "b": [999, 1005]}], "segment must lie on roof"),
        ]:
            with self.subTest(msg):
                L = layers()
                r = next(iter(_geo(L)["roofs"].values()))
                r["snow_guards"] = bad_val
                probs = hm.validate(L)
                self.assertTrue(any(msg in p for p in probs), probs)

        # flat roofs and ridge-crossing segments on a wing roof are refused
        T = twostorey()
        _geo(T)["roofs"]["porch"]["snow_guards"] = [{"a": [13.2, 1.5], "b": [13.2, 4.0]}]
        self.assertTrue(any("flat roof takes no snow_guards" in p for p in hm.validate(T)))

        T2 = twostorey()
        g = _geo(T2)["roofs"]["garage"]
        q = g["rects"][0]
        g["snow_guards"] = [{"a": [q[0] + 0.3, q[1] + 0.5], "b": [q[2] - 0.3, q[1] + 0.5]}]
        self.assertTrue(any("one slope face" in p for p in hm.validate(T2)))
