# World Simulator: Godot slice

Started 2026-12-20 on Noah's yes to Asks 2026-12-20 #11: rebuild in Godot + Blender as one deep slice
(Planet, Street, Cell, one unbroken zoom, one outbreak visible at every level). Web work is paused.
The only quality gate is Noah's rating on his iPhone (8/10 before anything is added).

## Run

- Import once: `godot --headless --path apps/godot --import`
- Play: `godot --path apps/godot` (tap "Start outbreak"). Controls, touch first:
  - one finger drags the ground with it where the scale can be travelled (region, city, skin, cells),
    walks along the road at street scale (L 0.6 to 1.8, up to 250 m either way of the person; zooming in
    to them or out to the city walks back), and turns the view elsewhere (whole Earth, body);
  - two fingers pinch to zoom at the point between them, and twist to turn the view;
  - mouse: left drag as one finger, right drag turns, wheel zooms at the cursor.
- Test: `godot --headless --path apps/godot -s tests/test_travel.gd` (exit 0 = pass: units from gigaparsecs to the
  Planck length, the ladder has no gaps, L survives both ends, drag and zoom-at-point move the focus the right way,
  reach limits hold, every city block and every cell is the same from any build centre, the start point is its
  own street anchor, titles follow the focus)
- Map data test: `godot --headless --path apps/godot -s tests/test_osm.gd` (a real OpenStreetMap tile of Bay Ridge
  as a fixture, no network: decoding, the ground image, a city build from it, the street on a real street, titles)
- Street test: `godot --headless --path apps/godot -s tests/test_street_net.gd` (kerbs, parked cars, lamps, markings,
  people on the pavement, walking whole blocks and never through the person in view)
- Shops and crowd test: `godot --headless --path apps/godot -s tests/test_shops_and_crowd.gd` (no shop repeats a near neighbour's
  sign, no double of the person in view near them)
- Frames: `godot --path apps/godot -- --shots=7.0,5.2,3.4,1.0 --out=<dir>` (one PNG per zoom value; run windowed)
- Demo and frame times: `godot --path apps/godot -- --demo` (about 103 s: outbreak at 1.5 s, a pause at every power of ten
  (`DEMO_KEYS`), masks switched on at the street, the vaccine at the virus, then back out to the Earth; `DEMO_ACTS`;
  prints median, p95, max and slow frames by L)
- Full tour: `-- --tour` instead of `--demo` (about 2 minutes, every scale from the cosmic web to the Planck length,
  a hold at each, outbreak, masks and vaccine switched on along the way; `TOUR_STOPS`)
- One dive from the globe to a place and back: `-- --globe=36.1,-112.1 --dive=3.1` (prints frame times).
- `--no-earth` shows the painted ground instead of the satellite photos; tiles are cached in `user://earth`.
- Recording: `godot --path apps/godot --write-movie zoom.avi --fixed-fps 60 -- --demo`, then
  `ffmpeg -i zoom.avi -c:v libx264 -pix_fmt yuv420p -crf 20 zoom.mp4`
- Other flags: `--focus=<r0..r10>` (always this person at the focus; otherwise each place picks one), `--outbreak=<0..1>` (start already spread), `--masks`, `--vax` (interventions already on), `--L=<value>` (start zoom),
  `--world=<east>,<north>` (metres from the start point), `--micro=<y>,<z>` (metres along the skin), `--yaw=<radians>`, `--nohud`,
  `--bench` (hold L for 300 frames and print frame times), `--hide=<node class or name>` (drop parts, to find costs)

## iPhone build

`export_presets.cfg` holds a placeholder team ID; pass the real one to Xcode, never commit it.

