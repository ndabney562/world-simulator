#!/usr/bin/env python3
"""Builds apps/godot/data/land.json, the coastlines the Godot terrain field is cut from.

Source: Natural Earth 1:10m "land" and "lakes" (public domain,
https://www.naturalearthdata.com/about/terms-of-use/), fetched from the nvkelso/natural-earth-vector
GitHub mirror, the same mirror scripts/build_places.py uses. The land polygons do not cut out lakes
(Lake Michigan is land in them), so the lakes are a second layer: a point is land when it is inside
the land outlines and not inside a lake.

The polygons are cut into 1-degree tiles. Each tile keeps its own closed outlines (every ring
clipped to the tile's square with Sutherland-Hodgman, so a tile can be filled with the even-odd
rule using only its own rings; islands in a lake are rings of the lake layer). Points are tile-local, quantized to
1/Q of a degree (Q = 2048, about 54 m north-south). A tile that is all land is listed in
"full"; a tile that is not listed is open sea.

Output (one tile per line, so a diff shows which tiles changed):
  {"q": 2048,
   "full": [[lat, lon], ...],                  south-west corners of all-land tiles
   "tiles": {"lat,lon": [[x0, y0, x1, y1, ...], ...], ...},   x east, y north, 0..Q
   "lakes": {"lat,lon": [[x0, y0, ...], ...], ...}}           the lake layer, same form

Usage:
  python3 scripts/build_godot_land.py                 # downloads the source
  python3 scripts/build_godot_land.py --src LAND.geojson --lakes LAKES.geojson
"""
from __future__ import annotations

import argparse
import json
import math
import sys
import urllib.request
from pathlib import Path

URL = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_land.geojson"
LAKES_URL = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_lakes.geojson"
OUT = Path(__file__).resolve().parent.parent / "apps" / "godot" / "data" / "land.json"
Q = 2048

Ring = list[tuple[float, float]]


def rings_of(geo: dict) -> list[Ring]:
    """Every ring (outer and hole) of every polygon, as (lon, lat) points, unclosed."""
    out: list[Ring] = []
    for f in geo["features"]:
        g = f["geometry"]
        polys = g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]
        for p in polys:
            for ring in p:
                pts = [(float(x), float(y)) for x, y in ring]
                if len(pts) > 1 and pts[0] == pts[-1]:
                    pts.pop()
                if len(pts) >= 3:
                    out.append(pts)
    return out


def clip(ring: Ring, x0: float, y0: float, x1: float, y1: float) -> Ring:
    """Sutherland-Hodgman clip of a closed ring to the box [x0, x1] x [y0, y1]."""
    def cut(pts: Ring, inside, cross) -> Ring:
        res: Ring = []
        n = len(pts)
        for i in range(n):
            a, b = pts[i - 1], pts[i]
            ia, ib = inside(a), inside(b)
            if ib:
                if not ia:
                    res.append(cross(a, b))
                res.append(b)
            elif ia:
                res.append(cross(a, b))
        return res

    def at_x(x):
        return lambda a, b: (x, a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]))

    def at_y(y):
        return lambda a, b: (a[0] + (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]), y)

    pts = ring
    for inside, cross in (
        (lambda p: p[0] >= x0, at_x(x0)),
        (lambda p: p[0] <= x1, at_x(x1)),
        (lambda p: p[1] >= y0, at_y(y0)),
        (lambda p: p[1] <= y1, at_y(y1)),
    ):
        if not pts:
            break
        pts = cut(pts, inside, cross)
    return pts


def area(pts: list[tuple[int, int]]) -> float:
    return 0.5 * sum(pts[i - 1][0] * pts[i][1] - pts[i][0] * pts[i - 1][1] for i in range(len(pts)))


def quantize(ring: Ring, lon0: int, lat0: int) -> list[tuple[int, int]]:
    out: list[tuple[int, int]] = []
    for x, y in ring:
        p = (min(Q, max(0, round((x - lon0) * Q))), min(Q, max(0, round((y - lat0) * Q))))
        if not out or out[-1] != p:
            out.append(p)
    while len(out) > 1 and out[0] == out[-1]:
        out.pop()
    return out


