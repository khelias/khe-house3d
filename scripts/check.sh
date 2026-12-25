#!/usr/bin/env bash
# The repo's whole check: what the commit gate and CI run. Runs everything,
# then exits 1 if anything failed.
set -u
cd "$(dirname "$0")/.." || exit 1

rc=0
fail() { echo "check: FAILED: $1" >&2; rc=1; }

for f in scripts/*.sh; do
  bash -n "$f" || fail "bash -n $f"
done

# typecheck, lint, the tests (the parity suite reads v1's and the Python scripts' frozen answers) and the
# package build, which the stills tests and the privacy scan below run from. It needs `npm ci`.
if [ -d node_modules ]; then
  if npm run check; then
    node --test tests/stills/*.test.mjs || fail "stills tests"
    # unittest reports on stderr: shown only when it fails
    out=$(python3 -I -m unittest discover -s tests/house3d 2>&1) || { echo "$out" >&2; fail "placement tool tests"; }
    built=1
  else
    fail "npm run check"
  fi
else
  fail "no node_modules: run npm ci"
fi

# The engine, its assets, the made-up test houses, the scripts and the docs are scanned with a real model when one
# is at hand (khe-meta beside the main checkout, also from a worktree, or HOUSE3D_MODEL), so the
# commit gate keeps a real house out of this public repo; CI has none and skips. The test houses
# carry a devices layer under a `devices` key by design (the HA card reads it), so that key is
# allowed in them only, and the schema, which names the key as a property, with the validator
# compiled from it.
common=$(git rev-parse --path-format=absolute --git-common-dir 2>/dev/null)
model=${HOUSE3D_MODEL:-${common:+$(dirname "$common")/../khe-meta/house/house-model.md}}
if [ -n "$model" ] && [ -f "$model" ]; then
  if [ "${built:-0}" = 1 ]; then
    allow=()
    for f in tests/house3d/*.md; do
      allow+=(--allow-devices-key "$f")
    done
    allow+=(--allow-devices-key schema/house3d.schema.json --allow-devices-key src/core/generated/schema-validator.js)
    # the placement tool's own code and its test name the devices layer it edits; caches git ignores are left out
    allow+=(--allow-devices-key scripts/house3d-place.py --allow-devices-key tests/house3d/test_house3d_place.py)
    scripts=()
    while IFS= read -r f; do [ -f "$f" ] && scripts+=("$f"); done < <(git ls-files -co --exclude-standard scripts)
    [ ${#scripts[@]} -gt 0 ] || { fail "privacy scan: git listed no scripts"; scripts=(scripts); }
    node dist/cli.js scan --count "${allow[@]}" "$model" assets tests src schema "${scripts[@]}" dev docs README.md AGENTS.md package.json || fail "privacy scan"
  else
    echo "check: privacy scan skipped, the build failed above"
  fi
else
  echo "check: privacy scan skipped, no real model (CI)"
fi

v=.venv/Scripts; [ -d $v ] || v=.venv/bin
RUFF=${RUFF:-$v/ruff}
$RUFF check scripts tests || fail "ruff check"
$RUFF format --check scripts tests || fail "ruff format"

[ "$rc" -eq 0 ] && echo "check: all passed"
exit "$rc"
