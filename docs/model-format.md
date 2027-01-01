# The house model format

What a house file holds: the layers, each as a fenced JSON block, and every field the engine
reads. `house3d validate FILE` checks a file against it (the JSON Schema in
`schema/house3d.schema.json` for the shape, `src/core/validate.ts` for the rules between
fields); `house3d model --layers SET FILE` merges the layers.

This text was the docstring of `scripts/house3d_model.py`, the format's reference until 0.2.0
retired the Python scripts; where it names a Python function or command, the command line's
`validate`, `model` and `roofs` give the same.

```text
The model lives in the private khe-meta repo (house/house-model.md) as four fenced
blocks plus the optional surroundings, each with the info string `json house3d:<layer>`:

  geometry      walls, roofs, furniture, site            shareable
  rooms         rooms with neutral names                 shareable
  private       family room names, every HA device, the   HA only, never published
                car (profile and drive-in path) and the
                future items (PV, charger, battery, ...)
  showcase      title, room texts, feature points        standalone viewer only
  surroundings  neighbouring buildings and the street,   HA only, never published
                machine-written by house3d-surroundings.py

Each block is a JSON object; merging layers is a plain union of their keys. The car
is optional; when present, validation checks its profile and that its path ends with
the car parked straight inside its room. With site.gates, the gate the car's path
crosses is the drive gate, and the path has to start far enough out for the car to
clear it while it opens. The future items are optional too: things the house does not
have yet, each placed on the plan, a pv item on a roof with its panels fitting. An item may carry
its own "as_of" date, which dates its sheet. A tub may be "shape": "octagon" and carry a "deck"
{"size": [w, d], "offset": [dx, dz]} holding it, "screens" (edges from n e s w, n being -z at rot 0),
a "stove" edge, "walks" ([dx0, dz0, dx1, dz1] rectangles at the deck's reach) and "walk_leds"
(indexes of walks lit by an LED strip), "heights" above the ground of its "rim", "deck", "screen" and
"chimney" tops (0.89, 0.295, 2.295 and 3.3 m where unset) and "bench": false for a deck without its bench,
"boards": "flat" for screens of close upright boards instead of slanted ones with light between them, all in the item's own frame from pos, turned with its rot.
A "festoon" item has a "path" of [dx, y, dz] points (y above the ground) and optional "posts"
[dx, dz, h], also in the item's frame, and draws a wire of bulbs that glow at dusk. A "woodstore"
(a roofed firewood store, its front to -z at rot 0, its back edge against what it leans on) is sized
like a greenhouse, with a default of [2, 0.75], and may say the "height" of its back edge, 1.95 m by default.

Roofs: geometry.roofs.<id>.kind is "shed" (the default), "hip", "gable" or "flat". A shed
roof has an outline [[x, z], ...] and falls east or west along x from high_x, or north (-z) or
south (+z) along z from high_z, at high_y by pitch_deg or slope; its heights are the underside of
the slab, thick above them, so an elevation's mark on the roof's top is thick higher. The other kinds are a set of
wings, rects [[x0, z0, x1, z1], ...] with the overhang included, each wing overlapping the next
(wings that only touch are refused): hip and gable have eave_y, the roof line at the wings' edges,
and pitch_deg or slope, a gable also ridge "x" or "z" (the axis its ridge runs along); flat has y.
The height at (x, z) is the highest wing there: hip eave_y + slope * the distance to the wing's
nearest edge, gable to the nearest edge across the ridge, flat y; outside every wing the nearest
wing's at the nearest point. roof_height(), roof_planes(), roof_rects(), roof_bbox() and
roof_area() read every kind. PV items lie on a shed roof inside its outline, or on one face of a
hip or gable roof: inside one wing, on one side of its ridge, where that wing is the roof's
surface; never on a flat roof. A roof may carry optional "snow_guards", a list of {"a": [x, z],
"b": [x, z]} segments lying on that roof, drawn in the lit styles as two-tube snow guard rails.

Storeys: geometry.levels is the floor heights, ascending and holding 0, the ground storey's
(default [0]): [-2.6, 0, 2.9] has a basement, [0, 1.4, 2.8] a split level. A wall, room, chimney
or piece of furniture has level, an index into levels, by default the ground storey's. A wall's
openings, doors and sills are relative to levels[level]; its top, a height or a roof id, and the
furniture's y stay absolute. ceiling is the ground storey's cut, absolute; ceilings (optional,
one per level) is each storey's cut above its own floor, more than 1.8 (the ground storey's equal
to ceiling); a storey without one takes ceiling above its floor. Where a storey's rooms overlap
a higher storey's in plan, its cut stays CEILING_GAP below that storey's floor. A wall up to a
roof or above its storey's cut is cut there: below the cut it stands up to the lower of the roof
and the cut, above it only where the roof is higher, so a knee wall stands whole. The view
shows one storey at a time from inside: everything above that storey's cut lifts away with the
roofs. storeys() gives each storey's floor and cut and the ground's index. A piece of furniture
is on its level, else on the storey of the room under its centre whose floor is at or below its
y0, else on the highest storey whose floor is; item_level() says which. A room below 0 lies
inside the box round the ground storey's rooms, FOOTPRINT_SLACK out for their walls. A room may have a type (ROOM_TYPES) and furnish (false keeps
a furnisher out of it). A stair is a straight flight, its rect climbing to the edge up names from
y0 to y1, about STAIR_RISE a step; a landing is a slab whose top is y1; an L or U stair is two
flights and a landing. showcase.level_names {"<index>": name} names the storeys in a viewer's
picker; without it one above ground is "N. korrus", one below "Kelder".

Openings: a window or glass door may have panes, its divisions as drawn: {"v": [...], "h": [...]},
the bars' centres as ascending shares (0 to 1, the ends excluded, PANE_BARS of each at most) of the
opening's width from the wall's a end, as c runs, and of its height from the bottom; {} is one
undivided pane, and without panes each consumer keeps its own convention. A door may have sidelights,
[{"end": "a" | "b", "w": m}], glass as high as the door beside its leaf at that end of the opening, at
most one at each, SIDELIGHT_MIN wide at least and the leaf DOOR_LEAF_MIN; not on a door with
glass, hinge, swing or open.
An opening lies inside its wall along it, under its storey's cut (the wall's own cut where it has one)
and under the wall's top (under a roof ROOF_GAP below it, at the lowest over the opening on either face), has a width and height above 0 and a sill of 0 or more,
and covers no other opening of that wall (one above a door or side by side is fine; a door covers from
the floor whatever its sill). A wall has a length: its a and b differ.

Ground: geometry.ground (optional) is the height of the ground round the house, 0 (the default) or
-1.5 to -0.1 (GROUND). Every height in the model is still measured from floor 0. The viewers draw
the ground at 0 and ignore it; a scale model builds the socle between it and floor 0.

Look: geometry.look (optional) is the house's finishes in the real style; without it the engine
draws a light, matt architectural model. surfaces maps an engine surface name (SURFACES) to
"#rrggbb" or {"color": "#rrggbb", "roughness": 0..1, "metalness": 0..1}; cladding is
{"pattern": "plain"} or {"pattern": "boards", "angle_deg": 0, 45 or 90} (0 horizontal), the
boards optionally with "board", their width in m (0.08-0.4, at 0 and 90 degrees), and "groove",
the groove's share of a board (0.02-0.25);
roof is {"pattern": "plain" | "seam" | "tile"} (plain by default, on pitched roofs only);
trims {"openings", "corners", "base", "fascia"} are booleans for the opening trims with their
reveals and sill flashings, the corner boards, the base strip (the plinth) and the roofs' fascia
under a lip of roof, each off by default; base may instead be {"height": h}, 0.05 <= h <= 1.0
above floor 0 (true is 0.12). The base strip is in the frame's surface unless surfaces names
base; the casings (opening trims, corner boards, the fascias, site.posts) unless it names trim.
The simple style ignores it.

Chimneys: geometry.chimneys (optional) is a list of {"id", "rect": [x0, z0, x1, z1], "top": y,
"level": 0}, upright blocks from levels[level] to top, which runs at least 0.5 above that floor.
A chimney above its storey's cut is cut there like a wall up to a roof and again at each cut it
rises through, each part above rising and fading with the band over that cut. The real style
draws them in the chimney surface.

Posts and the carport roof: site.posts (optional) is a list of {"at": [x, z], "top": y,
"size": 0.15, "braces": [[dx, dz], ...]}, square posts from the ground to top, each brace a
45 degree knee brace from 0.6 m below the top out 0.6 m along its direction; size and braces
are optional. site.garage_roof may carry "rim" (0-0.2 m), an upstand round each rect's edge,
and "bands" (1-4), its fascia as that many stacked boards; without them, or with 1, one block. The
real style draws both in the casings' surface.

Yard things: site.props (optional) is a list of {"id": "bin_1", "kind": "bin", "at": [x, z],
"rot": 0}, each inside the lot with an id of its own, kind one of bin (a wheelie bin), mailbox (a
box on a post), garden_table (a table with two chairs), pot (a flower pot with the low planter's
plant) and lamp_post (a pole whose head glows at dusk with a pool on the ground); rot is 0, 90,
180 or 270 degrees, the way a future item turns, and optional. The lit styles draw them as simple
shapes, the simple style not at all; the placement page adds, moves, turns and removes them.

Indoor lamps: geometry.fixtures (optional) is a list of {"id", "kind", "pos": [x, y, z], "face":
[dx, dz], "finish", "level", "night"}, a lamp body each, its id unique; pos is the body's centre.
kind is wall_updown (a cylinder washing the wall above and below it), wall_spot (a head on a short
arm from a wall plate, pointing down) or pendant (a dome on a cord from the ceiling); a wall kind
needs face, its outward direction, and stands out from the wall along it (FIXTURE_BACK), its back
within FIXTURE_REACH of a wall face of its storey; a pendant has none, and its shade stays under its
storey's cut; a wall kind's pos lies between its storey's floor and cut, and its face points out of
the wall. finish is black, rattan or white (FIXTURE_FINISHES, each an engine surface). A
fixture's storey is item_level()'s, read at pos as at a piece of furniture's centre and foot;
fixture_level() says which, and pos has to lie in a room of it. The lit styles draw them; one
that a light device names with "fixture": "<id>" glows while that light is on, at its level, by
day too (the brightest when several name it), and one that no device names glows whenever it is
dark unless night is false.
A fixture key on a device that is not a light, or naming no fixture, is refused. Geometry carries
the lamp; the entity it follows stays in the private layer.
```

Check a file with `house3d validate FILE`; merge layers with `house3d model --layers
geometry,rooms,showcase FILE` (or `--layers all`).
