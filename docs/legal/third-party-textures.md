# Third-party textures

The web prototype's globe and space views (graphics bar, ADR 0049 item 6) use these image textures, stored in `web/prototype/textures/` and loaded only when their view is first shown.

| Files | Source | Licence |
|---|---|---|
| `earth-day.jpg`, `earth-night.jpg`, `earth-clouds.jpg`, `sky-milky-way.jpg`, `sun.jpg`, `mercury.jpg`, `venus.jpg`, `mars.jpg`, `jupiter.jpg`, `saturn.jpg`, `saturn-ring.png`, `uranus.jpg`, `neptune.jpg`, `moon.jpg` | [Solar System Scope textures](https://www.solarsystemscope.com/textures/), based on NASA mission data | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |

Changes: resized (4096 px wide for Earth and the sky, 1024 px for planets, 512 px for the Sun) and re-encoded as JPEG to keep the download small. The attribution ("Earth and planet textures: Solar System Scope, CC BY 4.0") is listed in the in-app Data attribution panel, beside the map data credits.

Checked 2026-12-14: the Solar System Scope textures page states the files are distributed under CC BY 4.0. NASA's own Black Marble and Blue Marble files (public domain) were the first choice but their host returned errors on that date.

The Godot slice (ADR 0053) bundles the Earth and sky textures and HSRD-100-derived people; its notice is [apps/godot/CREDITS.md](../../apps/godot/CREDITS.md), shown in the app behind the HUD Credits button.
