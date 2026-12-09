# khe-house3d

[![CI](https://github.com/khelias/khe-house3d/actions/workflows/ci.yml/badge.svg)](https://github.com/khelias/khe-house3d/actions/workflows/ci.yml)

A 3D view of a house drawn from its measured plan, for anyone who wants to
see a house and its devices in place in the browser: walls, openings, roofs,
rooms, furniture and the lot, kept as a small parametric model in Markdown
and drawn with [three.js](https://threejs.org/). It runs inside the Home
Assistant demo at [khe.ee/ha](https://khe.ee/ha/), on a made-up house.

[![The made-up demo house in the simple style with its roof off, rooms and device markers, at khe.ee/ha](docs/screenshot.png)](https://khe.ee/ha/)

## How it works

The view has three styles: a neon wireframe, a lit one with the sun where it
stands at that hour, and a photographic one with a textured lawn and sky, the
house's wood, metal and concrete, and leafy trees. The roofs lift off to show the rooms, and a house of more storeys,
an attic or a basement shows each storey from inside. The house's own look, its
colours, cladding and trims, is part of its model; without one the view
draws a plain architectural model. For a wall tablet in winter, a set of
stills path traced in Blender from the same scene can stand in for the
view from home, one for each place of the sun and the car, while the
markers stay live above it.

This repo holds the engine, the model format and its validator, the
standalone viewer build, three made-up test houses and the made-up house the
[khe.ee/ha](https://khe.ee/ha/) demo shows. The Home Assistant card
that shows our own house with its devices lives in
[khe-home-assistant](https://github.com/khelias/khe-home-assistant), which
carries a pinned copy of this engine.

## Run it

You need Python 3 and Node.js.

```bash
bash scripts/check.sh
python3 -I scripts/house3d_viewer.py tests/house3d/fixture-twostorey.md /tmp/house
python3 -m http.server 8000 --directory /tmp/house
```

The first runs every test. The second builds the viewer for a test house,
which the third serves at <http://localhost:8000>.

## Use it as a package

`@khelias/house3d` (npm, published by the release workflow on a `v*` tag) holds the
model's JSON Schema, the framework-free core (`.`, `./core`: validation, roofs, storeys, the
sun, the privacy scan; no three.js needed), the scene compiler (`./compiler`), the themes
(`./materials`) and the browser viewer (`./runtime`, with three.js as a peer
dependency). `npm install @khelias/house3d three` and
`createViewer(el, model, { theme: 'photo', assets: './assets/' })`; the API, with
each v1 call beside its v2 form, is in [docs/viewer-api.md](docs/viewer-api.md).

The `house3d` command answers what the Python scripts answer, as JSON:

```bash
npx house3d validate model.md
npx house3d scan --count model.md dist/
npx house3d model --layers card model.md
npx house3d roofs model.md
npx house3d viewer model.md out/     # a static folder: the public layers only, scanned
npx house3d assets out/assets        # Foto's textures and the Basis transcoder
```

`house3d viewer` writes `index.html`, `viewer.js` (three.js inside), `model.json` and
`assets/`; the folder can be served as it is. Its page needs a CSP of at least `script-src
'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src
'self' data: blob:; connect-src 'self'`.

## More

- [docs/viewer-api.md](docs/viewer-api.md) - the viewer API against v1's

- [AGENTS.md](AGENTS.md) - layout, commands and rules for working on the engine
- [docs/decisions/](docs/decisions/) - this repo's decisions, first why it
  has an engine of its own

## Licence

MIT, see [LICENSE](LICENSE). three.js, vendored under `house3d/vendor/`, is
under its own MIT licence.
