#!/usr/bin/env python3
"""Writes apps/godot/data/places.json, the place names the Godot slice's HUD shows ("Near Paris"),
from data/places/places.tsv (Natural Earth, public domain; ADR 0050). The Godot project cannot read
files outside apps/godot, so it gets this small derived copy. test_build_godot_places.py checks the
copy is current.

Format: a JSON array, one row per place: [lat e4, lon e4, metro population, name, country]. JSON is
a Godot resource type, so a default export packs it (a plain .txt would be left out).

Usage: python3 scripts/build_godot_places.py
"""
from __future__ import annotations

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "data" / "places" / "places.tsv"
OUT = ROOT / "apps" / "godot" / "data" / "places.json"


def render(src: str) -> str:
    countries: dict[str, str] = {}
    rows: list[str] = []
    for line in src.splitlines():
        f = line.split("\t")
        if f[0] == "C":
            countries[f[1]] = f[5]
        elif f[0] == "P":
            rows.append((f[1], f[2], f[4], f[7], f[5]))
    out = [[int(lat), int(lon), int(metro), name, countries[c]] for lat, lon, metro, name, c in rows]
    return "[\n" + ",\n".join(json.dumps(r, ensure_ascii=False) for r in out) + "\n]\n"


def main() -> None:
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(render(SRC.read_text(encoding="utf-8")), encoding="utf-8")


if __name__ == "__main__":
    main()
