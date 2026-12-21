# World Simulator: Godot slice

Started 2026-12-20 on Noah's yes to Asks 2026-12-20 #11: rebuild in Godot + Blender as one deep slice
(Planet, Street, Cell, one unbroken zoom, one outbreak visible at every level). Web work is paused.
The only quality gate is Noah's rating on his iPhone (8/10 before anything is added).

## Run

- Import once: `godot --headless --path apps/godot --import`
- Play: `godot --path apps/godot` (wheel or pinch zooms, drag turns; tap "Start outbreak")
- Frames: `godot --path apps/godot -- --shots=7.0,5.2,3.4,1.0 --out=<dir>` (one PNG per zoom value; run windowed)
- Demo and frame times: `godot --path apps/godot -- --demo` (about 103 s: outbreak at 1.5 s, a pause at every power of ten
  (`DEMO_KEYS`), masks switched on at the street, the vaccine at the virus, then back out to the Earth; `DEMO_ACTS`;
  prints median, p95, max and slow frames by L)
- Recording: `godot --path apps/godot --write-movie zoom.avi --fixed-fps 60 -- --demo`, then
  `ffmpeg -i zoom.avi -c:v libx264 -pix_fmt yuv420p -crf 20 zoom.mp4`
- Other flags: `--outbreak=<0..1>` (start already spread), `--masks`, `--vax` (interventions already on), `--L=<value>` (start zoom), `--nohud`,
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

## Interventions

Two HUD toggles once the outbreak runs: **Vaccinate** and **Masks + distance** (`set_vaccine`, `set_masks`
in `zoom_rig.gd`; each eases in as `vax_k` / `mask_k`). They lower R (`r_now()`: 2.6 base, masks x0.55,
vaccine x0.38), and below R 1 the outbreak shrinks. Each level shows them: blue protected places and a
halted front (planet, city), masks, people stepping apart, weaker coughs and green vaccinated outlines
(street), fewer infected cells and Y-shaped antibodies binding the viruses, which then stop entering (cell).
The HUD has a scale ladder down the right edge and a familiar comparison under the view height.

## Movement

Planet: drifting clouds and day/night turning while the whole Earth is in view. City and street: traffic
(`car.gdshader`, positions from `TIME`) and four walkers with a procedural Bip01 walk. Body: breathing and a
pulse in the vein on the back of the hand. Cells: churning, drifting and one dividing cell in view.
Virus: the focus virus glides in, docks and slips into the cell every 8 s; free viruses drift.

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
2. Skin: now a warped polygon net with surface-space normals (the grid look and the stair-stepping are gone); the hand at L -0.6 to -1.2 still looks soft next to the skin close-ups.
3. Mid-zoom Earth (L 5-6): the town patches are flat blobs, and the protected-blue overlay reads as a map tint rather than a place.
4. Not linked to the Rust core yet: the outbreak is a presentation curve, not `ws-sim` output.
5. Fades now use alpha-hash material copies (`set_tree_alpha` in `zoom_level.gd`), since the Mobile renderer ignores `GeometryInstance3D.transparency`; dithered, so they can shimmer on the phone.
6. Touch: one finger orbits, two fingers pinch to zoom (tested in code only; first device run is the iPhone gate).
