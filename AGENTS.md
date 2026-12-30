# khe-house3d

Workspace-wide rules (push, review, docs, estate ADRs) are in [khe-workspace
`AGENTS.md`](https://github.com/khelias/khe-workspace/blob/main/AGENTS.md).

The 3D house engine: a three.js scene drawn from a parametric house model, the
model format and its validator, the `house3d` command line (validate, scan, model,
roofs, assets, viewer) and the standalone viewer build with its privacy scan, the device and tree placement page, three made-up test houses and the
made-up house the khe.ee/ha demo shows. Why the engine is its own and how it
is built: [ADR-001](docs/decisions/001-own-3d-engine.md).
Why it has a repo of its own and why its consumers, khe-home-assistant and
khe-makett, take the `@khelias/house3d` npm package instead of a pinned copy:
[estate ADR-053](https://github.com/khelias/khe-architecture/blob/main/decisions/053-the-3d-house-engine-is-published-as-an-npm-package.md).
The engine is v2, in TypeScript, since 0.2.0 replaced v1 (the plain-JavaScript
`house3d/` with vendored three.js and the Python scripts):
[ADR-002](docs/decisions/002-v2-compiled-typescript-webgpu-architecture.md).
A fourth theme, `baked`, draws a one-storey house from light baked in Blender, one set a season:
[ADR-003](docs/decisions/003-a-theme-drawn-from-baked-light.md).

## Commands

- Setup once after cloning: `npm ci` (Node 26), and for the lint of the Python
  tools in `scripts/` `python3 -m venv .venv && .venv/bin/pip install "$(grep -m1 -o 'ruff==[0-9.]*' .github/workflows/ci.yml)"`
  (the version `ci.yml` pins, which Renovate bumps; `.venv/Scripts` on Windows).
- `bash scripts/check.sh` is the whole check: `bash -n` on every
  `scripts/*.sh`, `npm run check` (typecheck, ESLint, the Vitest suite, the
  package build), the stills tests over that build, the privacy scan through the
  built `house3d scan` when a real model is at hand (skipped in CI) and ruff lint and
  format over `scripts/`. It fails without `node_modules/`; CI runs it with
  `V2_CHECK=1 RUFF=ruff`, the workspace commit gate before each commit. Each of
  `typecheck`, `lint`, `test` and `build` runs alone too. `npm run gen:validator`
  rewrites the precompiled schema validator in `src/core/generated/` from
  `schema/house3d.schema.json` (`-- --check` compares instead; a test does too);
  `npm run gen:types` writes its `schema-types.ts` the same way.
- The model format, layer by layer and field by field, is
  [docs/model-format.md](docs/model-format.md); a format change updates it with the
  schema and the validator.
- The parity tests compare v2 with what v1 and the Python scripts answered,
  recorded when they left (0.2.0): `src/core/__tests__/frozen/*.json.gz` (read by
  `frozen.ts`, each test's answers in the order it asked), and
  `src/compiler/__tests__/v1-stats.json` and `v1-uvs.json`, v1's counts per fixture,
  style and layer and its UV densities. They cannot be recorded again, and they are handed
  out by position: a test that asks more than it did gets no answer, and one that asks
  something else in the same place fails, by the questions' hashes beside each store
  (`*.questions.json.gz`; `FROZEN_QUESTIONS=record npx vitest run` adds those of a test the
  file lacks and checks the rest), and so does one that asks fewer. A test house counts by
  its path, a temp file by what is in it.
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
- `house3d` (`node dist/cli.js` from a checkout) is the command line the consumers'
  scripts and the tools here use: `validate FILE`, `scan [--count] [--allow-devices-key FILE]
  [--allow-device-name ENTITY FILE] MODEL PATH...`, `model --layers SET FILE` (and the
  card model and its hash), `roofs FILE`, `roofs height FILE` (points on stdin) and
  `roofs serve` (JSON-lines requests with the roof or model inline, one answer a line,
  for khe-makett's generators), `assets DIR` and `viewer MODEL DIR` (the public layers
  only, `georef` cut to its bearing, scanned, exit 1 on a hit).
- `npm run test:pictures` builds the dev bundle and runs the Playwright picture
  tests: Simple, Päris and Foto on the made-up houses through WebGL2 on
  SwiftShader, one baseline set in `tests/pictures/__snapshots__` for laptop and
  CI, a tile per patterned class checked against its pattern-off mean, and the
  theme budgets re-asserted in the browser. `npm run pictures:build &&
  npx playwright test --update-snapshots` rewrites the baselines (fixtures only, never a real
  house). It is not in `check.sh`; CI runs it as the `pictures` job in four
  shards (`-- --shard=N/4`), each uploading its `test-results/` when it fails.
- `npm run pictures:build && MEASURE_OUT=DIR/measure.json npx playwright test
  -c tests/measure/playwright.measure.config.ts` runs the laptop-only headed
  real-GPU measurement suite (`tests/measure/`, not in CI or `check.sh`): 8 real
  lights default vs `ClusteredLighting` on WebGPU/WebGL2, Tulevik warm-up first
  frame, the governor under 4x/6x CPU throttling, Foto's foliage (GPU time
  with the cards shown and hidden and with their shadows on and off, both seasons)
  and (g) Tulevik switched on in the light tier under throttling (`MEASURE_MODEL`
  adds a real house copied into `.pictures-build/` for the run, never committed).
- `node scripts/house3d-haze.mjs SCRATCH` (laptop, network) downloads Foto's
  three skies' sources into a fresh SCRATCH and writes the baked horizon haze,
  `src/materials/photo/generated/haze.ts`.
- `scripts/house3d-place.py serve MODEL` serves `scripts/place/place.html` for
  moving devices, trees and future items and adding, moving and removing
  yard things, and `apply` writes the changes back;
  `scripts/house3d-surroundings.py` writes a surroundings layer from ETAK. Both
  read and validate the model through the built `house3d` (`scripts/house3d_cli.py`,
  `npm run build` first).
- `assets/` holds Foto's textures, encoded from the sources in its
  `sources.json` with `basisu` (Homebrew `basis_universal`): colour maps and
  the leaf and twig cards ETC1S (the bare twig card is drawn for the repo, CC0, and so is
  `tuft.ktx2`, the grass tuft card, by the seeded `scripts/house3d-tuft.mjs`, which writes the
  same bytes twice), normal maps UASTC with `-linear -normal_map` (the lawn's, road's, paving's
  and the house's at 512 px; `src/materials/__tests__/assets.test.ts` holds that, every file's
  `sources.json` bytes and the card layers' one size), all
  with `-mipmap`, the skies `-hdr -y_flip -ktx2_no_zstandard`: a device with HDR ASTC
  reads them on the main thread, where a zstd file needs zstddec's wasm from a `data:`
  URL that khe.ee's `connect-src` refuses. A new sky's `sunU` and horizon
  colour in `src/materials/photo/skies.ts` are measured from its `.hdr` before encoding, and
  its `clean` edge, where the panorama's smeared fill ends, read off in the viewer;
  a detail photograph's mean linear colour likewise from its source, its size
  in metres from ambientCG's dimensions.
- `bash scripts/house3d-models.sh SCRATCH` rebuilds Foto's models into
  `assets/` ([ADR-001](docs/decisions/001-own-3d-engine.md) point 3):
  it downloads the Poly Haven sources into a fresh SCRATCH, runs
  `house3d_models.py` (the downloads reduced) and `house3d_make_models.py`
  (the ones built to a product's measurements) in Blender over
  `house3d_model_kit.py`, and encodes their maps as above; two runs give the
  same bytes. A laptop step, outside the Bash sandbox (Blender, `$BLENDER`, else
  the macOS app). Each model's `<item>.json` in SCRATCH holds the mean colour a
  tinted map takes; `props.test.ts` checks the models at their slots.
- `bash scripts/house3d-stills.sh MODEL OUTDIR --size WxH --place LAT,LON
  [--samples N] [--frames N] [--only clear|overcast]` renders a house's
  winter stills (a tool: no consumer shows them since ADR-003, whose bake uses the same export) into OUTDIR's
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
- `bash scripts/house3d-bake-light.sh MODEL OUTDIR [--res N] [--samples N] [--look STATE,...] [--trees off] [--season SEASON] [--with future,surroundings]`
  bakes a one-storey house's light in winter, or in the spring, summer, autumn or snowless winter (`bare`) that `house3d_bake_seasons.py` has, for the `baked` theme
  ([ADR-003](docs/decisions/003-a-theme-drawn-from-baked-light.md)): the stills' export of the
  scene, then `house3d_bake.py` in Blender, into OUTDIR's `<part>-<state>.ktx2`, `geo.bin` and
  `geo.json` (`model` is the card model's hash). `--with` puts Tulevik's items, the neighbours or both into the set. `--look day,night-open` renders pictures of the
  scene in half a minute and bakes nothing. A laptop step, outside the sandbox; not at the same time
  as `check.sh`, which rebuilds the `dist/` it reads. A real house's bake is private. The picture tests'
  sets, `tests/pictures/baked-demo/` and `baked-demo-summer/` (`--season summer`), are the made-up house at `--res 256 --samples 64 --trees off`,
  and `baked-yard-summer/` is `tests/house3d/baked-yard.md` with `--season summer --with future,surroundings` besides.
- `bash scripts/house3d-car.sh MODEL SETDIR OUTDIR CAR.py [SAMPLES]` copies a finished set into OUTDIR with a
  drawn car in place of the plain one (ADR-003 point 9), a minute a set, where and as the bake runs. The export
  now and then ends in "Failed to fetch": run it again. `house3d_demo_car.py` is the made-up house's car, and
  run in Blender by itself it renders studio pictures of it.

## Layout

```
scripts/           check.sh, the package build's helpers (pack-assets.mjs, the
                   schema generators, viewer-bundle.mjs, pictures-assets.mjs),
                   house3d-place.py with place/place.html (the placement page) and
                   house3d-surroundings.py over house3d_cli.py (the built
                   `house3d`), house3d-haze.mjs, house3d-tuft.mjs,
                   house3d-models.sh with house3d_models.py,
                   house3d_make_models.py and house3d_model_kit.py (Foto's
                   models, in Blender), house3d-stills.sh with
                   house3d-stills-frames.mjs, house3d-stills-export.mjs,
                   house3d-stills-page.js (the export's page, bundled by
                   house3d-stills.vite.mjs), house3d-stills-view.sh (the set-up
                   the bake shares) and house3d_stills.py (the winter stills, in
                   Blender), house3d-bake-light.sh with house3d_bake.py,
                   house3d_bake_light.py and house3d_bake_seasons.py, house3d-car.sh
                   with house3d_car_swap.py and house3d_demo_car.py
assets/            Foto's CC0 textures as KTX2 and models as glTF, their sources in
                   sources.json
tests/house3d/     made-up houses: the test houses (fixture-model.md, the
                   one-storey house with the devices the HA card's tests read;
                   fixture-twostorey.md, hip, gable and flat roofs, an upper
                   storey with a stair, a plinth and chimneys;
                   fixture-storeys.md, a basement, a ground storey and an
                   attic with stairs) and fixture-demo.md, the
                   gable house the khe.ee/ha demo shows; baked-yard.md, a small one with
                   every kind of Tulevik light and two neighbours, for the bake alone;
                   test_house3d_place.py, the placement tool's apply (unittest)
src/core/          v2's framework-free domain layer in TypeScript: the model's
                   types, Markdown layer reading, validation (the schema, then
                   cross-field rules), roofs, storeys, openings, frame, sun,
                   future items, the privacy scan and the scene budget;
                   generated/ holds the validator precompiled from the schema,
                   so no Ajv or `new Function()` ships; __tests__/ holds the
                   parity suite, which reads what v1 and the Python scripts
                   answered on the four made-up houses (frozen/, frozen.ts)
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
                   into one texture, one `card` class for every card and tuft), baked/
                   BakedTheme, which draws a baked set instead of most batches and leaves
                   those on PICK_LAYER for taps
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
                   sun by place and time, room focus, the camera's flights and the inset (flight.ts), the
                   trail on the floor (trail.ts), snapshot, `setPicture` and the home
                   camera for the stills, the studio stage in studio.ts, the failed stub);
                   its own tsconfig has the DOM lib, and core, compiler and materials never
                   import it
dev/               the laptop-only dev pages over the compiler, the themes and the
                   runtime (compiled, runtime, pictures for the picture tests, flip)
tests/stills/      the stills frames' tests (node --test over the built core;
                   check.sh runs them after npm run check)
tests/pictures/    Playwright picture tests of the themes on the made-up
                   houses (baselines in __snapshots__, the baked theme's sets in
                   baked-demo/, baked-demo-summer/ and baked-yard-summer/)
tests/measure/     laptop-only headed real-GPU measurement suite (not in CI or
                   check.sh)
schema/            house3d.schema.json, the model format as JSON Schema 2020-12
                   (open objects, `additionalProperties: false` only where
                   the format rejects unknown keys)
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
3. **`src/core/` imports no three.js** (ESLint enforces it): geometry there is
   plain tuples, so the core runs in Node, a worker or a build step. Its parity
   tests hold it to v1's and `house3d_model.py`'s frozen answers
   ([ADR-002](docs/decisions/002-v2-compiled-typescript-webgpu-architecture.md));
   `validate.ts` is the model format's validator (the schema's shape plus the
   cross-field rules it lists), and the mutation test names the Python rules it
   lacks. It allows geometry.ground up to -0.1 where Python stopped at -0.2,
   for a floor 10-15 cm above the ground (khe-makett's thin socle).
4. **`src/compiler/` imports three's core classes only**, never `three/webgpu`,
   `three/tsl` or `src/materials/` (ESLint enforces it), and its builders say
   what a thing is, never how it looks: no style or lit switch, `model.look`
   read in `finish.ts` alone, and no hex string or `new Color(` in a builder: a hue is a
   role whose colour is in `src/materials/finishes.ts` (`no-style.test.ts` scans for both). The themes in
   `src/materials/` import the compiler, never the other way round
   ([ADR-002](docs/decisions/002-v2-compiled-typescript-webgpu-architecture.md)
   points 3 and 5).
5. **`src/runtime/` sits on top**: it imports the compiler and the themes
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
`check`) after `npm ci`; the `V2_CHECK=1` it sets is read by nothing since 0.2.0.
The `pictures` job runs `npm run test:pictures` on its own, so the 5-minute
`check` job stays fast. Nothing
deploys from this repo.

Renovate ([estate
ADR-007](https://github.com/khelias/khe-architecture/blob/main/decisions/007-automated-writers.md))
automerges GitHub Actions minor and patch updates, digests and pins
(`renovate.json`) once a release is three days old. npm packages get PRs that
wait out `security:minimumReleaseAgeNpm` and are merged by hand. The way back is
to revert its commit on `main` and push. `three` is the runtime's peer
dependency, bundled only into the standalone viewer.
