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
bash scripts/house3d-test.sh || fail "house3d tests"

# The v2 TypeScript core (src/, schema/): typecheck, lint, the parity suite against v1 and the
# Python scripts, and the library build. It needs `npm ci`, so it runs when node_modules/ exists or
# V2_CHECK=1 asks for it (CI, once its workflow installs the packages), and says so when it does not.
if [ "${V2_CHECK:-0}" = 1 ] || [ -d node_modules ]; then
  if npm run check; then
    # the stills scripts read the sun from dist/, so only after a build that passed
    node --test tests/stills/*.test.mjs || fail "stills tests"
  else
    fail "npm run check"
  fi
else
  echo "check: v2 (npm run check) skipped, no node_modules (npm ci, or V2_CHECK=1)"
fi

# The engine, the made-up test houses and the baselines are scanned with a real model when one
# is at hand (khe-meta beside the main checkout, also from a worktree, or HOUSE3D_MODEL), so the
# commit gate keeps a real house out of this public repo; CI has none and skips. The test houses
# carry a devices layer under a `devices` key by design (the HA card reads it), so that key is
# allowed in them only, and the schema, which names the key as a property, with the validator
# compiled from it.
common=$(git rev-parse --path-format=absolute --git-common-dir 2>/dev/null)
model=${HOUSE3D_MODEL:-${common:+$(dirname "$common")/../khe-meta/house/house-model.md}}
if [ -n "$model" ] && [ -f "$model" ]; then
  allow=()
  for f in tests/house3d/fixture-*.md; do
    allow+=(--allow-devices-key "$f")
  done
  allow+=(--allow-devices-key schema/house3d.schema.json --allow-devices-key src/core/generated/schema-validator.js)
  python3 -I scripts/house3d_viewer.py --scan --count "${allow[@]}" \
    "$model" house3d tests/house3d/*.md tests/house3d/*.json src schema || fail "privacy scan"
else
  echo "check: privacy scan skipped, no real model (CI)"
fi

v=.venv/Scripts; [ -d $v ] || v=.venv/bin
RUFF=${RUFF:-$v/ruff}
$RUFF check scripts || fail "ruff check"
$RUFF format --check scripts || fail "ruff format"

[ "$rc" -eq 0 ] && echo "check: all passed"
exit "$rc"
