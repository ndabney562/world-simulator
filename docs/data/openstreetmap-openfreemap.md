# OpenStreetMap vector tiles (OpenMapTiles schema, served by OpenFreeMap)

| Field | Value |
|---|---|
| Publisher | OpenStreetMap contributors (data); OpenMapTiles (tile schema); OpenFreeMap (free tile hosting) |
| Dataset | TileJSON <https://tiles.openfreemap.org/planet>, whose `tiles` URL names the current planet build; zoom 14 Mapbox Vector Tiles, OpenMapTiles schema <https://openmaptiles.org/schema/> |
| Licence | Data: Open Database License (ODbL) 1.0, <https://www.openstreetmap.org/copyright>. Schema: OpenMapTiles, CC-BY 4.0. OpenFreeMap: free, no key, no registration |
| Attribution (credits text) | On screen whenever map data is drawn: "© OpenStreetMap contributors · © OpenMapTiles · OpenFreeMap". In Credits: "Streets, buildings, water and parks: © OpenStreetMap contributors, ODbL (openstreetmap.org/copyright), as vector tiles © OpenMapTiles, served by OpenFreeMap." |
| Version | Live: the app reads the TileJSON each run and uses the planet build it names (2026-12-21: `20261214_190122_pt`). Tiles are cached on the device in `user://osm` and kept; refreshing them for a newer build is issue #305 |
| Account or key | None. Requests carry a generic User-Agent and no personal data; one tile at a time, only near the city scale (L 4.6 and below) |

## Fields used

Layers `building` (outline, `render_height`, `render_min_height`, `hide_3d`), `transportation` (`class`, `brunnel`; tunnels skipped), `water`, `park`, and `landcover` (`grass`, `wood`). Geometry is decoded in [`apps/godot/scripts/osm_tiles.gd`](../../apps/godot/scripts/osm_tiles.gd) to ground metres.

## Accuracy

Building heights are missing for most buildings outside big cities; those get a height from the local building style. Zoom 14 tiles simplify outlines to about a metre. Coverage follows OpenStreetMap mapping, which is thin in some places.

## Extracts

[`apps/godot/tests/fixtures/osm_14_4822_6165.pbf`](../../apps/godot/tests/fixtures/osm_14_4822_6165.pbf): the zoom 14 tile over Bay Ridge, Brooklyn (x 4822, y 6165), planet build `20261214_190122_pt`, retrieved 2026-12-21, used unchanged by `tests/test_osm.gd`.
