#!/usr/bin/env python3
"""Builds the world place table the planet simulation plays on (ADR 0050, Phase 6 item 1).

Source: Natural Earth 1:10m "populated places (simple)" and 1:50m "admin 0 countries"
(public domain, https://www.naturalearthdata.com/about/terms-of-use/), fetched from the
nvkelso/natural-earth-vector GitHub mirror. Writes data/places/places.tsv, which
core/crates/ws-sim embeds with include_str!, so the wasm build stays self-contained.

Choice of places (about TARGET of the ~7,300 Natural Earth has), in this order:
  1. every country's largest place and every national capital (every country is on the board);
  2. the largest place in each GRID_DEG x GRID_DEG cell (every inhabited region is covered);
  3. the rest by metro population.
A place's population is its catchment: its metro population plus an equal share of the
country's people who live outside the kept metros (Natural Earth country POP_EST), so the
board holds the whole world's population, not only its big cities.

Links:
  land: each place's LAND_K nearest land-connected places within LAND_KM (short crossings
        <= LAND_STRAIT_KM always count; longer links must stay on Natural Earth land polygons,
        with a fallback to the single nearest place within LAND_FAR_KM so islands stay reachable),
        made symmetric.
  air:  the HUBS largest metros each link to their AIR_K highest-traffic hubs by a gravity
        model (metro population, GDP per head, distance), and the MEGA largest to their MEGA_K
        highest-traffic mega hubs on other continents, made symmetric and weighted 20..100.

Usage: python3 scripts/build_places.py [--places FILE --countries FILE]  (no files: download).
"""
from __future__ import annotations

import argparse
import json
import math
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "places" / "places.tsv"
BASE = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/"
PLACES_URL = BASE + "ne_10m_populated_places_simple.geojson"
COUNTRIES_URL = BASE + "ne_50m_admin_0_countries.geojson"

TARGET = 3000
GRID_DEG = 2.0
LAND_K = 6
LAND_KM = 700.0
LAND_STRAIT_KM = 60.0
LAND_FAR_KM = 1500.0
COAST_TOL_DEG = 0.25
LAND_CELL_DEG = 10.0
HUBS = 160
AIR_K = 4
MEGA = 40
MEGA_K = 3
AIR_WEIGHT_MIN = 35
AIR_WEIGHT_MAX = 75
AIR_WEIGHT_DEFAULT = 50
EARTH_R_KM = 6371.0

CONTINENTS = ["Africa", "Asia", "Europe", "North America", "South America", "Oceania", "Antarctica"]
# Natural Earth codes whose place rows and country rows disagree, and the "Seven seas" islands.
ALIASES = {"SSD": "SDS", "TKL": "NZL", "GIB": "GBR", "SJM": "NOR"}
CONTINENT_FIX = {"SGS": "Antarctica", "IOT": "Asia", "SHN": "Africa", "SYC": "Africa", "MUS": "Africa",
                 "MDV": "Asia", "ATF": "Antarctica", "HMD": "Antarctica"}
# Climate tags (ws_sim::planet::ClimateZone): 0 temperate, 1 tropical, 2 arid, 3 subarctic.
# Arid: the big deserts, as (lat_min, lat_max, lon_min, lon_max) boxes.
ARID_BOXES = [
    (15, 32, -17, 35),    # Sahara
    (12, 32, 35, 60),     # Arabia
    (24, 40, 44, 72),     # Iran, Afghanistan, Pakistan west
    (36, 48, 50, 90),     # Central Asian deserts, Kazakhstan steppe south
    (38, 46, 90, 112),    # Gobi
    (-32, -20, 118, 142), # Australian interior
    (-30, -17, 12, 26),   # Namib, Kalahari
    (-30, -15, -72, -68), # Atacama
    (24, 40, -118, -103), # US Southwest, northern Mexico
    (3, 12, 38, 52),      # Horn of Africa lowlands
]


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = math.pi / 180
    a = math.sin((lat2 - lat1) * r / 2) ** 2 + math.cos(lat1 * r) * math.cos(lat2 * r) * math.sin((lon2 - lon1) * r / 2) ** 2
    return 2 * EARTH_R_KM * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def climate_of(lat: float, lon: float) -> int:
    for lo, hi, w, e in ARID_BOXES:
        if lo <= lat <= hi and w <= lon <= e:
            return 2
    if abs(lat) < 23.5:
        return 1
    if abs(lat) >= 55:
        return 3
    return 0


def clean(text: str) -> str:
    return " ".join(str(text).replace("\t", " ").split())