def _split(ring: Ring, x0: int, y0: int, x1: int, y1: int, tiles: dict) -> None:
    """Clips a ring down to 1-degree tiles by halving the box: each point is clipped about
    log2(tiles) times instead of once per tile (the Eurasia ring has 100,000+ points)."""
    xs = [p[0] for p in ring]; ys = [p[1] for p in ring]
    bx0, bx1 = max(x0, math.floor(min(xs))), min(x1, math.ceil(max(xs)))
    by0, by1 = max(y0, math.floor(min(ys))), min(y1, math.ceil(max(ys)))
    if bx0 >= bx1 or by0 >= by1:
        return
    if bx1 - bx0 == 1 and by1 - by0 == 1:
        q = quantize(clip(ring, bx0, by0, bx1, by1), bx0, by0)
        if len(q) >= 3 and abs(area(q)) > 0.5:
            tiles.setdefault((by0, bx0), []).append(q)
        return
    if bx1 - bx0 >= by1 - by0:
        m = (bx0 + bx1) // 2
        halves = ((bx0, by0, m, by1), (m, by0, bx1, by1))
    else:
        m = (by0 + by1) // 2
        halves = ((bx0, by0, bx1, m), (bx0, m, bx1, by1))
    for h in halves:
        c = clip(ring, *h)
        if len(c) >= 3:
            _split(c, *h, tiles)


def _tiles(geo: dict) -> dict:
    tiles: dict[tuple[int, int], list[list[tuple[int, int]]]] = {}
    for ring in rings_of(geo):
        _split(ring, -180, -90, 180, 90, tiles)
    return tiles


def build(geo: dict, lakes: dict | None = None) -> dict:
    tiles = _tiles(geo)
    lake_out = {f"{lat0},{lon0}": [[v for p in r for v in p] for r in rings]
                for (lat0, lon0), rings in sorted(_tiles(lakes).items())} if lakes else {}
    full: list[list[int]] = []
    out: dict[str, list[list[int]]] = {}
    for (lat0, lon0), rings in sorted(tiles.items()):
        # All land: the outlines fill the square (no lakes cut out of it).
        net = sum(abs(area(r)) * (1 if i == 0 else 0) for i, r in enumerate(rings))
        if len(rings) == 1 and net >= Q * Q - 0.5:
            full.append([lat0, lon0])
            continue
        out[f"{lat0},{lon0}"] = [[v for p in r for v in p] for r in rings]
    return {"q": Q, "full": full, "tiles": out, "lakes": lake_out}


def write(data: dict, path: Path) -> None:
    lines = ['{"q": %d,' % data["q"], ' "full": ' + json.dumps(data["full"], separators=(",", ":")) + ","]
    for layer, last in (("tiles", False), ("lakes", True)):
        lines.append(' "%s": {' % layer)
        keys = list(data[layer])
        for i, k in enumerate(keys):
            lines.append("  " + json.dumps(k) + ": " + json.dumps(data[layer][k], separators=(",", ":")) + ("," if i < len(keys) - 1 else ""))
        lines.append(" }}" if last else " },")
    path.write_text("\n".join(lines) + "\n")


def fetch(url: str) -> dict:
    req = urllib.request.Request(url, headers={"User-Agent": "world-simulator-build-land"})
    with urllib.request.urlopen(req, timeout=180) as r:
        return json.load(r)


def main(argv: list[str]) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--src", type=Path, help="a local copy of ne_10m_land.geojson")
    ap.add_argument("--lakes", type=Path, help="a local copy of ne_10m_lakes.geojson")
    ap.add_argument("--out", type=Path, default=OUT)
    a = ap.parse_args(argv)
    geo = json.loads(a.src.read_text()) if a.src else fetch(URL)
    lakes = json.loads(a.lakes.read_text()) if a.lakes else fetch(LAKES_URL)
    data = build(geo, lakes)
    write(data, a.out)
    print(f"{a.out}: {len(data['full'])} land tiles, {len(data['tiles'])} coast tiles, {len(data['lakes'])} lake tiles")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