- `godot --headless --path . --import`, then `godot --headless --path . --export-release iOS export/ios/WorldSimulator.xcodeproj`
- `xcodebuild -project export/ios/WorldSimulator.xcodeproj -scheme WorldSimulator -configuration Release -destination 'generic/platform=iOS' -derivedDataPath export/dd -allowProvisioningUpdates DEVELOPMENT_TEAM=<team id> CODE_SIGN_STYLE=Automatic CODE_SIGN_IDENTITY="Apple Development" PROVISIONING_PROFILE_SPECIFIER= build`
- Install with `xcrun devicectl device install app --device <id> <app>`. No Simulator: the Godot 4.8 simulator library does not link.
- Frame times: launch with `-- -- --demo`; `Documents/frames.txt` in the app container holds the summary (iOS ignores `quit()`).

## How the zoom works

One number, `L` = log10 of the view height in metres at the focus (26 the cosmic web, 7.6 whole Earth, -6.0 one virus, -11 inside one carbon atom).
The camera never moves away from the focus; each level is built around the same point in its own
unit and rescaled every frame (`scripts/zoom_rig.gd`, `scripts/zoom_level.gd`).
Local axes at the focus: +X south, +Y up, +Z west. `scripts/terrain.gd` holds one land and park
field used by both the ground shaders and building placement. Its coasts are real:
`data/land.json` holds the Natural Earth 1:10m land and lake outlines clipped to 1-degree tiles
(all-land tiles listed apart), built by `scripts/build_godot_land.py` in the repo root. Each field
fills the outlines (land, minus lakes) and takes a signed distance to the shore, exact within a few
cells of it, so straits like the Bosporus, the Venice lagoon, the Bergen fjords and the Great Lakes
are water. The map projection is anchored where a globe jump lands (`Terrain.proj`) and kept by
every re-centre, so shores keep their ground places while you pan.

Real ground (`earth_level.gd`, `earth_tiles.gd`, `earth_tile.gdshader`, ADR 0054): from L 6.75 to the street
the view is satellite photos on surveyed heights, streamed as a quadtree. A coarser tile stays until its four
finer ones are in, then they cross-fade. Everything `terrain.gd` paints is now the offline fallback; its land,
park and town fields still place streets and cars.

