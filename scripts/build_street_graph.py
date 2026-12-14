#!/usr/bin/env python3
"""Builds the street graphs the living streets walk on (issue #221, ADR 0044).

For each of the 12 planet cities, fetches the walkable street centrelines within RADIUS_M of a
real neighbourhood centre from OpenStreetMap (Overpass API, ODbL) and writes
web/prototype/streets/<city-id>.json:

  nodes:   flat [east_dm, north_dm, ...] integers, decimetres from the centre (local
           equirectangular plane; < 3 cm from the tangent plane at this radius)
  edges:   flat [a, b, street, ...]: node indices and an index into `streets`
  streets: street names ("" when OSM has none)

Only the largest connected part of the network is kept, so every resident can reach every
node. Usage: python3 scripts/build_street_graph.py [city-id ...]  (no ids: all 12).
"""
from __future__ import annotations

import json
import math
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "web" / "prototype" / "streets"
OVERPASS = (
    "https://overpass-api.de/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
)
RADIUS_M = 550
EARTH_R = 6_371_008.8
HIGHWAYS = (
    "primary|primary_link|secondary|secondary_link|tertiary|tertiary_link|"
    "residential|unclassified|living_street|pedestrian"
)

# Planet city id -> (place name shown in the app, latitude, longitude of the street area's centre).
# Ids follow PlanetSimulation's city order (core/crates/ws-sim/src/planet.rs).
CITIES = {
    1: ("Bay Ridge, New York", 40.6335, -74.0255),
    2: ("Shibuya, Tokyo", 35.6595, 139.7004),
    3: ("Soho, London", 51.5136, -0.1340),
    4: ("Le Marais, Paris", 48.8590, 2.3600),
    5: ("Paulista, Sao Paulo", -23.5614, -46.6559),
    6: ("Victoria Island, Lagos", 6.4281, 3.4219),
    7: ("Zamalek, Cairo", 30.0609, 31.2197),
    8: ("Colaba, Mumbai", 18.9067, 72.8147),
    9: ("Surry Hills, Sydney", -33.8861, 151.2111),
    10: ("Downtown, Los Angeles", 34.0480, -118.2510),
    11: ("Raffles Place, Singapore", 1.2830, 103.8500),
    12: ("Grunerlokka, Oslo", 59.9225, 10.7590),
}


def to_local(lat: float, lon: float, lat0: float, lon0: float) -> tuple[float, float]:
    """Metres east and north of (lat0, lon0)."""
    east = math.radians(lon - lon0) * EARTH_R * math.cos(math.radians(lat0))
    north = math.radians(lat - lat0) * EARTH_R
    return east, north


def build_graph(osm: dict, lat0: float, lon0: float, radius_m: float = RADIUS_M) -> dict:
    """Turns an Overpass `out body; >; out skel qt;` answer into the compact graph."""
    coords = {}
    for el in osm.get("elements", []):
        if el.get("type") == "node":
            e, n = to_local(el["lat"], el["lon"], lat0, lon0)
            if math.hypot(e, n) <= radius_m:
                coords[el["id"]] = (e, n)
    streets: list[str] = []
    street_ix: dict[str, int] = {}
    index: dict[int, int] = {}
    nodes: list[tuple[int, int]] = []
    edges: set[tuple[int, int, int]] = set()

    def node(osm_id: int) -> int:
        if osm_id not in index:
            e, n = coords[osm_id]
            index[osm_id] = len(nodes)
            nodes.append((round(e * 10), round(n * 10)))
        return index[osm_id]

    for el in osm.get("elements", []):
        if el.get("type") != "way":
            continue
        name = (el.get("tags") or {}).get("name", "")
        if name not in street_ix:
            street_ix[name] = len(streets)
            streets.append(name)
        ids = el.get("nodes", [])
        for a, b in zip(ids, ids[1:]):
            if a in coords and b in coords and a != b:
                ia, ib = node(a), node(b)
                if nodes[ia] != nodes[ib]:
                    edges.add((min(ia, ib), max(ia, ib), street_ix[name]))
    # Keep the largest connected component.
    adj: dict[int, list[int]] = {}
    for a, b, _ in edges:
        adj.setdefault(a, []).append(b)
        adj.setdefault(b, []).append(a)
    seen: set[int] = set()
    best: set[int] = set()
    for start in sorted(adj):
        if start in seen:
            continue
        comp, stack = {start}, [start]
        while stack:
            for m in adj[stack.pop()]:
                if m not in comp:
                    comp.add(m)
                    stack.append(m)
        seen |= comp
        if len(comp) > len(best):
            best = comp
    keep = sorted(best)
    remap = {old: new for new, old in enumerate(keep)}
    used_streets = sorted({s for a, b, s in edges if a in best})
    street_remap = {old: new for new, old in enumerate(used_streets)}
    flat_nodes = [v for i in keep for v in nodes[i]]
    flat_edges = [
        v
        for a, b, s in sorted(edges)
        if a in best
        for v in (remap[a], remap[b], street_remap[s])
    ]
    return {
        "nodes": flat_nodes,
        "edges": flat_edges,
        "streets": [streets[s] for s in used_streets],
    }


def fetch(lat: float, lon: float, radius_m: float = RADIUS_M) -> dict:
    query = (
        f'[out:json][timeout:60];way["highway"~"^({HIGHWAYS})$"](around:{radius_m},{lat},{lon});'
        "out body;>;out skel qt;"
    )
    last: Exception | None = None
    for attempt in range(6):  # public servers answer 429/502/504 under load: rotate and back off
        req = urllib.request.Request(
            OVERPASS[attempt % len(OVERPASS)],
            data=urllib.parse.urlencode({"data": query}).encode(),
            headers={"User-Agent": "world-simulator-street-graph/1.0"},
        )
        try:
            with urllib.request.urlopen(req, timeout=90) as res:
                return json.load(res)
        except Exception as err:  # noqa: BLE001 - network errors of any kind are retried
            last = err
            print(f"  {req.full_url}: {err}; retrying", file=sys.stderr)
            time.sleep(4 * (attempt + 1))
    raise RuntimeError(f"Overpass failed: {last}")


def main(argv: list[str]) -> int:
    ids = [int(a) for a in argv] or sorted(CITIES)
    OUT.mkdir(parents=True, exist_ok=True)
    for i, city in enumerate(ids):
        name, lat, lon = CITIES[city]
        if i:
            time.sleep(5)  # be polite to the public Overpass server
        graph = build_graph(fetch(lat, lon), lat, lon)
        doc = {
            "city": city,
            "name": name,
            "lat": lat,
            "lon": lon,
            "radius_m": RADIUS_M,
            "source": "© OpenStreetMap contributors (ODbL), fetched " + time.strftime("%Y-%m-%d"),
            **graph,
        }
        path = OUT / f"{city}.json"
        path.write_text(json.dumps(doc, separators=(",", ":"), ensure_ascii=False) + "\n")
        print(f"{city} {name}: {len(graph['nodes']) // 2} nodes, {len(graph['edges']) // 3} edges, "
              f"{len(graph['streets'])} streets, {path.stat().st_size // 1024} KB")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
