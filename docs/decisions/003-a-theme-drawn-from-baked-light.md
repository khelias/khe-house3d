# ADR-003: A theme drawn from light baked ahead in Blender

- **Status:** Accepted (2026-12-22), amended 2026-12-23: a set may hold the future layer and the neighbours (point 7), and there is one per season (point 8); 2026-12-30: winter's day holds longer (point 8); 2027-01-01: drawn finer, so it does not shimmer (point 10), and no two faces share a plane (point 11)
- **Related:** [ADR-001](001-own-3d-engine.md) point 7, which this amends; [ADR-002](002-v2-compiled-typescript-webgpu-architecture.md)

## Context

Foto lights the house live, and a winter evening is where that costs most and
gives least: on a tablet it opens in 4 to 6 seconds and drops frames while it
turns. ADR-001 point 7 answered it with stills laid over the live view, which
hold only at the home camera, by day. A trial on 2026-12-22 drew a one-storey
house from lightmaps instead: it opened in under a second on the same tablet
and turned at 60 frames a second, with path-traced light from every side.

## Decision

1. **A fourth theme, `baked`,** beside Simple, Päris and Foto, for one-storey
   houses. It draws a dark plinth with the lot on it, from geometry and
   lightmaps made ahead, with no light computed at run time.
2. **The bake is a laptop step per house** (`scripts/house3d-bake-light.sh`),
   from the scene the engine itself compiles and the model, with no dimension
   of any one house in the script. Several storeys are refused: each lifted
   floor would need a set of its own.
3. **Only light that does not change is baked:** day, night, and night with the
   rooms dark, the house with its roof on and off. The rooms are lit one by one
   by mixing the last two per room. Lamps a marker switches, glass, the festive
   LEDs, markers, door warnings and picking stay the engine's, live. The car,
   each gate leaf, the trees and what lifts with the roof are parts of their own.
4. **A bake names the model it was made from** by the card model's hash, and a
   consumer draws another theme when they differ.
5. **A real house's bake is as private as its model:** never in this repo, the
   package or a public page. Tests use a made-up house's.
6. **The stills stay a tool, not a card feature** (amends ADR-001 point 7):
   the bake uses their export and Blender code.
7. **A set may hold the future layer, the neighbours or both** (`--with`), and
   says which in `geo.json`'s `holds`. Each combination is a whole set, not
   parts to hide, since snow, shadows and bulb light change on the house and the
   land too. The future items join the house and lid, lit at night by their own
   bulbs, LED strips and tub, and keep the snow off their ground and panels;
   the neighbours are plain blocks at full height (the part `blocks`), snowy in
   winter and else in the floor's colour a little lighter, without the street,
   cut back where one would meet the plinth. The engine draws the bulbs, strips
   and tub live over the pictures, and a future item in the set answers a tap. A
   layer in the set is on for good, and one that is not is not in the scene.
8. **A set is of one season** (`--season`), which `geo.json` names; one without a
   `season` is winter's. Spring, summer and autumn have a lawn in place of the
   snow, leaves on the hedge and the trees, what those have dropped under them,
   and light of their own; they have no festive LEDs.
   In every season a planter's low plant is a row of baked shrubs, not the engine's see-through
   ferns, and a clad planter has a timber top.
   `bare` (2026-12-24) is winter without its snow: bare trees, a pale lawn and the
   festive LEDs, for a snowless December; no flakes fall there. The engine's two seasons stay: it answers
   `summer` for the three and `winter` for `bare`. A consumer that
   has no set for a season draws another theme.
   In winter, `bare` too, the day holds until the sun is 3 degrees up (2026-12-30), not 8 as in the garden:
   a December noon at 59 north is about 7, so the page would never be fully day.
9. **A drawn car takes the plain one's place in a finished set** (2026-12-30,
   `scripts/house3d-car.sh`), so a house need not be baked again for it. The car
   is a Blender file of its owner's: the made-up house's is
   `house3d_demo_car.py`, a real household's stays out of this repo. It keeps to
   the model's `car.profile`, which still places the lamps' glows, the tap and
   the plain car of the other themes. It is baked as seen from about the page's
   first view, mirrored light included, so its shine does not move with the camera.
10. **It is drawn as finely as the device can** (2027-01-01). Seen whole, the lot has fence bars, twigs and
   LEDs thinner than a pixel, which blinked as the view turned. The garden's themes start a phone or tablet
   at 1.5 pixels a CSS pixel; this one starts at the screen's own (2 at most, and rises from there), as does a computer with at most 4 cores or 4 GB, and any other computer past it,
   up to 12 million pixels; the governor comes down where frames run slow. On the made-up house the change from frame to frame that
   an ideal picture does not have fell by a third from 1.5 to 2. An LED's core is drawn at least a pixel wide and as much fainter
   (in every lit theme), and here the LEDs are not pulled toward the camera as the glows on walls are,
   which showed them through the roof. The long lens stands some 130 m off, where a near plane at 0.3 m left the depth
   3 mm coarse and a corner's cladding, 1 mm proud of the wall, flickered. The near plane now
   follows the distance to the scene (`fitNear`); the garden's themes, whose camera stands within theirs, keep 0.3 m.
11. **Faces that share a plane are set a millimetre apart as the set loads** (2027-01-01, `baked/settle.ts`). With the roof
   off, a window that reaches the cut has the wall's top, its frame's and the roof's underside at one height, and its
   sill meets the threshold at another; they took turns as the view moved, which no near plane cures. The smaller goes
   over the larger and what looks up over what looks down, in the `house` and `lid` parts; the largest stays, and no
   order that was there changes. It takes 20 to 70 ms on a laptop. The builders still make such faces, so Foto and Päris
   have them too: to be mended there with the next bake, since a bake for it alone is ten minutes a set and some twenty
   sets for a house. A picture test holds the theme to it: it moves the near plane alone and counts the patches that change.

## Alternatives considered

- **More stills:** hours of rendering per hero size, and still nothing once the
  camera moves.
- **Baking the live scene in the browser** (three's progressive lightmaps):
  the cost moves to the tablet's first opening, without path-traced quality.
- **One set whose garden parts change:** the snow lies on the roof and on the
  furniture, and the light through the windows is the season's, so nothing but
  the walls would be shared.
- **One room per lightmap:** a room's light is found by a vertex attribute
  instead, so one picture holds the whole house.

## Consequences

- The street, the sun's clock, the weather's sky and the camera fans (they would
  lie under the snow) are not in the theme: a consumer that needs one shows Foto,
  as does one that wants a layer its set does not hold.
- A change to the model needs a new bake of every set, one per season and
  combination of layers; until then Foto shows.
- Two bakes of one model have the same geometry and pictures that differ by the
  GPU's rounding, so a test compares them by a tolerance, not by bytes.