def countries_of(raw: dict) -> dict:
    out = {}
    for f in raw["features"]:
        p = f["properties"]
        a3 = p["ADM0_A3"]
        continent = CONTINENT_FIX.get(a3, p["CONTINENT"])
        if continent not in CONTINENTS:
            continent = "Oceania"
        gdp_pc = int(round(p["GDP_MD"] * 1e6 / p["POP_EST"])) if p.get("POP_EST") and p.get("GDP_MD") else 5000
        out[a3] = {"a3": a3, "name": clean(p["NAME"]), "continent": CONTINENTS.index(continent),
                   "pop": max(0, int(p.get("POP_EST") or 0)), "gdp": max(500, min(150_000, gdp_pc))}
    return out


def places_of(raw: dict, countries: dict) -> list[dict]:
    out = []
    for f in raw["features"]:
        p = f["properties"]
        a3 = ALIASES.get(p["adm0_a3"], p["adm0_a3"])
        if a3 not in countries:
            continue
        out.append({"name": clean(p["name"]), "a3": a3, "lat": round(float(p["latitude"]), 4),
                    "lon": round(float(p["longitude"]), 4), "metro": max(1000, int(p["pop_max"] or 0)),
                    "capital": p.get("adm0cap") == 1, "ne_id": int(p.get("ne_id") or 0)})
    # Canonical order before any choice: biggest first, ties by Natural Earth id.
    out.sort(key=lambda q: (-q["metro"], q["ne_id"], q["name"]))
    return out


def choose(places: list[dict], target: int = TARGET, grid: float = GRID_DEG) -> list[dict]:
    chosen, seen = [], set()

    def take(q):
        if id(q) not in seen and len(chosen) < target:
            seen.add(id(q))
            chosen.append(q)

    biggest = {}
    for q in places:
        biggest.setdefault(q["a3"], q)
    for q in places:
        if biggest[q["a3"]] is q or q["capital"]:
            take(q)
    cells = {}
    for q in places:
        cells.setdefault((math.floor(q["lat"] / grid), math.floor(q["lon"] / grid)), q)
    for q in places:
        if cells[(math.floor(q["lat"] / grid), math.floor(q["lon"] / grid))] is q:
            take(q)
    for q in places:
        take(q)
    chosen.sort(key=lambda q: (-q["metro"], q["ne_id"], q["name"]))
    return chosen


def catchments(chosen: list[dict], countries: dict) -> None:
    by_country = {}
    for q in chosen:
        by_country.setdefault(q["a3"], []).append(q)
    for a3, qs in by_country.items():
        metro = sum(q["metro"] for q in qs)
        total = countries[a3]["pop"]
        if total <= metro:
            # Metros overlap or the country estimate is low: scale them down to it, exactly.
            total = max(total, 100 * len(qs))
            for q in qs:
                q["pop"] = q["metro"] * total // metro
            for q in qs[: total - sum(q["pop"] for q in qs)]:
                q["pop"] += 1
        else:
            share, extra = divmod(total - metro, len(qs))
            for i, q in enumerate(qs):
                q["pop"] = q["metro"] + share + (1 if i < extra else 0)


def _point_in_ring(lon: float, lat: float, ring: list[tuple[float, float]]) -> bool:
    inside = False
    n = len(ring)
    if n < 3:
        return False
    x1, y1 = ring[-1]
    for x2, y2 in ring:
        if (y1 > lat) != (y2 > lat):
            x_int = x1 + (lat - y1) * (x2 - x1) / (y2 - y1)
            if lon < x_int:
                inside = not inside
        x1, y1 = x2, y2
    return inside


class LandIndex:
    """Spatial grid index over Natural Earth country land polygons."""

    def __init__(self, polygons: list[tuple[float, float, float, float, list[tuple[float, float]], list[list[tuple[float, float]]]]]):
        self.polygons = polygons
        self.cells: dict[tuple[int, int], list[int]] = {}
        for idx, (min_x, max_x, min_y, max_y, _, _) in enumerate(polygons):
            cx0 = math.floor(min_x / LAND_CELL_DEG)
            cx1 = math.floor(max_x / LAND_CELL_DEG)
            cy0 = math.floor(min_y / LAND_CELL_DEG)
            cy1 = math.floor(max_y / LAND_CELL_DEG)
            for cx in range(cx0, cx1 + 1):
                for cy in range(cy0, cy1 + 1):
                    self.cells.setdefault((cx, cy), []).append(idx)

    def __bool__(self) -> bool:
        return bool(self.polygons)

    def contains(self, lat: float, lon: float) -> bool:
        if lon > 180.0:
            lon -= 360.0
        elif lon < -180.0:
            lon += 360.0
        cell = (math.floor(lon / LAND_CELL_DEG), math.floor(lat / LAND_CELL_DEG))
        for idx in self.cells.get(cell, ()):
            min_x, max_x, min_y, max_y, ext, holes = self.polygons[idx]
            if lon < min_x or lon > max_x or lat < min_y or lat > max_y:
                continue
            if _point_in_ring(lon, lat, ext):
                if not any(_point_in_ring(lon, lat, h) for h in holes):
                    return True
        return False

    def on_land(self, lat: float, lon: float) -> bool:
        if self.contains(lat, lon):
            return True
        # Small coastal tolerance (~25 km) so 1:50m simplified coastlines do not block coastal roads.
        d = COAST_TOL_DEG
        return (
            self.contains(lat + d, lon)
            or self.contains(lat - d, lon)
            or self.contains(lat, lon + d)
            or self.contains(lat, lon - d)
        )


