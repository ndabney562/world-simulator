# Credits: Godot slice

Third-party assets bundled in `apps/godot/assets/`. The same text ships in the app behind the HUD's **Credits** button (`scripts/hud.gd`, `CREDITS`).

| Files | Source | Licence | Changes |
|---|---|---|---|
| `assets/earth/earth-day.jpg`, `earth-night.jpg`, `earth-clouds.jpg`, `sky-milky-way.jpg` | [Solar System Scope textures](https://www.solarsystemscope.com/textures/), based on NASA data | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | Resized and re-encoded; recoloured in the planet shader |
| `assets/people/female-adult-01/03/05/08/15/17.glb`, `male-adult-01/03/04/12/17.glb` (everyone on the streets) | [Microsoft Rocketbox](https://github.com/microsoft/Microsoft-Rocketbox) avatar library (`Assets/Avatars/Adults`) | [MIT](https://github.com/microsoft/Microsoft-Rocketbox/blob/master/LICENSE) | Converted from FBX in Blender: textures reduced (1024 px colour, 512 px normal and hair maps), materials rebuilt; animated with the library's own motion clips (`scripts/build_godot_people.py`, `scripts/motion.gd`) |
| `assets/textures/*.jpg`, `leaf001_cluster.png` (building brick, stucco and roof surfaces; road asphalt and sidewalk concrete; tree bark and leaves) | [ambientCG](https://ambientcg.com/) (Bricks097, Bricks060, Plaster001, Concrete034, Asphalt031, Bark012, Leaf001) | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | 1K maps; tinted to each block's style colour in `building.gdshader`; plaster also on the street's brownstone fronts and trim (`street_level.gd`); `leaf001_cluster.png` is Leaf001 scattered into one leaf-cluster cut-out for tree crowns |
| `assets/textures/ground_detail.png` (close-up ground) | [ambientCG](https://ambientcg.com/) (Rock030, Grass004, Ground037) | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | Brightness only, 512 px, one per channel |

Streamed while playing and kept in a capped cache on the device (`scripts/earth_tiles.gd`), not bundled:

| Data | Source | Licence |
|---|---|---|
| Satellite photos, whole world, about 10 m a pixel | [EOxCloudless 2016](https://cloudless.eox.at) by EOX IT Services GmbH (contains modified Copernicus Sentinel data 2016 & 2017) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/); the 2018 and later years are non-commercial and are not used |
| Aerial photos, USA, about 2 m a pixel | USDA, [USGS The National Map: Orthoimagery](https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer) | U.S. public domain |
| Ground heights, whole world | [Terrain Tiles on AWS](https://registry.opendata.aws/terrain-tiles/) | Open data; [attribution list](https://github.com/tilezen/joerd/blob/master/docs/attribution.md) |

Original code and the procedural city, skin and cell art are Noah's (MIT, see `LICENSE`).

## Streets and crowd (2026-12-21)

- `assets/textures/road_asphalt_*`, `pavement_slabs_*`: Poly Haven [asphalt_02](https://polyhaven.com/a/asphalt_02) and [concrete_pavement](https://polyhaven.com/a/concrete_pavement), CC0, resized to 1024 px.
- `assets/kit/` (window bays, doors, cornices, fire escapes, air conditioners, street furniture, trees): Poly Haven [modular_urban_apartments_facade](https://polyhaven.com/a/modular_urban_apartments_facade), [modular_fire_escape](https://polyhaven.com/a/modular_fire_escape), [exterior_aircon_unit](https://polyhaven.com/a/exterior_aircon_unit), [fire_hydrant](https://polyhaven.com/a/fire_hydrant), [metal_trash_can](https://polyhaven.com/a/metal_trash_can), [trashbag](https://polyhaven.com/a/trashbag), [utility_box_01](https://polyhaven.com/a/utility_box_01), [tree_small_02](https://polyhaven.com/a/tree_small_02), CC0, cut into parts and thinned by `scripts/build_godot_street_kit.py`, pictures resized by `scripts/shrink_kit_textures.py`. `car.glb` and `car-far.glb` are our own (`scripts/build_godot_car.py`).
- `assets/crowd/`: the same eleven Microsoft Rocketbox avatars and the library's own motion clips (walking, standing, turning, stopping, talking, looking about, coughing), MIT licence, reduced and turned into motion data by `scripts/build_godot_motion.py` and `scripts/pack_godot_motion.gd`.
- `assets/molecules/`: our own, made by `scripts/build_godot_proteins.py` and `scripts/pack_godot_cell_noise.gd`.
- `icon.png`: the app icon, a crop of `assets/earth/earth-day.jpg` (same credit and licence).
