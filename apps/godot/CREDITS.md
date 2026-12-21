# Credits: Godot slice

Third-party assets bundled in `apps/godot/assets/`. The same text ships in the app behind the HUD's **Credits** button (`scripts/hud.gd`, `CREDITS`).

| Files | Source | Licence | Changes |
|---|---|---|---|
| `assets/earth/earth-day.jpg`, `earth-night.jpg`, `earth-clouds.jpg`, `sky-milky-way.jpg` | [Solar System Scope textures](https://www.solarsystemscope.com/textures/), based on NASA data | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | Resized and re-encoded; recoloured in the planet shader |
| `assets/people/*.glb` and their images | Derived from [HSRD-100](https://huggingface.co/datasets/digitalrealitylab/HSRD-100) scans by Digital Reality Lab ([humanscanrepository.com](https://humanscanrepository.com/)) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | Converted and reduced for the app |
| `assets/people/female-adult-01/03/05.glb`, `male-adult-01/03.glb` (the walkers on 72nd St and the rigged people at the focus) | [Microsoft Rocketbox](https://github.com/microsoft/Microsoft-Rocketbox) avatar library (`Assets/Avatars/Adults`) | [MIT](https://github.com/microsoft/Microsoft-Rocketbox/blob/master/LICENSE) | Converted from FBX in Blender: textures reduced (1024 px colour, 512 px normal and hair maps), materials rebuilt; animated with a procedural walk in `street_level.gd` |
| `assets/textures/*.jpg`, `leaf001_cluster.png` (building brick, stucco and roof surfaces; road asphalt and sidewalk concrete; tree bark and leaves) | [ambientCG](https://ambientcg.com/) (Bricks097, Bricks060, Plaster001, Concrete034, Asphalt031, Bark012, Leaf001) | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | 1K maps; tinted to each block's style colour in `building.gdshader`; plaster also on the street's brownstone fronts and trim (`street_level.gd`); `leaf001_cluster.png` is Leaf001 scattered into one leaf-cluster cut-out for tree crowns |

Original code and the procedural city, skin and cell art are Noah's (MIT, see `LICENSE`).
