# ADR-002: The engine is rebuilt as a compiled TypeScript library over a batched scene and node materials

- **Status:** Accepted (2026-12-07); amended 2026-12-12: v1 retired in 0.2.0
- **Related:** [ADR-001](001-own-3d-engine.md), [estate ADR-053](https://github.com/khelias/khe-architecture/blob/main/decisions/053-the-3d-house-engine-is-published-as-an-npm-package.md)

## Context

The engine of [ADR-001](001-own-3d-engine.md) grew layer by layer as plain
ES modules with no bundler, so that Home Assistant could serve them from its
local folder. Measured on our house in Foto's high tier, it draws over a
million triangles, nearly all of them one unchunked, shadow-receiving field
of grass tufts, in over a thousand draw calls (half of them the building's,
some twenty triangles each), with some two hundred materials, because each
surface allocates its own. Several hundred draw calls stay transparent with
the roof closed. Seven real lights in WebGL2's forward renderer recompile
shader programs when the future layer is switched on, stalling the main
thread for up to seconds; the CPU builds a dozen procedural textures and
places the tufts point by point before the first frame. Tablets and phones
stutter, and a quick relief of the tiers is all v1 can take.

The way the code is built adds to it. Scene modules may import nothing
(ADR-001 point 3), so they share one context object and get no types or tree
shaking; the geometry is written twice, here in JavaScript and in the Python
that validates models and serves the print model; Foto patches Päris's
materials afterwards through shader string replacement; and the baselines
record traversal order, so any batching breaks them.

## Decision

We rebuild the engine beside v1 in this repo; v1 stayed until the consumers
could move (estate ADR-053) and left in 0.2.0 (amended 2026-12-12):

1. **Strict TypeScript, built in library mode by Vite,** published as the
   package estate ADR-053 names, with its own types.
2. **One JSON Schema is the model format's single source.** The validator,
   the types and the Python consumers' checks read it, not a copy.
   Amended 2026-12-09 (M4a): the validator is precompiled from the schema
   (`npm run gen:validator`) and the schema's types are generated
   (`npm run gen:types`, `src/core/generated/schema-types.ts`), each with a test
   that fails when it is stale. The hand-written `src/core/types.ts` keeps the
   shapes the code reads (a roof is a union by kind there, one open object in
   the schema); a compile-time check holds its model, roof, opening and wall keys
   to the schema's. The command-line interface (`house3d`) serves the domain
   layer to the Python consumers; since 0.2.0 retired the Python scripts, the
   parity tests read their answers frozen.
3. **Four layers, each a module boundary:** a domain and geometry layer with
   no three.js at all (walls, openings, roof planes, storeys, pits,
   chimneys, sun, solar yield, privacy scan), which the command-line
   interface also serves; a scene compiler that merges and batches static
   geometry by lift band, material class, shadow flags and, for the foliage
   a season draws, the season (the theme names each role's class, and the
   roles of one class are told apart by a vertex colour on top of the
   builders' shade, and the card class's by a `role` attribute that picks
   each card's layer and cut; the assembler hangs a season's batches under a group of
   their band that `setSeason` switches, so a season costs no recompile); a material and theme library of
   node materials, one cached material per class and band; and a runtime (`src/runtime/`) with the renderer, camera, markers, night lights and quality governor.
   The runtime imports the compiler and the themes through their indexes and
   three's addons; the domain layer, the compiler and the themes never import it
   (ESLint enforces it). Amended 2026-12-09 (M3c): a few batches are **movers**:
   a part with a `mover` id compiles into a batch of its own (fills and edges
   alike, the key carrying the mover and the season), its geometry in world
   space at rest, and the runtime sets that mesh's matrix (the car, and the
   drive gate's leaves: a sliding leaf by a translation, a swing leaf by a
   turn about its hinge). They stand in the ground band's materials and do not
   fade: the car shows and hides with its group, so it adds no material to the
   Foto budget of 40. The one thing the compiler does not build is the
   **snowfall**, a runtime mesh whose flakes fall in the vertex stage; it is
   drawn in winter only, never with reduced motion, and keeps the frame loop
   drawing while it shows. Amended 2026-12-09 (M4a): the runtime ships as the
   package's `./runtime` export (three.js a peer dependency there, none for
   `.` and `./core`) and as a standalone bundle with three.js inside, which
   `house3d viewer` writes beside a model's shareable layers. There is **one
   compiled scene per stage**: the garden (the default) and the studio, the
   house alone (pergola, building, interior) on a white base in soft light,
   always drawn as Päris, with the sun's clock not moving it. The viewer's
   API is v2's own (`docs/viewer-api.md` maps each v1 call to it): `setSun` takes a place
   and a time, a picture can stand in for the live scene (`setPicture`,
   `homeCamera`, `onHome`, `onBusy`), and `ao` and `bake` are accepted and
   ignored. The home view's default margin is 0.15 (v1's 0.12); the home camera
   equals v1's for the same margin, and whoever renders stills passes `homeMargin`.
4. **WebGPU first, WebGL2 as the fallback,** through three.js's
   `WebGPURenderer` and its node materials, which compile to both. Real
   night lights use `ClusteredLighting`, sized to the light rig, where WebGPU
   runs: on the laptop's real GPU (`tests/measure/`, 2026-12-09) eight lights
   took 3.2 ms of GPU time against default lighting's 5.5 ms, without errors.
   WebGL2 draws no real lights, only baked and emissive glows; there the sized
   clustered path also measured faster (4.3 ms against 7.9), should it ever
   draw them.
