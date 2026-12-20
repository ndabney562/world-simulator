# World Simulator: Godot slice

Started 2026-12-20 on Noah's yes to Asks 2026-12-20 #11: rebuild in Godot + Blender as one deep slice
(Planet, Street, Cell, one unbroken zoom, one outbreak visible at every level). Web work is paused.
The only quality gate is Noah's rating on his iPhone (8/10 before anything is added).

## Run

- Import once: `godot --headless --path apps/godot --import`
- Play: `godot --path apps/godot` (wheel or pinch zooms, drag turns)
- Frames: `godot --path apps/godot -- --shots=7.0,5.2,3.4,1.0 --out=<dir>` (one PNG per zoom value)
- Frame times: `godot --path apps/godot -- --demo` (46 s scripted zoom, prints median, p95, max)

## How the zoom works

One number, `L` = log10 of the view height in metres at the focus (7.72 planet, -5.25 cell).
The camera never moves away from the focus; each level is built around the same point in its own
unit and rescaled every frame (`scripts/zoom_rig.gd`, `scripts/zoom_level.gd`).
Local axes at the focus: +X south, +Y up, +Z west. `scripts/terrain.gd` holds one land and park
field used by both the ground shaders and building placement.

## State (2026-12-20)

Built: planet, city, street levels (first pass). Not built: skin, cell, the outbreak, the Rust core link.

Open problems seen in rendered frames:

1. L 6.3 to 5.6: Earth texture is a green blur; needs a sharper mid-zoom look.
2. L 5.2: the local patch shows straight edges and streaks. The patch reaches 95 km but the terrain
   mask covers only 50 km each way; fade the patch inside the mask and cut the number of lakes.
3. L 2.8 to 1.6: rowhouses read as thin white fences in large green yards; the hand-built street is a
   small pale island that does not match its surroundings.
4. L 1.0 to 0.4: a wall fills the view, then a blank frame. A building stands between camera and
   person; check the street rotation and the `STREET_RECT` hole in `scripts/city_level.gd`.
5. L -0.2: the focus lands on a jacket pocket. Use `assets/people/person-b.glb` (bare forearm) and
   re-measure the forearm point in `scripts/street_level.gd`.
6. Frame times not measured yet.
