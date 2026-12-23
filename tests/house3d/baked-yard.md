# Baked yard test house

A made-up house for the bake's `--with` (scripts/house3d-bake-light.sh): a small one-storey
gable house with each kind of future item that stands or lights up in its yard, and two
neighbours, the eastern one reaching onto the lot so that the plinth cuts it back. Nothing here
describes a real place. It is not one of the four houses the parity tests read.

```json house3d:geometry
{
 "units": "m",
 "axes": "x along the street (east), z away from the street (south), y up",
 "ceiling": 2.6,
 "levels": [0],
 "roofs": {
  "main": { "kind": "gable", "ridge": "x", "rects": [[-0.5, -0.5, 8.5, 6.5]], "eave_y": 2.8, "pitch_deg": 30, "thick": 0.25 }
 },
 "walls": [
  { "a": [0, 0], "b": [8, 0], "t": 0.4, "top": "main", "openings": [
   { "kind": "window", "c": 2.0, "w": 1.2, "h": 1.3, "sill": 0.9 },
   { "kind": "door", "c": 5.5, "w": 1.0, "h": 2.1 }
  ] },
  { "a": [8, 0], "b": [8, 6], "t": 0.4, "top": "main", "openings": [
   { "kind": "window", "c": 3.0, "w": 1.2, "h": 1.3, "sill": 0.9 }
  ] },
  { "a": [8, 6], "b": [0, 6], "t": 0.4, "top": "main", "openings": [
   { "kind": "glassdoor", "c": 4.0, "w": 2.4, "h": 2.3 }
  ] },
  { "a": [0, 6], "b": [0, 0], "t": 0.4, "top": "main" }
 ],
 "furniture": [
  { "what": "table", "kind": "table", "rect": [3.0, 2.5, 4.6, 3.5], "y": [0, 0.75] }
 ],
 "site": {
  "lot": [[-4, -4], [14, -4], [14, 14], [-4, 14]]
 }
}
```

```json house3d:rooms
{
 "rooms": [
  { "id": "r1", "no": "01", "name": "Tuba", "rects": [[0.2, 0.2, 7.8, 5.8]] }
 ]
}
```

```json house3d:private
{
 "room_names": {},
 "devices": [],
 "future": {
  "as_of": "2026-01-15",
  "items": [
   {"id": "pv", "kind": "pv", "name": "Päikesejaam", "roof": "main", "pos": [4.013, 4.513], "size": [6.1, 2.5], "rot": 0, "kwp": 4.4, "panels": 10, "facts": []},
   {"id": "tub", "kind": "tub", "name": "Kümblustünn", "shape": "octagon", "pos": [10.013, 9.013], "size": [2, 2], "rot": 90,
    "deck": {"size": [3.3, 3.3], "offset": [0, 0]}, "screens": ["e"], "walks": [[-4.55, -0.55, -1.65, 0.55]], "walk_leds": [0], "facts": []},
   {"id": "greenhouse", "kind": "greenhouse", "name": "Kasvuhoone", "pos": [-1.513, 10.013], "size": [2, 3], "rot": 0, "facts": []},
   {"id": "woodstore", "kind": "woodstore", "name": "Puukuur", "pos": [-2.013, 3.013], "size": [2, 0.75], "rot": 90, "facts": []},
   {"id": "festoon", "kind": "festoon", "name": "Valguskett", "pos": [3.013, 8.013],
    "path": [[0, 2.5, 0], [4.5, 2.5, 0.5], [4.5, 2.5, 4.5]], "posts": [[0, 0, 2.55], [4.5, 0.5, 2.55], [4.5, 4.5, 2.55]], "facts": []}
  ]
 }
}
```

```json house3d:showcase
{
 "showcase": { "title": "Test house", "intro": "Made up.", "rooms": {}, "features": [] }
}
```

```json house3d:surroundings
{
 "surroundings": {
  "source": "Test house, not ETAK, 2026-01-01",
  "buildings": [
   { "outline": [[13.137, 1.137], [24.137, 1.137], [24.137, 9.137], [13.137, 9.137]], "height": 6.1 },
   { "outline": [[-23.137, -19.137], [-13.137, -19.137], [-13.137, -11.137], [-18.137, -11.137], [-18.137, -7.137], [-23.137, -7.137]], "height": 4.3 }
  ],
  "roads": []
 }
}
```
