# World Simulator: Godot slice

Started 2026-12-20 on Noah's yes to Asks 2026-12-20 #11: rebuild in Godot + Blender as one deep slice
(Planet, Street, Cell, one unbroken zoom, one outbreak visible at every level). Web work is paused.
The only quality gate is Noah's rating on his iPhone (8/10 before anything is added).

## Run

- Import once: `godot --headless --path apps/godot --import`
- Play: `godot --path apps/godot` (wheel or pinch zooms, drag turns; tap "Start outbreak")
- Frames: `godot --path apps/godot -- --shots=7.0,5.2,3.4,1.0 --out=<dir>` (one PNG per zoom value; run windowed)
- Demo and frame times: `godot --path apps/godot -- --demo` (4 s on the Earth, outbreak starts at 2 s and spreads over 30 s,
  50 s zoom with a pause at each level (`DEMO_KEYS`), 3 s hold; prints median, p95, max and slow frames by L)
- Recording: `godot --path apps/godot --write-movie zoom.avi --fixed-fps 60 -- --demo`, then
  `ffmpeg -i zoom.avi -c:v libx264 -pix_fmt yuv420p -crf 20 zoom.mp4`
- Other flags: `--outbreak=<0..1>` (start already spread), `--L=<value>` (start zoom), `--nohud`,
  `--bench` (hold L for 300 frames and print frame times), `--hide=<node class or name>` (drop parts, to find costs)

## How the zoom works

One number, `L` = log10 of the view height in metres at the focus (7.6 whole Earth, -6.0 one virus).
The camera never moves away from the focus; each level is built around the same point in its own
unit and rescaled every frame (`scripts/zoom_rig.gd`, `scripts/zoom_level.gd`).
Local axes at the focus: +X south, +Y up, +Z west. `scripts/terrain.gd` holds one land and park
field (from the Earth texture's coast plus a Narrows channel) used by both the ground shaders and
building placement.

Levels: `planet_level` (1000 km units), `city_level` (10 m), `street_level` (1 m; the hand-built
72nd St block and person-b, whose right hand is the focus), `skin_level` (1 mm), `cell_level` (10 µm).

## The outbreak

One action (the HUD button, or `start_outbreak()` in `zoom_rig.gd`) starts `outbreak` (0 to 1 over 30 s).
Every level reads the same value: red towns spreading over the lit-cities map (planet), red blocks
and roofs (city), infected people with a red outline and droplet clouds (street), viruses on and
in the skin cells and infected cells turning red (cell). `scripts/hud.gd` names each level, gives
its scale, one caption line and the day and case count.

## State (2026-12-20)

Built: all five levels, the outbreak at every level, HUD, scripted demo.
Mac (M1 Pro, Metal, 590x1278 window): demo median 15.3 ms, p95 19.3 ms (60 fps with about 4% slow
frames, mostly the whole Earth and the end of the cell level).

Fixed since the first pass: blurry mid-zoom Earth (crisp coast and towns), patch edges and lakes,
rowhouses as fences (face winding), wall then blank frame (person on the far sidewalk, steep pitch,
near-side buildings hidden below L 1.75, city plate moved under the street), focus on a pocket
(now the back of person-b's hand).

Open:

1. Not yet run on Noah's iPhone 16 Pro (the only quality gate; 8/10 before anything is added).
2. L -3.0 to -4.2: some stair-stepping on the surface cells' edges (screen-space normals).
3. Skin creases at L -1.5 read a little like a regular grid.
4. Not linked to the Rust core yet: the outbreak is a presentation curve, not `ws-sim` output.
5. `GeometryInstance3D.transparency` is ignored by the Mobile renderer, so the street, crowd and person stay opaque until their level hides (a clean cut on the recording). A material fade would make it a true cross-fade.
6. Touch: one finger orbits, two fingers pinch to zoom (tested in code only; first device run is the iPhone gate).
