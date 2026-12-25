"""Tests for scripts/house3d-place.py's apply, on a temporary copy of a made-up house. They read and
validate it through the built command line (`npm run build`), as the tool does.

Run from the repo root: python3 -I -m unittest discover -s tests/house3d -v
"""

import contextlib
import importlib.util
import io
import json
import shutil
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
FIXTURE = ROOT / "tests/house3d/fixture-model.md"

_spec = importlib.util.spec_from_file_location("house3d_place", ROOT / "scripts/house3d-place.py")
hp = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(hp)


class ApplyCase(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.model = Path(self.tmp.name) / "model.md"
        shutil.copyfile(FIXTURE, self.model)

    def tearDown(self):
        self.tmp.cleanup()

    def apply(self, changes):
        f = Path(self.tmp.name) / "changes.json"
        f.write_text(json.dumps(changes), encoding="utf-8")
        with contextlib.redirect_stdout(io.StringIO()) as out:
            hp.apply(str(self.model), str(f))
        return out.getvalue()

    def changed_lines(self):
        old = FIXTURE.read_text(encoding="utf-8").split("\n")
        new = self.model.read_text(encoding="utf-8").split("\n")
        self.assertEqual(len(old), len(new))
        return [(a, b) for a, b in zip(old, new, strict=True) if a != b]

    def layer(self, name):
        return hp.house3d_cli.model(self.model, name)

    def refused(self, changes, problem):
        """Apply stops with `problem` and leaves the model as it was."""
        before = self.model.read_text(encoding="utf-8")
        with self.subTest(problem), self.assertRaises(SystemExit) as e:
            self.apply(changes)
        self.assertIn(problem, str(e.exception))
        self.assertEqual(self.model.read_text(encoding="utf-8"), before)


class ApplyDevicesAndTrees(ApplyCase):
    def test_a_moved_device_and_tree_rewrite_their_lines_only(self):
        device = self.layer("geometry,private")["devices"][0]
        tree = self.layer("geometry")["site"]["trees"][0]
        entity, (x, y, z) = device["entity"], device["pos"]
        out = self.apply(
            {
                "devices": {entity: {"pos": [x + 0.1, y, z]}},
                "trees": {tree["id"]: {"pos": tree["pos"], "height": 4.5, "crown": tree["crown"]}},
            }
        )
        self.assertIn(f"{entity}: moved 0.10 m", out)
        self.assertIn(f"height {tree['height']} -> 4.5", out)
        self.assertEqual(len(self.changed_lines()), 2)
        self.assertEqual(self.layer("geometry")["site"]["trees"][0]["height"], 4.5)

    def test_a_changed_height_and_unknown_ones_are_refused(self):
        device = self.layer("geometry,private")["devices"][0]
        entity, (x, y, z) = device["entity"], device["pos"]
        self.refused({"devices": {entity: {"pos": [x, y + 1, z]}}}, "the page keeps heights")
        self.refused({"devices": {"light.none": {"pos": [1, 1, 1]}}}, "light.none")
        self.refused(
            {"trees": {"none": {"pos": [1, 1], "height": 2, "crown": 1}}}, "trees list: none"
        )


class ApplyFuture(ApplyCase):
    def test_a_moved_item_rewrites_its_line_only_and_stays_valid(self):
        out = self.apply(
            {
                "future": {
                    "tub": {"pos": [22.913, 12.317]},
                    "greenhouse": {"pos": [20.013, 24.513], "rot": 90},
                }
            }
        )
        self.assertIn("future item tub: moved", out)
        self.assertIn("rot 0 -> 90", out)
        lines = self.changed_lines()
        self.assertEqual(len(lines), 2)
        items = [json.loads(b.strip().rstrip(",")) for _, b in lines]
        tub = next(it for it in items if it["id"] == "tub")
        self.assertEqual(tub["pos"], [22.913, 12.317])
        self.assertEqual(tub["facts"], [])
        self.assertTrue(
            lines[-1][1].rstrip().endswith("}"), "the last item keeps no trailing comma"
        )
        self.assertEqual(hp.house3d_cli.problems(self.model), [])

    def test_moving_a_tub_with_a_deck_and_a_festoon_keeps_their_fields(self):
        text = self.model.read_text(encoding="utf-8")
        tub = next(line for line in text.split("\n") if '"id": "tub"' in line)
        fields = {
            "shape": "octagon",
            "deck": {"size": [3.6, 3.2], "offset": [-0.4, 0]},
            "screens": ["n"],
            "stove": "n",
            "walks": [[-6, 0, -2, 1]],
            "walk_leds": [0],
            "as_of": "2026-01-01",
        }
        festoon = {
            "id": "festoon",
            "kind": "festoon",
            "name": "G",
            "pos": [20, 14],
            "rot": 0,
            "path": [[0, 2.7, 0], [3, 2.7, 1]],
            "posts": [[0, 0, 2.8]],
            "facts": [],
        }
        rich = {**json.loads(tub.strip().rstrip(",")), **fields}
        padded = tub[: len(tub) - len(tub.lstrip())]
        self.model.write_text(
            text.replace(tub, padded + json.dumps(festoon) + ",\n" + padded + json.dumps(rich)),
            encoding="utf-8",
        )
        self.apply(
            {"future": {"tub": {"pos": [22.913, 12.317], "rot": 0}, "festoon": {"pos": [21, 14]}}}
        )
        items = {i["id"]: i for i in self.layer("geometry,private")["future"]["items"]}
        self.assertEqual({k: items["tub"][k] for k in fields}, fields)
        self.assertEqual(items["tub"]["pos"], [22.913, 12.317])
        self.assertEqual(
            (items["festoon"]["path"], items["festoon"]["posts"], items["festoon"]["pos"]),
            (festoon["path"], festoon["posts"], [21, 14]),
        )

    def test_a_moved_pv_item_is_to_be_checked_by_eye(self):
        pv = next(i for i in self.layer("geometry,private")["future"]["items"] if i["id"] == "pv")
        out = self.apply({"future": {"pv": {"pos": [pv["pos"][0] + 0.1, pv["pos"][1]]}}})
        self.assertIn("future item pv: check by eye that it still lies on its roof", out)

    def test_unknown_item_and_bad_rot_are_refused(self):
        self.refused({"future": {"sauna": {"pos": [1.5, 2.5]}}}, "sauna")
        self.refused({"future": {"tub": {"pos": [1.5, 2.5], "rot": 45}}}, "rot 45")


class ApplyProps(ApplyCase):
    def props(self):
        site = self.layer("geometry")["site"]
        return {p["id"]: p for p in site.get("props", [])}

    def test_yard_things_are_added_moved_turned_and_removed_by_id(self):
        out = self.apply(
            {
                "props": {
                    "bin_mixed": {"kind": "bin", "at": [31.5, -5.0], "rot": 90},
                    "pot_1": None,
                    "bin_2": {"kind": "bin", "at": [33.4, -5.4]},
                }
            }
        )
        self.assertIn("yard thing bin_mixed: moved", out)
        self.assertIn("rot 180 -> 90", out)
        self.assertIn("yard thing pot_1: removed", out)
        self.assertIn("yard thing bin_2: added", out)
        props = self.props()
        self.assertEqual(props["bin_mixed"]["at"], [31.5, -5.0])
        self.assertEqual(props["bin_mixed"]["rot"], 90)
        self.assertNotIn("pot_1", props)
        self.assertEqual(props["bin_2"], {"id": "bin_2", "kind": "bin", "at": [33.4, -5.4]})
        self.assertEqual(props["lamp_drive"]["rot"], 90, "the others as they were")
        self.assertEqual(hp.house3d_cli.problems(self.model), [])

    def test_a_model_without_props_gets_its_list(self):
        text = self.model.read_text(encoding="utf-8")
        start = text.index('  "props": [')
        end = text.index("  ],\n", start) + len("  ],\n")
        self.model.write_text(text[:start] + text[end:], encoding="utf-8")
        self.assertEqual(self.props(), {})
        self.apply({"props": {"lamp_1": {"kind": "lamp_post", "at": [20, 20]}}})
        self.assertEqual(list(self.props()), ["lamp_1"])
        self.assertEqual(hp.house3d_cli.problems(self.model), [])

    def test_unknown_yard_things_and_bad_ones_are_refused_before_writing(self):
        for changes, problem in [
            ({"gnome": None}, "yard thing gnome: not in the geometry block's props list"),
            ({"x": {"kind": "gnome", "at": [1, 1]}}, "kind 'gnome' is not one of"),
            ({"x": {"kind": "bin", "at": [1]}}, "at is not two numbers"),
            ({"x": {"kind": "bin", "at": [1, 1], "rot": 45}}, "rot 45"),
            ({"x": {"kind": "bin", "at": [1, -40]}}, "at is outside the lot"),
        ]:
            self.refused({"props": changes}, problem)

    def test_a_props_key_not_one_per_line_is_refused(self):
        text = self.model.read_text(encoding="utf-8")
        start = text.index('  "props": [')
        end = text.index("  ],\n", start) + len("  ],\n")
        self.model.write_text(text[:start] + '  "props": [],\n' + text[end:], encoding="utf-8")
        self.refused(
            {"props": {"lamp_1": {"kind": "lamp_post", "at": [20, 20]}}},
            "the props list must open with a line",
        )


if __name__ == "__main__":
    unittest.main()