5. **The styles are themes over the same compiled scene.** Geometry builders
   emit semantic roles and never branch on whether a style is lit; the
   simple wireframe is a theme of its own, and Foto builds its materials
   directly instead of patching Päris's. The themes share one compiler and
   declare its options (their class of each role, whether they draw decor
   and edges, which props they draw themselves, which the compiler then
   emits as slots in place of the shapes, and a foliage tier, `low` or
   `high`, that asks for leaf and twig cards on the crowns and hedges, the
   bare crowns' branches and tufts along the lawn's edges: Foto's), so "the
   same compiled scene" means the same compiler run with each theme's options.
6. **Transparency only while a band fades,** opaque at rest. This holds for
   the lit themes. SimpleTheme's fills stay translucent at rest, as the v1
   simple style's do, and a lit theme's glass and glows are translucent too:
   those are the exceptions, and the budget on permanently transparent
   draws (at most 25) is asserted for the lit themes only. Amended 2026-12-09
   (M3c): the snow's dust over paving and decks (class `sheer`), the camera fans'
   fill and outline (`glow`) and the snowfall are translucent at rest too, and
   count against the 25. Amended 2026-12-11: the octagon hot tub's water
   (role `tubWater`, class `pool`) is see-through at rest, as v1 drew it (0.72
   over the dark liner), one batch; a house with that tub in winter with Tulevik
   on draws 15 permanently transparent batches and the snowfall.
7. **An adaptive quality governor** scales pixel ratio and effects from the
   measured frame time instead of guessing a tier from the device. Its input is
   a rolling median of about 30 frames against a 45 fps budget: it drops a level
   after a second over budget and rises one only after several seconds clearly
   under it, with a cooldown and a hold on a level it fell back from. The levels
   run from the device's pixel ratio down to 1 in half steps, then the shadow map
   size and the real lights' intensity to zero (glow only); no level removes a light, which would recompile. The device guess only
   sets the starting level. Amended 2027-01-01: the baked theme costs little to draw, so it starts
   finer: at the screen's own ratio on a phone, a tablet or a weak computer, 2 at most, and at 1.5 times it (2 to 3) elsewhere
   ([ADR-003](003-a-theme-drawn-from-baked-light.md) point 10). Foto's detail normal maps are not a level:
   switching them off saved 1.4 % of GPU time on the laptop (2026-12-09),
   under the 5 % that would earn one.
8. **Performance budgets fail CI** on the reference house: at most 100 draw
   calls, 150,000 triangles and 40 materials, and budgets of the same kind
   for shadow draws, transparent draws, grass, build time and recompiles.
   Foto's foliage is counted in them, one season at a time: the leaf, twig,
   needle, frond and tuft cards are layers of one texture array drawn by one
   material class (a thuja's needles and a fern's fronds moved into it to
   keep a house with no thuja at 40 materials); the grass is the edge tufts,
   one static batch of at most 2,000 tufts (8,000 triangles) inside a 15,000
   triangle budget, where v1 sows 900,000 over the whole lawn and the
   programme once planned chunks with a distance level, which 8,000
   triangles in one batch do not need. Amended 2026-12-11: build time is a
   budget relative to the machine, the build's CPU time over that of a fixed
   workload timed in turns with it on the same thread
   (`src/compiler/__tests__/build-cost.ts`). It replaces milliseconds (80 and 92
   on the laptop, 250 and 280 in CI), which moved with the runner and the
   laptop's load. The ratio holds under load but differs by processor, so each
   budget is two numbers, about 1.5 times the highest ordinary cost that day:
   the wireframe 1.3 units on ARM (the laptop) and 1.9 on x86 (the CI runner),
   the Foto-high build, cards and tufts included, 1.9 and 3 (it swung from 1.7
   to 2.1 between two runners, so a slowdown there may need to near twice
   before CI sees it; the laptop sees it from about 1.5). That cost includes
   the winter layer and the movers (M3c), which made the wireframe build about
   45 % and Foto-high about 30 % slower than when the milliseconds were set;
   the new budgets accept it.

Since 0.2.0 (2026-12-12), when v1 left, this supersedes only these clauses of
ADR-001: the vendored three.js and no-bundler clause of point 3; WebGL2's
real-light limit and its accepted recompiles in point 4; the vendored copy
of point 5, which estate ADR-053 replaces; and the look hooks, the
lit-or-not branch and the unchunked tufts of point 6; and, amended 2026-12-09
(M4a), the bake half of point 7: v2 reads no bake and draws its own shadows,
and the Blender contact-shadow bake goes with v1. The stills half of point 7
stays (until ADR-003, 2026-12-22, made the stills a tool no card shows): the HA card's tablet hero shows Blender stills rendered from the scene
the card mounts, now v2's (`setPicture`, `homeCamera`, `onHome`, `onBusy`; the
stills tools move to v2 in M4b). ADR-001 points 1 and 2, the rest of point 4, point 3's no-CDN rule and its CC0 KTX2 and glTF
assets kept as files for khe.ee's CSP, point 5's repo ownership and point
6's look as model data, its neutral default and its Maa- ja Ruumiamet,
never-Google-Maps sources all stay.

## Alternatives considered

- **Tune v1 in place.** Batching across modules that share a context
  object and baselines in traversal order means rewriting most of it anyway,
  without types or a build.
- **A game engine compiled to WebAssembly** (Bevy, Godot, Unity): several
  megabytes to load, a poor fit for a card in Home Assistant's shadow DOM
  and for a phone's cold start.
- **React Three Fiber:** couples the engine to React, while its consumers
  are a web component and a small static page.

## Consequences

- v1 and v2 lived side by side until 0.2.0 (2026-12-12), both test suites in
  the check; since then v2's parity tests read v1's and the Python scripts'
  answers frozen (`src/core/__tests__/frozen/`).
- The baselines change from traversal order to the compiled scene's budgets
  and pictures.
- A WebGPU edge case on an older Android WebView falls back to WebGL2,
  which draws baked night light instead of real lights.
