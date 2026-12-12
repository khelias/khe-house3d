"""The engine's own command line (`dist/cli.js`, built by `npm run build`), which the Python tools
here call for everything about the model format: read and merge its layers, validate it.

It needs Node 26 or later: HOUSE3D_NODE, else the `node` on PATH (the desktop app's PATH has an
old one).
"""

import functools
import json
import os
import re
import shutil
import subprocess
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CLI = ROOT / "dist" / "cli.js"
NODE_MAJOR = 26


@functools.cache
def node():
    """A Node new enough for the engine, or exit saying what to do."""
    exe = os.environ.get("HOUSE3D_NODE") or shutil.which("node")
    if not exe:
        raise SystemExit(f"house3d: no node on PATH; install Node {NODE_MAJOR} or set HOUSE3D_NODE")
    try:
        r = subprocess.run([exe, "--version"], check=False, capture_output=True, text=True)
        version = r.stdout.strip()
    except OSError as e:
        raise SystemExit(f"house3d: {exe} does not run ({e}); set HOUSE3D_NODE") from e
    major = re.match(r"v(\d+)\.", version)
    if not major or int(major.group(1)) < NODE_MAJOR:
        raise SystemExit(
            f"house3d: {exe} is Node {version or 'unknown'}, the engine needs {NODE_MAJOR} or "
            "later; set HOUSE3D_NODE"
        )
    return exe


def run(*args, **kwargs):
    """`house3d <args>`, as subprocess.run gives it."""
    exe = node()
    if not CLI.is_file():
        raise SystemExit("house3d: dist/cli.js is not built: run `npm ci && npm run build`")
    kwargs.setdefault("check", False)
    return subprocess.run([exe, str(CLI), *map(str, args)], encoding="utf-8", **kwargs)  # noqa: PLW1510


def output(*args):
    """What `house3d <args>` prints; exit with its message when it fails."""
    r = run(*args, capture_output=True)
    if r.returncode:
        raise SystemExit((r.stderr or r.stdout).strip() or f"house3d {args[0]} failed")
    return r.stdout


def problems(path):
    """The model file's problems as lines, [] for none."""
    r = run("validate", path, capture_output=True)
    if r.returncode not in (0, 1) or not r.stdout.strip():
        raise SystemExit((r.stderr or "house3d validate failed").strip())
    return [
        f"{p['path']}: {p['message']}" if p.get("path") else p["message"]
        for p in json.loads(r.stdout)
    ]


def text_problems(text):
    """problems() of a model's text that is in no file yet."""
    with tempfile.TemporaryDirectory() as d:
        path = Path(d) / "model.md"
        path.write_text(text, encoding="utf-8")
        return problems(path)


def model(path, layers, room_names=False):
    """The merged model of a comma list of layers (or all, card, ha, public), validated first, with the
    family's room names in when room_names."""
    return json.loads(
        output(
            "model",
            "--layers",
            layers,
            "--validate",
            *(["--room-names"] if room_names else []),
            path,
        )
    )
