# khe-house3d

Workspace-wide rules (push, review, docs, estate ADRs) are in [khe-workspace
`AGENTS.md`](https://github.com/khelias/khe-workspace/blob/main/AGENTS.md).

The 3D house engine: a three.js scene drawn from a parametric house model, the
model format and its validator, the `house3d` command line (validate, scan, model,
roofs, assets, viewer) and the standalone viewer build with its privacy scan, the device and tree placement page, three made-up test houses and the
made-up house the khe.ee/ha demo shows. Why the engine is its own and how it
is built: [ADR-001](docs/decisions/001-own-3d-engine.md).
Why it has a repo of its own and why its consumers, khe-home-assistant and
khe-makett, move from a pinned copy to the `@khelias/house3d` npm package:
[estate ADR-053](https://github.com/khelias/khe-architecture/blob/main/decisions/053-the-3d-house-engine-is-published-as-an-npm-package.md).
The v2 rebuild in TypeScript beside v1, whose rules below hold until the
consumers move: [ADR-002](docs/decisions/002-v2-compiled-typescript-webgpu-architecture.md).

## Commands

- Setup once after cloning: `python3 -m venv .venv && .venv/bin/pip install
  ruff==0.17.0` (the version `ci.yml` pins; `.venv/Scripts` on Windows).
- `bash scripts/check.sh` is the whole check: `bash -n` on every
  `scripts/*.sh`, `scripts/house3d-test.sh` (the model, build, scan,
  placement and copy tests, the engine tests in Node, a syntax check of every
  module and script module), the privacy scan when a real model is at hand (skipped in CI) and
  ruff lint and format over `scripts/`. CI runs it with `RUFF=ruff`, the workspace
  commit gate before each commit.
- v2 (TypeScript, Node 26): `npm ci` once, then `npm run check` (typecheck, ESLint,
  the Vitest parity suite, the library build), or each of `typecheck`, `lint`,
  `test` and `build` alone. `npm run gen:validator` rewrites the precompiled
  schema validator in `src/core/generated/` from `schema/house3d.schema.json`
  (`-- --check` compares instead; a test does too); `npm run gen:types` writes
  its `schema-types.ts` the same way. `check.sh` runs `npm run
  check`, then the stills tests over its build, when `node_modules/` exists or
  `V2_CHECK=1`, else notes that it skipped.
- `node scripts/house3d-v1-stats.mjs [--json]` counts what v1 draws per fixture,
  style and layer through the engine tests' harness (triangles, world area,
  bounding box, objects, materials, parts v2 defers left out) and, in a
  `foliage` block per fixture and tier, what v1's Foto draws as leaf, hedge and
  twig cards and bare-crown branches (`foliage.test.ts` reads it);
  `src/compiler/__tests__/v1-stats.json` is its `--json` output, which the
  compiler's parity tests read: regenerate it when v1's geometry or the
  deferred lists change. It counts the interior's section caps, the winter layer (snow, wash, the tree, per part), the car after
  `setCar('parked')`, the drive gate open, the fans, and the Points (LEDs and halos) per tag; `flakes`, `halo`, the door glow and
  the glows' sprites stay deferred (v2 draws the door's outline and halo at runtime, `src/runtime/doors.ts`, and a light string's bulb halos as `bulbHalo` quads; neither is counted against v1) (the cable and the fan outline are ribbons in v2, lines in v1: the suites list them).
- `npm run dev:build -- --outDir DIR --emptyOutDir` bundles `dev/compiled.html`,
  a laptop-only page that compiles a fixture and shows it in Simple, Päris or
  Foto, day or dusk (orbit, fade each band, switch groups, read the counts);
  copy Foto's assets in with `node scripts/pictures-assets.mjs DIR`, then serve
  DIR with `python3 -m http.server`. It is not part of the library or CI. The same
  bundle holds `dev/pictures.html` (the picture tests' page), `dev/flip.html`
  (frame times around a band's opaque-to-fading flip on a real GPU) and
  `dev/runtime.html`, the runtime viewer (theme, storey, sun and night, the
  layers with Tulevik, markers, the governor's level and frame time; query
  `?theme=real&fixture=fixture-demo&sun=-8&level=0`, and `&season=summer|winter`
  for Foto's foliage and sky, by the date when unset, `&weather=clear|overcast` for Foto's sky (the
  season's when unset: overcast in winter); the picture page takes `&season=` and `&weather=`
  too, summer by default, `&view=edge` for a close look at a deck's edge, `&view=gable|eave|tub` for
  fixture-demo's gable wall and eave from below and the hot tub at v1's field of view, and `&tub=octagon`
  for the tub as an octagon on a deck; the runtime page takes `&quality=low`, the HA card's phone and
  tablet tier, and `&model=<url>` for a model served beside it, a real house only on the laptop).
- `npm run build` is the package build: the library (`dist/`, the core, the compiler,
  the themes, the runtime and `cli.js`), the `.d.ts` from `tsconfig.build.json`, the
  standalone viewer (`vite.viewer.config.ts`: `dist/viewer/viewer.js` with three.js
  inside, its `index.html` and `viewer.css`) and `scripts/pack-assets.mjs`, which puts
  Foto's assets with the Basis transcoder (`dist/assets/`) and the four made-up houses
  (`dist/fixtures/`) beside them. `npm pack` runs it through `prepack`.
- `house3d` (`node dist/cli.js` from a checkout) is the command line the Python scripts'
  consumers use: `validate FILE`, `scan [--count] [--allow-devices-key FILE]
  [--allow-device-name ENTITY FILE] MODEL PATH...`, `model --layers SET FILE` (and the
  card model and its hash), `roofs FILE` and `roofs height FILE` (points on stdin),
  `assets DIR` and `viewer MODEL DIR` (the public layers only, `georef` cut to its
  bearing, scanned, exit 1 on a hit). Python stays the reference and the parity tests
  run both until khe-makett and khe-home-assistant have moved.
- `npm run test:pictures` builds the dev bundle and runs the Playwright picture
  tests: Simple, Päris and Foto on the made-up houses through WebGL2 on
  SwiftShader, one baseline set in `tests/pictures/__snapshots__` for laptop and
  CI, a tile per patterned class checked against its pattern-off mean, and the
  theme budgets re-asserted in the browser. `npm run pictures:build &&
  npx playwright test --update-snapshots` rewrites the baselines (fixtures only, never a real
  house). It is not in `check.sh`; CI runs it as the `pictures` job (25 minutes,
  uploads `test-results/` when it fails).
- `npm run pictures:build && MEASURE_OUT=DIR/measure.json npx playwright test
  -c tests/measure/playwright.measure.config.ts` runs the laptop-only headed
  real-GPU measurement suite (`tests/measure/`, not in CI or `check.sh`): 8 real
  lights default vs `ClusteredLighting` on WebGPU/WebGL2, Tulevik warm-up first
  frame, the governor under 4x/6x CPU throttling, Foto's foliage (GPU time
  with the cards shown and hidden and with their shadows on and off, both seasons)
  and (g) Tulevik switched on in the light tier under throttling (`MEASURE_MODEL`
  adds a real house copied into `.pictures-build/` for the run, never committed).
- `node scripts/house3d-v1-uvs.mjs --json > src/compiler/__tests__/v1-uvs.json`
  rewrites the UV densities per patterned role that the compiler's UV test reads.
- `node scripts/house3d-haze.mjs SCRATCH` (laptop, network) downloads Foto's
  three skies' sources into a fresh SCRATCH and writes the baked horizon haze,
  `src/materials/photo/generated/haze.ts`.
- `python3 -I scripts/house3d_model.py --check FILE` validates a model.
- `python3 -I scripts/house3d_viewer.py MODEL OUTDIR [--bake DIR]` builds the
  standalone viewer from a model's shareable layers, with DIR's baked contact
  shadows beside it, and scans the result;
  `--scan [--count] MODEL PATH...` scans files for a model's private data.
- `scripts/house3d-place.py serve MODEL` serves `house3d/place.html` for
  moving devices, trees and future items and adding, moving and removing
  yard things, and writes the changes back;
  `scripts/house3d-surroundings.py` writes a surroundings layer from ETAK;
  `scripts/house3d-vendor.sh <version>` vendors a three.js release with the
  addons its `ADDONS` lists (GLTFLoader among them).
- `house3d/assets/` holds Foto's textures, encoded from the sources in its
  `sources.json` with `basisu` (Homebrew `basis_universal`): colour maps and
  the leaf and twig cards ETC1S (the bare twig card is drawn for the repo, CC0, and so is
  `tuft.ktx2`, the grass tuft card, by the seeded `scripts/house3d-tuft.mjs`, which writes the
  same bytes twice), normal maps UASTC with `-linear -normal_map` (the lawn's, road's, paving's
  and the house's at 512 px; `src/materials/__tests__/assets.test.ts` holds that, every file's
  `sources.json` bytes and the card layers' one size), all
  with `-mipmap`, the skies `-hdr -y_flip -ktx2_no_zstandard`: a device with HDR ASTC
  reads them on the main thread, where a zstd file needs zstddec's wasm from a `data:`
  URL that khe.ee's `connect-src` refuses. A new sky's `sunU` and horizon
  colour in `scene/photo.js` are measured from its `.hdr` before encoding, and
  its `clean` edge, where the panorama's smeared fill ends, read off in the viewer;
  a detail photograph's mean linear colour likewise from its source, its size
  in metres from ambientCG's dimensions.
- `bash scripts/house3d-models.sh SCRATCH` rebuilds Foto's models into
  `house3d/assets/` ([ADR-001](docs/decisions/001-own-3d-engine.md) point 3):
  it downloads the Poly Haven sources into a fresh SCRATCH, runs
  `house3d_models.py` (the downloads reduced) and `house3d_make_models.py`
  (the ones built to a product's measurements) in Blender over
  `house3d_model_kit.py`, and encodes their maps as above; two runs give the
  same bytes. A laptop step like the bake. Each model's `<item>.json` in
  SCRATCH holds the mean colour `scene/photo.js` takes for a tinted map;
  `engine-models.test.mjs` holds the budget.
- `bash scripts/house3d-bake.sh MODEL_JSON OUTDIR [SIZE]` bakes a house's
  contact shadows from a viewer build's `model.json` into `bake.json` and
  `bake-ao.png` ([ADR-001](docs/decisions/001-own-3d-engine.md) point 7). A
  laptop step: Blender (`$BLENDER`, else the macOS app) is not in CI, and
  Cycles reaches the GPU only outside the Bash sandbox, so run it with the
  sandbox off. `node scripts/house3d-bake-export.mjs --check MODEL_JSON
  BAKE_JSON` exits 1 when a bake no longer fits the model or the engine (a
  consumer's check runs it).
- `bash scripts/house3d-stills.sh MODEL OUTDIR --size WxH --place LAT,LON
  [--samples N] [--frames N] [--only clear|overcast]` renders a house's
  winter stills for the HA card's tablet hero into OUTDIR's
  `<car>-<sky>-<az>-<alt>.jpg` and `index.json`
  ([ADR-001](docs/decisions/001-own-3d-engine.md) point 7), from v2 (Node 26,
  `npm ci` done; the script runs `npm run build` itself): the card's model
  (`house3d model --card`, its `--hash` as the index's `model`), Foto's assets
  and `house3d-stills-page.js` bundled with the runtime
  (`house3d-stills.vite.mjs`), mounted in headless Chrome (`$CHROME`, else the
  macOS app) with the card hero's options at the hero's size and exported per
  car state (`house3d-stills-export.mjs`); the winter sun's frames from
  `house3d-stills-frames.mjs`, each rendered in Blender Cycles
  (`house3d_stills.py`). The page describes each node material from its
  batch's class and vertex roles, so a new class, pattern or photograph in
  `src/materials/` needs its line there; the detail photographs are not
  carried over. A laptop step like the bake, outside the Bash sandbox
  (Chrome's and Cycles' GPU); a whole set takes hours, and a run started again
  renders only what the index lacks.
  `STILLS_INDEX=OUTDIR/index.json node --test tests/stills/frames.test.mjs`
  (after `npm run build`) checks a set against its frame list.
- `bash scripts/house3d-copy.sh <commit>`, run from a consumer's root, writes
  that consumer's pinned copy; `--check` checks it. The script travels in the
  copy.
- `UPDATE_SNAPSHOT=1` (engine-core) and `UPDATE_BASELINE=1` (engine-geometry,
  engine-look) rewrite the simple-style snapshot and the geometry and look
  baselines instead of comparing.

## Layout

```
house3d/           the engine: core house3d.js, scene/ (kit, sun, the marker
                   overlay, bake.js that applies a baked bake.json, look.js
                   with each style's look and photo.js with Foto's, and one
                   module per layer, doorglow.js the open door's red
                   glow), assets/ (Foto's CC0 textures as KTX2
                   and models as glTF, their sources in sources.json), the standalone
                   viewer.html, the placement page place.html, vendored
                   three.js with its Basis transcoder
scripts/           house3d_model.py (the model format: its docstring is the
                   format's reference; read, validate, merge layers and
                   shared roof geometry helpers such as roof_planes),
                   house3d_viewer.py (viewer build and privacy scan),
                   house3d-bake.sh with house3d-bake-export.mjs (the meshes
                   to bake, through the engine tests' harness) and
                   house3d_bake.py (the Blender bake), house3d-place.py,
                   house3d-surroundings.py, house3d-vendor.sh,
                   house3d-models.sh with house3d_models.py,
                   house3d_make_models.py and house3d_model_kit.py (Foto's
                   models, in Blender), house3d-stills.sh with
                   house3d-stills-frames.mjs, house3d-stills-export.mjs,
                   house3d-stills-page.js (the export's page over v2, bundled
                   by house3d-stills.vite.mjs) and house3d_stills.py (the
                   winter stills, in Blender),
                   house3d-copy.sh (a consumer's copy), house3d-test.sh,
                   check.sh
tests/house3d/     made-up houses: the test houses (fixture-model.md, the
                   one-storey house with the devices the HA card's tests read;
                   fixture-twostorey.md, hip, gable and flat roofs, an upper
                   storey with a stair, a plinth and chimneys;
                   fixture-storeys.md, a basement, a ground storey and an
                   attic with stairs) and fixture-demo.md, the
                   gable house the khe.ee/ha demo shows; the engine tests
                   (engine-*.test.mjs by area over engine-harness.mjs), the
                   simple-style snapshot, the geometry and look baselines,
                   model, build, placement and copy tests (Python unittest)
src/core/          v2's framework-free domain layer in TypeScript: the model's
                   types, Markdown layer reading, validation (the schema, then
                   cross-field rules), roofs, storeys, openings, frame, sun,
                   future items, the privacy scan and the scene budget;
                   generated/ holds the validator precompiled from the schema,
                   so no Ajv or `new Function()` ships; __tests__/ holds the
                   parity suite, which calls v1's functions and the Python
                   scripts on the four made-up houses
src/compiler/      v2's scene compiler: a model becomes parts (a semantic role,
                   world-space geometry, a lift band, a group and flags; no
                   colour, material or style), one builder per v1 layer in
                   build/ (including lights, fixtures and doorglow), then
                   batches per (group, band, material class, shadow flags) with
                   a `room` attribute on every batch (-1 for none) and a `drive`
                   attribute plus `drivers`/`doors` tables for glows, as a
                   theme's options ask (its class of each role, decor, edges,
                   replaced props as slots, and a foliage tier: leaf and twig
                   cards, bare crowns' branches, hedge cards and edge tufts, in
                   build/foliage.ts and build/tufts.ts), a season in the batch
                   key for the parts one season draws, movers (build/car.ts and
                   the drive gate in build/gates.ts: a mover id in the key, the
                   geometry in world space at rest, the runtime sets the matrix),
                   winter (build/winter.ts with winter-snow.ts and winter-lights.ts:
                   snow, icicle LEDs (one quad pair holding the LED and its halo, the glow
                   shader draws both), the cable as a ribbon, the wall wash found by
                   raycasting the building's parts, the Christmas tree; PV snow in future.ts),
                   build/fans.ts (a camera fan per device with a look) and the
                   interior's section caps (group `cuts`, one batch per band), and edge batches; imports
                   three's core classes only; __tests__/ holds the parity suite against
                   v1-stats.json, the budgets and a scan that keeps style out of
                   the builders
src/materials/     the themes on three's node materials (`three/webgpu`,
                   `three/tsl`): SimpleTheme (wireframe), RealTheme (Päris) and
                   PhotoTheme (Foto) over LitTheme, classes.ts (the role-to-class
                   table), finishes.ts (palette and sheen) and assembleScene,
                   which turns a compiled scene into a Group with a shared fade
                   per band; tsl/ the procedural patterns as node functions
                   (no textures), photo/ Foto's KTX2 materials, baked haze and
                   glTF props, and the card array (cards.ts: the card files joined
                   into one texture, one `card` class for every card and tuft)
src/cli/           the `house3d` command line over the core (no three.js): the
                   subcommands, the Python-compatible JSON and the parity tests
src/runtime/       v2's runtime shell on top of the themes: `createViewer` (renderer,
                   orbit camera and home view, render on demand), the shared
                   light rig (fog, sky gradient, sun/moon), storey fades, layer
                   switches, real night lights from the compiler's anchors, room
                   picking/hover/tinting (`setSelection`), glow drivers and door
                   alert ghost, the open door's red outline and halo over everything
                   (doors.ts: runtime meshes, so the theme's 40-material budget
                   is not spent), the marker overlay and the adaptive quality
                   governor (driving pixel ratio, shadows and lights),
                   the car and the drive gate in motion (car.ts: setCar,
                   carState, carScreen), the snowfall (snowfall.ts: an option,
                   winter only, never with reduced motion), Foto's sky and light by
                   season and weather (sky.ts, `setSky`, the overcast panorama fetched
                   only when winter or the weather can show it),
                   ClusteredLighting on WebGPU; the viewer API (`docs/viewer-api.md`: the real
                   sun by place and time, room focus, snapshot, `setPicture` and the home
                   camera for the stills, the studio stage in studio.ts, the failed stub);
                   its own tsconfig has the DOM lib, and core, compiler and materials never
                   import it
dev/               the laptop-only dev pages over the compiler, the themes and the
                   runtime (compiled, runtime, pictures for the picture tests, flip)
tests/stills/      the stills frames' tests (node --test over the built core;
                   check.sh runs them after npm run check)
tests/pictures/    Playwright picture tests of the themes on the made-up
                   houses (baselines in __snapshots__)
tests/measure/     laptop-only headed real-GPU measurement suite (not in CI or
                   check.sh)
schema/            house3d.schema.json, the model format as JSON Schema 2020-12
                   (open objects, `additionalProperties: false` only where
                   house3d_model.py rejects unknown keys)
docs/decisions/    this repo's decisions
```

## Rules

1. **Only made-up houses.** A real house's model stays in private
   documentation (ours in khe-meta `house/house-model.md`); nothing that
   identifies a house, its devices or its family goes in here. `check.sh`
   scans the engine, the test houses and the baselines with the real model
   whenever one is at hand.
2. **A house's look is its model's**, over the engine's neutral default
   ([ADR-001](docs/decisions/001-own-3d-engine.md) point 6, which also says
   where a real house's finishes may come from). The engine carries no
   house's colours.
3. **Modules under `house3d/scene/` import nothing**: they get three.js and
   the rest through `ctx`, because a module loaded by a static import would
   come without the card's `?v=` and could stay stale in HA's cache. Their
   module scope holds constants only. The engine tests enforce it.
4. **Each consumer carries a pinned copy.** `scripts/house3d-copy.sh
   <commit>` copies the paths a consumer's `house3d-engine.json` lists under
   `include` but those under its `exclude`, itself among them, at the same paths, and checks them against
   that file's hashes; the consumers are khe-home-assistant and khe-makett,
   and each one's `include` says what it takes. A change here reaches the
   HA card and the khe.ee/ha demo only when that copy is bumped, with the
   card's version, so keep those paths, the harness's exports and the
   script's usage stable or change the repos together. The
   demo house (`fixture-demo.md`) is what khe.ee/ha shows, on the test
   house's device, car and future ids, which the card's tests read: a demo
   that needs a new device adds it to both houses here and takes a new copy
   there ([estate ADR-053](https://github.com/khelias/khe-architecture/blob/main/decisions/053-the-3d-house-engine-is-published-as-an-npm-package.md)
   point 2).

5. **`src/core/` imports no three.js** (ESLint enforces it): geometry there is
   plain tuples, so the core runs in Node, a worker or a build step. v2 is
   checked against v1 and `house3d_model.py` until the consumers move
   ([ADR-002](docs/decisions/002-v2-compiled-typescript-webgpu-architecture.md));
   the Python validator stays the reference, and `validate.ts` ports a subset of
   it (the schema's shape plus the cross-field rules it lists).
6. **`src/compiler/` imports three's core classes only**, never `three/webgpu`,
   `three/tsl` or `src/materials/` (ESLint enforces it), and its builders say
   what a thing is, never how it looks: no style or lit switch, `model.look`
   read in `finish.ts` alone, and no hex string or `new Color(` in a builder: a hue is a
   role whose colour is in `src/materials/finishes.ts` (`no-style.test.ts` scans for both). The themes in
   `src/materials/` import the compiler, never the other way round
   ([ADR-002](docs/decisions/002-v2-compiled-typescript-webgpu-architecture.md)
   points 3 and 5).
7. **`src/runtime/` sits on top**: it imports the compiler and the themes
   through their indexes and three's addons, and nothing in `src/core/`,
   `src/compiler/` or `src/materials/` imports it (ESLint enforces it; the
   runtime has its own `tsconfig.json` with the DOM lib; it ships as the
   `./runtime` export, whose `.d.ts` come from `tsconfig.build.json`, and as the
   standalone `dist/viewer/viewer.js` with three.js inside).

## Release

The package `@khelias/house3d` is published to npmjs on a pushed tag `v<version>`
by `.github/workflows/release.yml`, through trusted publishing and with
provenance, as khe-ui's is (its
[ADR-002](https://github.com/khelias/khe-ui/blob/main/docs/decisions/002-release-through-trusted-publishing.md),
estate ADR-053 points 3 and 4): the workflow runs `ci.yml` (`workflow_call`), then
a `publish` job in the GitHub environment `npm` with `id-token: write` and
`contents: read` only, which checks the tag against `package.json`, installs
with `npm ci --ignore-scripts`, and runs `npm publish` (`--tag next` for a
prerelease). `prepack` builds, so no dev toolchain runs in the job beside the
credential. Setup by the operator: on npmjs the trusted publisher (owner
`khelias`, repo `khe-house3d`, workflow `release.yml`, environment `npm`) and
publishing access "require two-factor authentication and disallow tokens"; on
GitHub the environment `npm` (tags `v*` only) and a tag ruleset for the owner.
0.1.0 is published by hand (`npm login`, `npm publish --access public`) and
its tag `v0.1.0` is never pushed; Renovate never automerges the package.

## CI and automated writers

`.github/workflows/ci.yml` runs `check.sh` on a GitHub-hosted runner (job
`check`); its v2 part runs once the workflow runs `npm ci` and sets `V2_CHECK=1`.
The `pictures` job runs `npm run test:pictures` on its own, so the 5-minute
`check` job stays fast. Nothing
deploys from this repo.

Renovate ([estate
ADR-007](https://github.com/khelias/khe-architecture/blob/main/decisions/007-automated-writers.md))
automerges GitHub Actions minor and patch updates, digests and pins
(`renovate.json`) once a release is three days old. npm packages get PRs that
wait out `security:minimumReleaseAgeNpm` and are merged by hand. The way back is
to revert its commit on `main` and push. The vendored three.js is not
Renovate's: update it with `house3d-vendor.sh` (the npm `three` is only a
dev dependency of the v2 build).
