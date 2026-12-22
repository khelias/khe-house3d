# The viewer API: v1 to v2

`createViewer(el, model | markdown, options)` from `@khelias/house3d/runtime` draws a house in
the browser. It needs three.js (a peer dependency of `./runtime` only: `.` and `./core` run
without it). It returns a promise of a viewer; where neither WebGPU nor WebGL2 starts the viewer
is a stub with `failed: true`, every method doing nothing, and `options.noWebGL` shown in its
place. v1's `mount(el, model, options)` is the same call with different names where the old name said
less; v1's getters are methods here.

| v1 | v2 |
| --- | --- |
| `mount(el, model, options)` | `await createViewer(el, model, options)` |
| `options.style` (`simple`, `real`, `photo`) | `options.theme` |
| `options.stage` (`garden`, `studio`) | `options.stage`; the studio is Päris's in every lit theme |
| `options.quality`, `mode`, `level`, `view`, `homeMargin`, `layers` | the same, except `layers` is `off: [...]` (the ids to start without) |
| `options.lights` (`'real'`, `'glow'`), `tufts`, `snowfall`, `car`, `surroundings`, `labels`, `noWebGL` | the same; `surroundings` replaces the model's own layer, `car` is the state at the start (`away`, `parked`, `arrive`), not a profile: the car is in the model |
| `options.ao`, `options.bake` | accepted and ignored: v2 draws its own shadows and reads no bake |
| (none) | `options.theme: 'baked'` with `options.baked`, new in 0.3.0: a one-storey house's winter drawn from light baked beforehand ([ADR-003](decisions/003-a-theme-drawn-from-baked-light.md)). `baked` is the set's folder, or a function from a file name to its address (Home Assistant signs each one); `assets` still holds Basis' transcoder. The set's `geo.json` has `model`, the card model's hash it was made from: the caller compares it, the viewer does not. Always winter, so `season` changes nothing, a model's future items, surroundings and camera fans are left out, and a picture that does not load after the first frame is asked for again |
| `options.onMarker`, `onRoom` (`null` on an empty tap), `onMode`, `onFeature`, `onCar`, `onSun`, `onLook`, `onHome`, `onBusy`, `onFirstFrame`, `onIdle` | the same names |
| (none) | `options.onProgress(done)`, new in 0.2.1: how far the mount has got, `done` in 0..1, never down, from the stages it really runs (graphics, Foto's files, the scene build, the shader compiles, the warm draw) by their expected time; 1 comes just before `onFirstFrame`, and after a throw nothing comes (the no-graphics viewer reports 1 once) |
| `setSun({lat, lon, bearing})` | `setSun(place)`, with the minute tick while live; `setSun(null)` gives the fixed sun back |
| `sun` (`{alt, dir, time}` or null) | `sun()` |
| `setTime(date \| null)`, `time` | `setTime(date \| null)`, `time()` |
| the fixed sun's altitude, `options.sky` | `setSunAltitude(degrees)`, `options.sun` (degrees); `options.sky` is gone |
| `setSky('clear' \| 'overcast' \| null)` | `setSky(...)`; also `options.weather` at the start |
| `setMarkers(list)`, `setRoomChips(list)`, `setSelection(id)` | the same |
| `focusRoom(id)` | `focusRoom(id)`; `null` returns to the overview with the camera kept |
| `setLayer(id, on)`, `layers` | `setLayer(id, on)`, `layers()`; `markers` is a layer id, and so are `future`, `car`, `fans`, `trees`, `surroundings` and `winter` |
| `setMode('roof' \| 'open')`, `setLevel(k)`, `mode`, `level`, `storeys` | `setMode`, `setLevel`, `mode()`, `level()`, `storeys()` |
| `setCar(state)`, `carState`, `carScreen` | `setCar`, `carState()`, `carScreen()` |
| `view` (`{position, target}`) | `view()` |
| `homeCamera()` | `homeCamera()`, `{position, target, fov, aspect}` or null |
| `snapshot(width)` (a JPEG data URL, or null) | `snapshot(width)`: a PNG data URL, drawn and read back in the same call, or null |
| `setPicture(url \| null)` (a promise) | the same; the scene stops drawing under a shown picture |
| `liveBusy()` | `busy()` |
| `reset()`, `resize()`, `dispose()` | the same |
| `three()` | `viewer.renderer`, `camera`, `scene`, `controls` on a live viewer |
| `failed` | `failed` (narrows `Viewer` to `LiveViewer` or `FailedViewer`) |
| `seasonOn`, `seasonWindow`, `icon`, `roomArea`, `pvNow`, `roofNormal`, `storeysOf`, `levelOf`, `homeBox`, `resolveStyle().lit` | exported from `@khelias/house3d/runtime` (the same names; `isLit(theme)` for the last) |

Differences that are not renames:

- Since 0.3.0 a room's name (a label, or a chip with no parts) shows only while its room is drawn large
  enough to hold it, and never over a marker, a chip or another name.
- The home view keeps a margin of 0.15 of the view's width and height by default (v1: 0.12);
  `homeMargin` sets it, and the home camera equals v1's for the same margin (a test holds it to 1 mm).
- A door's open glow is not hidden from `snapshot`; v1 took the poster without it.
- A marker with `role: 'pergola-light'` lights the pergola as its state says; with no such marker the
  pergola's light follows the night. `busy()` is true while the car drives, a door glows or such a
  marker's light is on.
- `onFeature` gives a future item's id; the tap also reaches items on the roof, and none in a house room while the roof is on.
- The studio has no fog and no night; `setSun` does not move it.