def land_index_of(countries_raw: dict) -> LandIndex:
    polygons = []
    for f in countries_raw.get("features", ()):
        geom = f.get("geometry")
        if not geom:
            continue
        gtype = geom.get("type")
        coords = geom.get("coordinates") or ()
        raw_polys = [coords] if gtype == "Polygon" else coords if gtype == "MultiPolygon" else ()
        for poly in raw_polys:
            if not poly or len(poly[0]) < 3:
                continue
            ext = [(float(pt[0]), float(pt[1])) for pt in poly[0]]
            holes = [[(float(pt[0]), float(pt[1])) for pt in ring] for ring in poly[1:] if len(ring) >= 3]
            xs = [pt[0] for pt in ext]
            ys = [pt[1] for pt in ext]
            polygons.append((min(xs), max(xs), min(ys), max(ys), ext, holes))
    return LandIndex(polygons)


def _segment_on_land(a: dict, b: dict, dist_km: float, land_idx: LandIndex) -> bool:
    if not land_idx or dist_km <= LAND_STRAIT_KM:
        return True
    lat1, lon1 = a["lat"], a["lon"]
    lat2, lon2 = b["lat"], b["lon"]
    dlon = lon2 - lon1
    if dlon > 180.0:
        dlon -= 360.0
    elif dlon < -180.0:
        dlon += 360.0
    for t in (0.25, 0.5, 0.75):
        lat = lat1 + (lat2 - lat1) * t
        lon = lon1 + dlon * t
        if not land_idx.on_land(lat, lon):
            return False
    return True


def nearest(chosen: list[dict], i: int, pool: list[int]) -> list[tuple[float, int]]:
    a = chosen[i]
    return sorted((haversine_km(a["lat"], a["lon"], chosen[j]["lat"], chosen[j]["lon"]), j) for j in pool if j != i)


def land_links(chosen: list[dict], land_idx: LandIndex | None = None) -> list[set]:
    n = len(chosen)
    links = [set() for _ in range(n)]
    every = list(range(n))
    for i in range(n):
        near = nearest(chosen, i, every)
        picked = []
        for d, j in near:
            if d > LAND_KM:
                break
            if land_idx is None or _segment_on_land(chosen[i], chosen[j], d, land_idx):
                picked.append(j)
                if len(picked) == LAND_K:
                    break
        if not picked and near and near[0][0] <= LAND_FAR_KM:
            picked = [near[0][1]]
        for j in picked:
            links[i].add(j)
            links[j].add(i)
    return links


def air_traffic_score(a: dict, b: dict, countries: dict) -> float:
    """Gravity-model air traffic score between two hubs (population, GDP per head, distance)."""
    dist_km = haversine_km(a["lat"], a["lon"], b["lat"], b["lon"])
    gdp_a = max(1000, countries[a["a3"]]["gdp"])
    gdp_b = max(1000, countries[b["a3"]]["gdp"])
    pop_term = math.sqrt(a["metro"] * b["metro"])
    gdp_term = math.sqrt(gdp_a * gdp_b) ** 0.35
    return pop_term * gdp_term / (500.0 + dist_km)


