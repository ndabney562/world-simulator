#!/usr/bin/env python3
"""Tests for build_places (the world place table, ADR 0050)."""

import unittest
from pathlib import Path

import build_places as bp


def country(a3, continent, pop, gdp=1e5):
    return {"properties": {"ADM0_A3": a3, "NAME": a3.title(), "CONTINENT": continent, "POP_EST": pop, "GDP_MD": gdp}}


def place(name, a3, lat, lon, pop, cap=0, ne=0):
    return {"properties": {"name": name, "adm0_a3": a3, "latitude": lat, "longitude": lon, "pop_max": pop,
                           "adm0cap": cap, "ne_id": ne}}


def parse(text):
    rows = [line.split("\t") for line in text.splitlines() if line and not line.startswith("#")]
    return ([r for r in rows if r[0] == "C"], [r for r in rows if r[0] == "P"], [r for r in rows if r[0] == "A"])


class BuildPlacesTest(unittest.TestCase):
    def world(self):
        countries = {"features": [country("AAA", "Africa", 10_000_000), country("BBB", "Europe", 2_000_000),
                                  country("MDV", "Seven seas (open ocean)", 500_000)]}
        places = {"features": [
            place("Big", "AAA", 0.0, 0.0, 5_000_000, ne=1),
            place("Near", "AAA", 0.5, 0.5, 4_000_000, ne=2),
            place("Mid", "AAA", 3.0, 0.0, 3_000_000, ne=3),
            place("Far", "AAA", 30.0, 30.0, 1_000, ne=4),   # alone in its grid cell
            place("Capital", "BBB", 48.0, 2.0, 900_000, cap=1, ne=5),
            place("Town", "BBB", 49.0, 2.5, 50_000, ne=6),
            place("Male", "MDV", 4.17, 73.5, 100_000, cap=1, ne=7),
            place("Ghost", "ZZZ", 1.0, 1.0, 9_000_000, ne=8),  # no such country: dropped
        ]}
        return places, countries

    def test_every_country_and_every_grid_cell_come_before_population(self):
        places, countries = self.world()
        cs = bp.countries_of(countries)
        chosen = bp.choose(bp.places_of(places, cs), target=5)
        names = {q["name"] for q in chosen}
        self.assertIn("Capital", names)
        self.assertIn("Male", names)
        self.assertIn("Far", names, "the only place in its cell beats bigger places in a covered cell")
        self.assertNotIn("Ghost", names)
        self.assertEqual(len(chosen), 5)
        self.assertEqual([q["metro"] for q in chosen], sorted((q["metro"] for q in chosen), reverse=True))

    def test_catchments_hold_each_countrys_whole_population(self):
        places, countries = self.world()
        cs = bp.countries_of(countries)
        chosen = bp.choose(bp.places_of(places, cs))
        bp.catchments(chosen, cs)
        for a3 in ("AAA", "BBB", "MDV"):
            self.assertEqual(sum(q["pop"] for q in chosen if q["a3"] == a3), cs[a3]["pop"])
        for q in chosen:
            if q["a3"] != "AAA":  # AAA's metros add up to more than its people: scaled down
                self.assertGreaterEqual(q["pop"], q["metro"])

    def test_seven_seas_islands_get_a_real_continent(self):
        self.assertEqual(bp.countries_of(self.world()[1])["MDV"]["continent"], bp.CONTINENTS.index("Asia"))

    def test_links_are_symmetric_short_and_deterministic(self):
        places, countries = self.world()
        a, b = bp.build(places, countries), bp.build(places, countries)
        self.assertEqual(a, b)
        _, rows, air = parse(a)
        coords = [(int(r[1]) / 1e4, int(r[2]) / 1e4) for r in rows]
        links = [set(map(int, r[8].split(","))) if r[8] else set() for r in rows]
        for i, ls in enumerate(links):
            for j in ls:
                self.assertIn(i, links[j])
                self.assertLessEqual(bp.haversine_km(*coords[i], *coords[j]), bp.LAND_FAR_KM)
        self.assertIn(0, links[1], "Big and Near are neighbours")
        pairs = [(int(r[1]), int(r[2])) for r in air]
        self.assertEqual(pairs, sorted(set(pairs)))
        self.assertTrue(all(x < y for x, y in pairs))
        self.assertTrue(all(len(r) == 4 and bp.AIR_WEIGHT_MIN <= int(r[3]) <= bp.AIR_WEIGHT_MAX for r in air))

    def test_coastline_blocks_open_water_land_links_when_land_neighbours_exist(self):
        # Two square islands separated by ~220 km of open ocean (lon 0..2 vs lon 4..6).
        island_a = {"type": "Polygon", "coordinates": [[[0.0, 0.0], [2.0, 0.0], [2.0, 2.0], [0.0, 2.0], [0.0, 0.0]]]}
        island_b = {"type": "Polygon", "coordinates": [[[4.0, 0.0], [6.0, 0.0], [6.0, 2.0], [4.0, 2.0], [4.0, 0.0]]]}
        countries = {"features": [
            {**country("AAA", "Europe", 4_000_000), "geometry": island_a},
            {**country("BBB", "Europe", 4_000_000), "geometry": island_b},
        ]}
        places = {"features": [
            place("West1", "AAA", 1.0, 0.5, 2_000_000, ne=1),
            place("West2", "AAA", 1.0, 1.5, 1_500_000, ne=2),
            place("East1", "BBB", 1.0, 4.5, 1_800_000, ne=3),
            place("East2", "BBB", 1.0, 5.5, 1_200_000, ne=4),
        ]}
        _, rows, _ = parse(bp.build(places, countries))
        by_name = {r[7]: i for i, r in enumerate(rows)}
        links = [set(map(int, r[8].split(","))) if r[8] else set() for r in rows]
        self.assertIn(by_name["West2"], links[by_name["West1"]])
        self.assertIn(by_name["East2"], links[by_name["East1"]])
        self.assertNotIn(by_name["East1"], links[by_name["West2"]], "open water should block land link")

    def test_climate_by_latitude_and_desert(self):
        self.assertEqual(bp.climate_of(25.0, 10.0), 2)   # Sahara
        self.assertEqual(bp.climate_of(-1.3, 36.8), 1)   # Nairobi
        self.assertEqual(bp.climate_of(59.9, 10.7), 3)   # Oslo
        self.assertEqual(bp.climate_of(48.8, 2.3), 0)    # Paris


class CheckedInTableTest(unittest.TestCase):
    def test_the_checked_in_table_covers_the_world(self):
        text = (bp.ROOT / "data" / "places" / "places.tsv").read_text(encoding="utf-8")
        countries, rows, air = parse(text)
        self.assertGreaterEqual(len(rows), 2000)
        self.assertLessEqual(len(rows), 4000)
        self.assertGreaterEqual(len(countries), 200)
        self.assertEqual({int(r[5]) for r in rows}, set(range(len(countries))), "every country has a place")
        self.assertEqual({int(c[3]) for c in countries}, set(range(7)), "every continent")
        self.assertGreater(sum(int(r[3]) for r in rows), 7_000_000_000)
        self.assertGreater(len(air), 100)
        weights = [int(r[3]) for r in air if len(r) == 4]
        self.assertEqual(len(weights), len(air), "every air link carries a traffic weight")
        self.assertGreater(max(weights), min(weights))


if __name__ == "__main__":
    unittest.main()