Travel (`zoom_rig.gd`): the focus is two 64-bit pairs, metres east/north of the start point (world frame:
planet, city, street) and metres along the skin (micro frame: skin, cells). Each level slides under the fixed
camera by that offset (`ZoomLevel.frame`); the skin slides its pattern instead (`offset_mm`), so the skin is
unbounded. Content streams in round the focus (step 2): the city (`city_level.gd`) seeds every block by its
grid index and rebuilds 1.5 km round the street anchor on a worker thread as you travel, and the hand-built
street with its person moves to that anchor, the nearest street on land (`anchor_for`), so zooming in anywhere
lands on a real street; the cell lattice (`cell_level.gd`) seeds every cell by its lattice index and rebuilds
round the focus, a focus cell sits under it, and the cell shader clears the line of sight. Anywhere on
Earth: the terrain field (`terrain.gd`, 100 km) is built round `focus_lat`/`focus_lon` on a worker thread.
One finger on the globe (above L 4.6) turns it under the finger and zooming in at a point turns that point
toward the focus (`globe_lat_lon`, an exact ray-sphere pick); the view waits above the city (L 4.8) for the
new field. Region travel re-centres the field a whole number of blocks along once the focus is 20 km out
(`_pump_terrain`); noise and block seeds are keyed to the offset from home, so the ground carries on without
a seam. Towns are where the Earth is lit at night (`earth-night.jpg`, the field's blue channel); elsewhere
the ground is fields coloured from the day texture, country roads and woodlots, with no buildings, and the
street scale is only in towns. The Bay Ridge shaping (the Narrows, the modelled street) applies within
45 km of home. Real places (`osm_tiles.gd`): once the city scale is near (L 4.6 and below) the OpenStreetMap
vector tiles round the focus are fetched from OpenFreeMap (zoom 14, OpenMapTiles schema), kept in
`user://osm` and decoded on a worker; when every tile a build needs is in, the city is rebuilt from them:
real building outlines (with courtyards) at their mapped heights, real streets, parks and water painted on
the ground (`g_osm`), trees along streets and in parks, cars on the roads. Offline, or until the tiles come
in, the generated city stands. The modelled block's own row houses and shops show only at home
(`Terrain.at_home`); anywhere else the street keeps its road, sidewalks, lamps and trees and is moved onto
the nearest real street running roughly east-west. The credit (© OpenStreetMap contributors, ODbL) is on
screen whenever map data is drawn and in Credits. Headless runs and `--no-osm` fetch nothing. Titles name the nearest place (`places.gd`, `data/places.json` from Natural Earth via
`scripts/build_godot_places.py`). The outbreak stays where it started (`ob_lat`/`ob_lon`): the globe,
ground and roofs measure its front from there, and the street, body and cells show it only when their
street is inside it (`outbreak_local`). Reach (`world_reach`): 40 km round the field's centre above L 3.0, then
closing in on the street anchor; 10 cm of skin and of tissue. Titles name the modelled place only where the view is on it. `scripts/scales.gd` holds the whole ladder (L +26 to the
Planck length, -34.8) and readable units for all of it; every scale is now built, so the zoom runs the whole way.

Levels: `space_level` (everything above Earth: places each part in metres round a centre that moves
from Earth to the Sun to the Milky Way's middle as you zoom out), `planet_level` (1000 km units), `city_level` (10 m), `street_level` (1 m; the hand-built
street people and the one person at the focus, whose right hand it goes into), `skin_level` (1 mm), `cell_level` (10 µm), `molecule_level` and `subatomic_level` (the nucleus to the Planck length: parts placed in metres round the focus).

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

## Every scale: the plan (Noah, 2026-12-20)

Noah's five requirements apply at every scale: something real on screen, finished and equal detail
everywhere the player can go, movement, free traversal, and interventions with a visible effect (or a
stated reason there is none). One row per scale, L = log10 of the view height in metres.

| Scale (L) | On screen | How you move | What moves | Interventions (outbreak, vaccine, masks) | State |
|---|---|---|---|---|---|
| Cosmic web (26 to 23) | Galaxies along filaments and knots round voids, seeded, out to the edge of the view at L 26; the Virgo Cluster at its real direction and distance; the Milky Way labelled | Drag orbits the view; pinch zooms (centred) | Galaxies drift along the threads | None visible: the caption says masks and vaccines act on people and nothing changes at this scale | Built (step 4). Generated apart from Virgo; no flying to a chosen galaxy |
| Galaxy (22 to 19) | The Milky Way (bar, bulge, four arms, real orientation, the Sun 26,000 ly out and marked); the Local Group: Andromeda, Triangulum and the Magellanic Clouds at their real directions and distances, dwarf galaxies | Drag orbits the view; pinch zooms (centred). The Local Group turns so Andromeda and the Milky Way share the tall screen | The disc turns slowly, stars twinkle | None visible (same caption) | Built (step 4). Arms and star positions generated; no dust lanes or pulsar; no flying to a chosen star |
| Stellar neighbourhood (18 to 14) | 33 named stars at catalogue directions, distances and colours (Proxima to Deneb), the brightest labelled; a generated star field out to 1,500 ly; the Oort cloud round the Sun | Drag orbits the view; pinch zooms (centred) | Stars twinkle | None visible (same caption) | Built (step 4). No nebulae, proper motion or tap-to-travel |
| Solar system (13 to 9) | The Sun (granulation, glow) where the globe's sunlight comes from; the eight planets at their places for 2026-12-21 (mean longitudes, circular orbits) with orbit lines, phases and Saturn's rings; the Moon at its mean longitude; asteroid and Kuiper belts. Dots are enlarged and say so | Drag orbits the view; pinch zooms (centred) | Planets and the Moon go round, faster the further out you are; the Sun churns | None visible from here (same caption) | Built (step 4). Circular orbits; no comets, spin or tap-to-travel |
| Planet (9 to 6.4) | Earth with clouds, night lights, atmosphere | Drag turns the globe; tap anywhere to set where the zoom goes | Clouds, day/night | Red glow where it has spread; blue protected places; the front stops or shrinks with R | Built; drag turns the globe under the finger and zoom goes where you touch, anywhere on Earth (step 2) |
| Region (6.4 to 3.9) | Coasts, towns and cities from the Earth map, anywhere on land | Pan across the map; content streams in around you | Clouds' shadows, traffic glow at night | Red towns, blue protected towns, front speed from R | Built anywhere on Earth; the 100 km field rebuilds round you as you travel, towns where the Earth is lit at night, fields elsewhere (step 2). Coasts are the real Natural Earth 1:10m outlines (straits, lagoons and fjords about 200 m and wider); rivers are not drawn yet (Paris has no Seine) |
| City (3.9 to 2.4) | Blocks, buildings, parks, roads, generated per block for any city | Pan and fly over the city | Traffic, roof lights | Red roofs (someone sick inside), blue roofs (protected) | Built; streams in round you anywhere on Earth, every block seeded by its index from home. Town buildings follow the local style of where you are (`scripts/building_style.gd`: brick row houses in the north-east US, stucco in the west, terracotta Mediterranean, stone European blocks, painted Nordic wood, East Asian towers, desert, tropical and concrete), with the style's roof colour; countryside has fields, trees and farmsteads (a house and a barn on some blocks). Street layouts are the same grid everywhere |
| Street (2.4 to -0.3) | Any block: buildings, shops, trees, cars, people | Walk or fly along any street and around the block | Cars, walkers, coughs | Red and green outlines, masks, people stepping apart, weaker coughs | One hand-built block (a Brooklyn street, whatever the local style round it), which moves to the nearest town street wherever you zoom in (step 2); none in the countryside. Walking along the road is built (250 m either way; trees and houses between you and the street step aside), but the walked stretch is plainer than the hand-built block: generated houses with doors, sills and shop fronts in the shader, street trees and cars, no people, no lane markings, and you cannot turn a corner yet |
| Body (-0.3 to -2.6) | One person, chosen by tapping; her hand and arm | Orbit the person; travel along the skin | Breathing, pulse | Mask on her face; green outline when vaccinated | One person, fixed point |
| Skin (-2.6 to -4.6) | Furrows, hairs, pores, flaking skin cells | Pan over the skin in any direction (unbounded) | Pulse, virus specks landing | Fewer specks with masks | Built; pan over 10 cm of skin, pattern unbounded (step 1) |
| Cell (-4.6 to -6.5) | Living skin cells with nuclei, viruses in the gaps | Pan through the tissue in any direction | Cells drifting and dividing, a virus docking | Infected cells red; antibodies bind viruses; fewer viruses with masks | Built; travel 10 cm through the tissue, cells streamed and seeded by lattice index (step 2) |
| Molecular (-6.5 to -8.5) | The cell membrane (lipid heads 0.8 nm apart, rafts, other proteins), the cell's receptor protein, and in an outbreak a virus coming down onto it: envelope, spike proteins, the spike tip | Drag slides the membrane under you (500 nm round the receptor at 100 nm, narrowing to the 6 nm patch of atoms); no orbit yet | Spikes flexing, the virus arriving, the spike tip gripping | Outbreak: a virus comes down and a spike grips the receptor. Vaccine: Y-shaped antibodies cover the spikes and hold the tip 1.3 nm off. Masks: no change, stated (they stop droplets, a million times bigger) | Built (`scripts/molecule_level.gd`, step 3); no drug molecule |
| Atomic (-8.5 to -11) | Atoms of the receptor's top and the spike tip in CPK colours, water molecules, hydrogen bonds as yellow dashes; below 1 nm one carbon atom's electron cloud (Slater orbitals, brighter where an electron is likelier), the inner shell once you are inside it | Drag across the 6 nm patch down to 1 nm; below that the view is fixed on one atom | Thermal jiggle, water jostling, bonds flickering | Outbreak: hydrogen bonds hold the tip on the receptor. Vaccine: the antibody (gold carbons) holds the tip; no bonds reach the receptor. Masks: no change, stated. One atom: none, stated ("nothing they do changes one atom") | Built (step 3); the atoms are a stand-in surface, not a solved protein structure |
| Nucleus (-11 to -14.5) | The focus carbon atom's nucleus: first a bright point inside the inner electrons, then six protons (red) and six neutrons (blue) packed round a centre proton. The packing is a sketch: a real nucleus has no fixed arrangement | Zoom only, centred on the nucleus (the atom above has no pan below 1 nm either) | Nucleons jostling, faint quark lumps moving inside each | None: masks and vaccines act on whole viruses and nothing they do reaches inside an atom (stated in the caption) | Built (step 5). No orbit or pan to neighbouring nuclei |
| Proton (-14.5 to -18) | The centre proton seen from inside (a faint rim): two up quarks and a down quark, labelled, joined to a junction by gluon strings, quark-antiquark pairs flashing in and out; then one quark alone at the focus | Zoom only, centred | Quarks wander, strings flicker, sea quarks pop in and out | None (same caption) | Built (step 5). Strings are drawn thin (a real flux tube is about as wide as the proton); quark colours are the colour-charge labels, not colours; quarks drawn as glowing points because no size has been measured |
| Below 10^-18 m (-18 to -34.8) | The quark stays a point down to 10^-19 m (the smallest size probed), then nothing: an empty stretch labelled "nothing observed here" down to 10^-32.6 m, then a churning foam marked THEORETICAL down to the Planck length (Noah chose this, 2026-12-20) | Zoom only, with the scale ladder counting | The theoretical foam churns, its cells growing as you near the Planck length | None (stated) | Built (step 5) |

How the zoom covers all of it: L stays a 64-bit float from +26 to -34.8 (checked: pow and log round-trip
at both ends), and each level keeps its own unit, so the per-level node scale stays within float32. Travel
positions are 64-bit floats in GDScript and become an integer chunk plus a local offset when content streams
(step 2), because `Vector3` is 32-bit and loses
millimetres beyond about 1,000 units. Content away from the start point is generated per chunk from
seeded hashes (Tier 1 determinism) at the same detail as the start, and zooming goes to wherever the
player is looking.

Build order: (1) rig over the full range, movable focus, pan, zoom at the touched point, HUD units from
gigaparsecs to the Planck length; (2) traversal and streamed content for the built scales; (3) molecular
and atomic; (4) solar system, stellar neighbourhood, galaxy, cosmic web; (5) nucleus, proton, below
10^-18 m. Recordings show only finished scales and name the ones not built yet.

## State (2026-12-20)

Built: all five levels, the outbreak at every level, HUD, scripted demo.
Mac (M1 Pro, Metal, 590x1278 window): demo median 15.3 ms, p95 19.3 ms (60 fps with about 4% slow
frames, mostly the whole Earth and the end of the cell level).

Fixed since the first pass: blurry mid-zoom Earth (crisp coast and towns), patch edges and lakes,
rowhouses as fences (face winding), wall then blank frame (person on the far sidewalk, steep pitch,
near-side buildings hidden below L 1.75, city plate moved under the street), focus on a pocket
(now the back of the focus person's hand).

Open:

1. Not yet run on Noah's iPhone 16 Pro (the only quality gate; 8/10 before anything is added).
2. Skin: now a warped polygon net with surface-space normals (the grid look and the stair-stepping are gone); the hand at L -0.6 to -1.2 still looks soft next to the skin close-ups.
3. Hills under a mapped town are levelled, and mapped buildings are plain blocks with a window grid (the Eiffel Tower is a stepped block).
4. Not linked to the Rust core yet: the outbreak is a presentation curve, not `ws-sim` output.
5. Fades now use alpha-hash material copies (`set_tree_alpha` in `zoom_level.gd`), since the Mobile renderer ignores `GeometryInstance3D.transparency`; dithered, so they can shimmer on the phone.
6. Touch: one finger travels or turns, two fingers pinch at a point and twist (tested headless and with the mouse; first device run is the iPhone gate).
