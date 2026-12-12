#!/usr/bin/env python3
"""Build global RegionTile v1 JSON files from GeoJSON open-data extracts.

Supports both NYC PLUTO/Footprints GeoJSON and standard OSM/Overture GeoJSON,
using only the Python standard library.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
from pathlib import Path

PDEG = 1_000_000_000_000
FORMAT_VERSION = 1
REPO = Path(__file__).resolve().parent.parent
REGIONS_DIR = REPO / "data" / "regions"


def to_pdeg(deg: float) -> int:
    return int(round(deg * PDEG))


def infer_use(props: dict, units_res: int) -> str:
    use = props.get("use")
    if use in {"residential", "commercial", "mixed_use", "civic", "industrial", "other"}:
        return use
    bclass = str(props.get("bldgclass") or "")
    osm_bldg = str(props.get("building") or "").lower()
    if units_res > 0 and (bclass.startswith("S") or osm_bldg in {"mixed_use", "retail", "commercial"}):
        return "mixed_use"
    if units_res > 0 or osm_bldg in {"apartments", "residential", "house", "terrace", "detached"}:
        return "residential"
    if osm_bldg in {"school", "hospital", "civic", "public", "train_station"}:
        return "civic"
    if osm_bldg in {"industrial", "warehouse"}:
        return "industrial"
    if bclass or osm_bldg in {"commercial", "retail", "office"}:
        return "commercial"
    return "other"


def extract_ring(geometry: dict) -> list[list[int]]:
    gtype = geometry.get("type")
    coords = geometry.get("coordinates") or []
    if gtype == "Polygon" and coords:
        ring = coords[0]
    elif gtype == "MultiPolygon" and coords and coords[0]:
        ring = coords[0][0]
    else:
        raise ValueError(f"unsupported geometry type {gtype!r}")
    pts = [[to_pdeg(float(pt[0])), to_pdeg(float(pt[1]))] for pt in ring]
    if len(pts) < 3:
        raise ValueError("ring must have at least 3 vertices")
    if pts[0] != pts[-1]:
        pts.append(list(pts[0]))
    return pts


def geojson_to_region_tile(
    geojson_bytes: bytes,
    *,
    region_id: str,
    name: str,
    source: str,
    population_density_per_km2: int,
    origin_lon_lat: tuple[float, float] | None = None,
    road_nodes: list[dict] | None = None,
    road_edges: list[dict] | None = None,
) -> dict:
    fc = json.loads(geojson_bytes.decode("utf-8"))
    features = fc.get("features") or []
    if not features:
        raise ValueError("GeoJSON FeatureCollection contains no features")

    dataset_sha = hashlib.sha256(geojson_bytes).hexdigest()
    buildings = []
    south = west = 10**18
    north = east = -(10**18)

    for idx, feat in enumerate(features, 1):
        props = feat.get("properties") or {}
        ring = extract_ring(feat["geometry"])
        for lon_p, lat_p in ring:
            south = min(south, lat_p)
            north = max(north, lat_p)
            west = min(west, lon_p)
            east = max(east, lon_p)

        if "centroid_lon" in props and "centroid_lat" in props:
            centroid = [to_pdeg(float(props["centroid_lon"])), to_pdeg(float(props["centroid_lat"]))]
        else:
            verts = ring[:-1]
            centroid = [
                sum(v[0] for v in verts) // len(verts),
                sum(v[1] for v in verts) // len(verts),
            ]

        raw_id = props.get("bin") or props.get("source_id") or props.get("osm_id") or idx
        source_id = int(raw_id)
        units_res = int(props.get("unitsres") or props.get("residential_units") or 0)
        floors_val = float(props.get("numfloors") or props.get("building:levels") or props.get("floors") or 2)
        floors = max(1, int(round(floors_val)))
        height_m = float(props.get("height_roof_m") or props.get("height") or (floors * 3.5))
        height_mm = max(1000, int(round(height_m * 1000)))
        address = str(props.get("address") or props.get("addr:housenumber") or f"Building {source_id}")

        buildings.append(
            {
                "source_id": source_id,
                "address": address,
                "use": infer_use(props, units_res),
                "height_mm": height_mm,
                "floors": floors,
                "residential_units": max(0, units_res),
                "centroid": centroid,
                "footprint_ring": ring,
            }
        )

    if origin_lon_lat is not None:
        origin = [to_pdeg(origin_lon_lat[0]), to_pdeg(origin_lon_lat[1])]
    else:
        origin = [(west + east) // 2, (south + north) // 2]

    return {
        "format_version": FORMAT_VERSION,
        "metadata": {
            "id": region_id,
            "name": name,
            "origin": origin,
            "bbox_pdeg": [south, west, north, east],
            "source": source,
            "dataset_sha256": dataset_sha,
            "population_density_per_km2": int(population_density_per_km2),
        },
        "buildings": buildings,
        "road_nodes": road_nodes or [],
        "road_edges": road_edges or [],
    }


def _make_grid_geojson(
    *,
    origin_lat: float,
    origin_lon: float,
    cols: int,
    rows: int,
    street_prefix: str,
    base_id: int,
    units_pattern: list[int],
    floors_pattern: list[int],
    use_pattern: list[str],
) -> tuple[bytes, list[dict], list[dict]]:
    lat_per_m = 1.0 / 111_320.0
    lon_per_m = 1.0 / (111_320.0 * math.cos(math.radians(origin_lat)))
    features = []
    idx = 0
    for r in range(rows):
        for c in range(cols):
            cx = (c - (cols - 1) / 2.0) * 32.0
            cy = (r - (rows - 1) / 2.0) * 28.0
            hw = 10.0
            hd = 8.0
            ring = [
                [round(origin_lon + (cx - hw) * lon_per_m, 9), round(origin_lat + (cy - hd) * lat_per_m, 9)],
                [round(origin_lon + (cx + hw) * lon_per_m, 9), round(origin_lat + (cy - hd) * lat_per_m, 9)],
                [round(origin_lon + (cx + hw) * lon_per_m, 9), round(origin_lat + (cy + hd) * lat_per_m, 9)],
                [round(origin_lon + (cx - hw) * lon_per_m, 9), round(origin_lat + (cy + hd) * lat_per_m, 9)],
                [round(origin_lon + (cx - hw) * lon_per_m, 9), round(origin_lat + (cy - hd) * lat_per_m, 9)],
            ]
            floors = floors_pattern[idx % len(floors_pattern)]
            units = units_pattern[idx % len(units_pattern)]
            use = use_pattern[idx % len(use_pattern)]
            features.append(
                {
                    "type": "Feature",
                    "geometry": {"type": "Polygon", "coordinates": [ring]},
                    "properties": {
                        "osm_id": base_id + idx,
                        "address": f"{10 + idx * 2} {street_prefix}",
                        "use": use,
                        "floors": floors,
                        "height": round(floors * 3.4, 2),
                        "residential_units": units,
                        "centroid_lon": round(origin_lon + cx * lon_per_m, 9),
                        "centroid_lat": round(origin_lat + cy * lat_per_m, 9),
                    },
                }
            )
            idx += 1

    road_nodes = []
    road_edges = []
    node_id = 1
    grid_w = cols + 1
    for gy in range(rows + 1):
        for gx in range(cols + 1):
            x = (gx - cols / 2.0) * 32.0
            y = (gy - rows / 2.0) * 28.0
            road_nodes.append(
                {
                    "id": node_id,
                    "point": [
                        to_pdeg(origin_lon + x * lon_per_m),
                        to_pdeg(origin_lat + y * lat_per_m),
                    ],
                }
            )
            if gx > 0:
                road_edges.append(
                    {"from": node_id - 1, "to": node_id, "length_mm": 32_000, "lanes": 2, "is_pedestrian": False}
                )
            if gy > 0:
                road_edges.append(
                    {"from": node_id - grid_w, "to": node_id, "length_mm": 28_000, "lanes": 1, "is_pedestrian": True}
                )
            node_id += 1

    return json.dumps({"type": "FeatureCollection", "features": features}, indent=2).encode("utf-8"), road_nodes, road_edges


def generate_starters(out_dir: Path = REGIONS_DIR) -> list[Path]:
    out_dir.mkdir(parents=True, exist_ok=True)
    written = []

    bay_ridge_src = (REPO / "data" / "vertical-slice" / "bay-ridge-block-6049" / "buildings.geojson").read_bytes()
    bay_ridge = geojson_to_region_tile(
        bay_ridge_src,
        region_id="us-nyc-bay-ridge",
        name="Bay Ridge, New York",
        source="nyc-open-data-v1",
        population_density_per_km2=14_500,
        origin_lon_lat=(-74.030160593242, 40.622079256973),
    )
    p = out_dir / "us-nyc-bay-ridge.tile.json"
    p.write_text(json.dumps(bay_ridge, indent=2) + "\n", encoding="utf-8")
    written.append(p)

    tokyo_bytes, t_nodes, t_edges = _make_grid_geojson(
        origin_lat=35.6595,
        origin_lon=139.7004,
        cols=6,
        rows=4,
        street_prefix="Dogenzaka, Shibuya",
        base_id=900100,
        units_pattern=[12, 8, 16, 0, 10, 6],
        floors_pattern=[6, 4, 8, 5, 6, 3],
        use_pattern=["mixed_use", "residential", "residential", "commercial", "mixed_use", "residential"],
    )
    tokyo = geojson_to_region_tile(
        tokyo_bytes,
        region_id="jp-tokyo-shibuya",
        name="Shibuya, Tokyo",
        source="osm-overture-starter-v1",
        population_density_per_km2=15_400,
        origin_lon_lat=(139.7004, 35.6595),
        road_nodes=t_nodes,
        road_edges=t_edges,
    )
    p = out_dir / "jp-tokyo-shibuya.tile.json"
    p.write_text(json.dumps(tokyo, indent=2) + "\n", encoding="utf-8")
    written.append(p)

    london_bytes, l_nodes, l_edges = _make_grid_geojson(
        origin_lat=51.5136,
        origin_lon=-0.1365,
        cols=6,
        rows=4,
        street_prefix="Broadwick St, Soho",
        base_id=800100,
        units_pattern=[8, 6, 12, 0, 10, 8],
        floors_pattern=[4, 4, 5, 3, 5, 4],
        use_pattern=["mixed_use", "residential", "residential", "civic", "mixed_use", "residential"],
    )
    london = geojson_to_region_tile(
        london_bytes,
        region_id="gb-london-soho",
        name="Soho, London",
        source="osm-overture-starter-v1",
        population_density_per_km2=11_800,
        origin_lon_lat=(-0.1365, 51.5136),
        road_nodes=l_nodes,
        road_edges=l_edges,
    )
    p = out_dir / "gb-london-soho.tile.json"
    p.write_text(json.dumps(london, indent=2) + "\n", encoding="utf-8")
    written.append(p)

    extra_cities = [
        ("fr-paris", "Le Marais, Paris", 48.856, 2.352, "Rue des Francs-Bourgeois", 700100, 20_500,
         [10, 8, 12, 0, 8, 6], [5, 5, 6, 4, 6, 5],
         ["mixed_use", "residential", "residential", "civic", "mixed_use", "residential"]),
        ("br-sao-paulo", "Paulista, Sao Paulo", -23.550, -46.633, "Av Paulista", 600100, 13_200,
         [18, 14, 24, 0, 16, 12], [10, 8, 14, 12, 9, 8],
         ["commercial", "residential", "residential", "commercial", "mixed_use", "residential"]),
        ("eg-cairo", "Zamalek, Cairo", 30.044, 31.235, "26th of July St", 500100, 19_000,
         [12, 10, 14, 0, 10, 8], [5, 4, 7, 4, 6, 5],
         ["residential", "mixed_use", "residential", "civic", "mixed_use", "residential"]),
        ("in-mumbai", "Colaba, Mumbai", 19.076, 72.877, "Shahid Bhagat Singh Rd", 400100, 27_000,
         [14, 12, 18, 0, 12, 10], [6, 5, 9, 5, 7, 6],
         ["mixed_use", "residential", "residential", "commercial", "mixed_use", "residential"]),
        ("au-sydney", "Surry Hills, Sydney", -33.868, 151.209, "Crown St", 300100, 9_800,
         [8, 6, 10, 0, 8, 6], [4, 3, 6, 3, 5, 4],
         ["residential", "mixed_use", "residential", "civic", "mixed_use", "residential"]),
        ("ng-lagos", "Victoria Island, Lagos", 6.524, 3.379, "Ahmadu Bello Way", 200100, 24_000,
         [14, 10, 16, 0, 12, 10], [6, 5, 9, 7, 7, 5],
         ["commercial", "mixed_use", "residential", "commercial", "mixed_use", "residential"]),
        ("us-los-angeles", "Downtown, Los Angeles", 34.052, -118.243, "S Broadway", 250100, 8_600,
         [10, 8, 14, 0, 10, 6], [5, 4, 10, 8, 6, 3],
         ["commercial", "residential", "mixed_use", "commercial", "residential", "civic"]),
        ("sg-singapore", "Marina Bay, Singapore", 1.352, 103.819, "Raffles Quay", 280100, 21_000,
         [18, 16, 22, 0, 14, 12], [10, 8, 16, 12, 12, 9],
         ["commercial", "mixed_use", "residential", "commercial", "mixed_use", "civic"]),
        ("no-oslo", "Grunerlokka, Oslo", 59.913, 10.752, "Thorvald Meyers gate", 290100, 7_200,
         [8, 6, 10, 0, 8, 6], [4, 4, 5, 4, 5, 4],
         ["residential", "mixed_use", "residential", "civic", "residential", "mixed_use"]),
    ]
    for cid, cname, lat, lon, street, base_id, density, units_pat, floors_pat, use_pat in extra_cities:
        c_bytes, c_nodes, c_edges = _make_grid_geojson(
            origin_lat=lat,
            origin_lon=lon,
            cols=6,
            rows=4,
            street_prefix=street,
            base_id=base_id,
            units_pattern=units_pat,
            floors_pattern=floors_pat,
            use_pattern=use_pat,
        )
        tile = geojson_to_region_tile(
            c_bytes,
            region_id=cid,
            name=cname,
            source="osm-overture-starter-v1",
            population_density_per_km2=density,
            origin_lon_lat=(lon, lat),
            road_nodes=c_nodes,
            road_edges=c_edges,
        )
        cp = out_dir / f"{cid}.tile.json"
        cp.write_text(json.dumps(tile, indent=2) + "\n", encoding="utf-8")
        written.append(cp)

    return written


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--generate-starters", action="store_true", help="Generate starter tiles in data/regions/")
    ap.add_argument("--input", type=Path, help="Input GeoJSON file")
    ap.add_argument("--output", type=Path, help="Output .tile.json file")
    ap.add_argument("--id", help="Region ID (e.g. jp-tokyo-shibuya)")
    ap.add_argument("--name", help="Display name")
    ap.add_argument("--source", default="osm-overture-v1")
    ap.add_argument("--density", type=int, default=10000)
    args = ap.parse_args()

    if args.generate_starters:
        for path in generate_starters():
            print(f"wrote {path.relative_to(REPO)}")
        return 0

    if not (args.input and args.output and args.id and args.name):
        ap.error("--input, --output, --id, and --name are required unless --generate-starters is used")

    tile = geojson_to_region_tile(
        args.input.read_bytes(),
        region_id=args.id,
        name=args.name,
        source=args.source,
        population_density_per_km2=args.density,
    )
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(tile, indent=2) + "\n", encoding="utf-8")
    print(f"wrote {args.output}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