def air_links(chosen: list[dict], countries: dict) -> list[tuple[int, int, int]]:
    by_metro = sorted(range(len(chosen)), key=lambda i: (-chosen[i]["metro"], i))
    hubs, mega = by_metro[:HUBS], by_metro[:MEGA]
    pairs: set[tuple[int, int]] = set()

    def top_traffic(i: int, pool: list[int], k: int) -> list[int]:
        scored = [
            (-air_traffic_score(chosen[i], chosen[j], countries), j)
            for j in pool
            if j != i
        ]
        scored.sort()
        return [j for _, j in scored[:k]]

    for i in hubs:
        for _, j in nearest(chosen, i, hubs)[:AIR_K]:
            pairs.add((min(i, j), max(i, j)))
    cont = lambda i: countries[chosen[i]["a3"]]["continent"]  # noqa: E731
    for i in mega:
        other = [j for j in mega if cont(j) != cont(i)]
        for j in top_traffic(i, other, MEGA_K):
            pairs.add((min(i, j), max(i, j)))
    if not pairs:
        return []
    ordered = sorted(pairs)
    raw_scores = [math.log(max(1.0, air_traffic_score(chosen[a], chosen[b], countries))) for a, b in ordered]
    lo, hi = min(raw_scores), max(raw_scores)
    if hi - lo < 1e-9:
        return [(a, b, AIR_WEIGHT_DEFAULT) for a, b in ordered]
    # Normalize to AIR_WEIGHT_MIN..AIR_WEIGHT_MAX, centered around AIR_WEIGHT_DEFAULT.
    mid = sum(raw_scores) / len(raw_scores)
    weighted = []
    for (a, b), s in zip(ordered, raw_scores):
        if s >= mid:
            span = max(hi - mid, 1e-9)
            w = AIR_WEIGHT_DEFAULT + (AIR_WEIGHT_MAX - AIR_WEIGHT_DEFAULT) * (s - mid) / span
        else:
            span = max(mid - lo, 1e-9)
            w = AIR_WEIGHT_MIN + (AIR_WEIGHT_DEFAULT - AIR_WEIGHT_MIN) * (s - lo) / span
        weighted.append((a, b, max(AIR_WEIGHT_MIN, min(AIR_WEIGHT_MAX, round(w)))))
    return weighted


def build(places_raw: dict, countries_raw: dict, target: int = TARGET) -> str:
    countries = countries_of(countries_raw)
    chosen = choose(places_of(places_raw, countries), target)
    catchments(chosen, countries)
    used = sorted({q["a3"] for q in chosen})
    cidx = {a3: k for k, a3 in enumerate(used)}
    land_idx = land_index_of(countries_raw)
    land = land_links(chosen, land_idx)
    air = air_links(chosen, countries)
    lines = [
        "# World places for the planet simulation (ADR 0050). Generated by scripts/build_places.py;",
        "# do not edit by hand. Source: Natural Earth populated places and admin 0 countries,",
        "# public domain (https://www.naturalearthdata.com/about/terms-of-use/).",
        "# C<TAB>index<TAB>ISO A3<TAB>continent (0 Africa, 1 Asia, 2 Europe, 3 North America, 4 South America, 5 Oceania, 6 Antarctica)<TAB>GDP per head USD<TAB>name",
        "# P<TAB>lat e4<TAB>lon e4<TAB>catchment population<TAB>metro population<TAB>country index<TAB>climate<TAB>name<TAB>land links (place indices)",
        "# A<TAB>place index<TAB>place index<TAB>traffic weight (20..100, 50 average)",
    ]
    for a3 in used:
        c = countries[a3]
        lines.append(f"C\t{cidx[a3]}\t{a3}\t{c['continent']}\t{c['gdp']}\t{c['name']}")
    for i, q in enumerate(chosen):
        links = ",".join(str(j) for j in sorted(land[i]))
        lines.append(f"P\t{round(q['lat'] * 1e4)}\t{round(q['lon'] * 1e4)}\t{q['pop']}\t{q['metro']}\t{cidx[q['a3']]}\t{climate_of(q['lat'], q['lon'])}\t{q['name']}\t{links}")
    for a, b, w in air:
        lines.append(f"A\t{a}\t{b}\t{w}")
    return "\n".join(lines) + "\n"


def fetch(url: str) -> dict:
    req = urllib.request.Request(url, headers={"User-Agent": "world-simulator-build-places"})
    with urllib.request.urlopen(req, timeout=120) as r:
        return json.load(r)


def main(argv: list[str]) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--places")
    ap.add_argument("--countries")
    ap.add_argument("--out", default=str(OUT))
    a = ap.parse_args(argv)
    places = json.loads(Path(a.places).read_text()) if a.places else fetch(PLACES_URL)
    countries = json.loads(Path(a.countries).read_text()) if a.countries else fetch(COUNTRIES_URL)
    text = build(places, countries)
    Path(a.out).parent.mkdir(parents=True, exist_ok=True)
    Path(a.out).write_text(text, encoding="utf-8")
    n = sum(1 for line in text.splitlines() if line.startswith("P\t"))
    print(f"wrote {a.out}: {n} places, {len(text.encode())} bytes")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
