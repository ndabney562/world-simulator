#!/usr/bin/env python3
"""Tests for build_region_tile.py and starter RegionTile v1 files."""

import json
import tempfile
import unittest
from pathlib import Path

import build_region_tile as brt


class BuildRegionTileTest(unittest.TestCase):
    def test_osm_geojson_converts_to_valid_region_tile(self):
        geojson = json.dumps(
            {
                "type": "FeatureCollection",
                "features": [
                    {
                        "type": "Feature",
                        "geometry": {
                            "type": "Polygon",
                            "coordinates": [
                                [
                                    [2.3522, 48.8566],
                                    [2.3524, 48.8566],
                                    [2.3524, 48.8568],
                                    [2.3522, 48.8568],
                                ]
                            ],
                        },
                        "properties": {
                            "osm_id": 42,
                            "addr:housenumber": "12 Rue de Rivoli",
                            "building": "apartments",
                            "building:levels": 5,
                            "residential_units": 10,
                        },
                    }
                ],
            }
        ).encode("utf-8")
        tile = brt.geojson_to_region_tile(
            geojson,
            region_id="fr-paris-marais",
            name="Le Marais, Paris",
            source="osm-v1",
            population_density_per_km2=21000,
        )
        self.assertEqual(tile["format_version"], 1)
        self.assertEqual(tile["metadata"]["id"], "fr-paris-marais")
        self.assertEqual(len(tile["buildings"]), 1)
        b = tile["buildings"][0]
        self.assertEqual(b["use"], "residential")
        self.assertEqual(b["floors"], 5)
        self.assertEqual(b["footprint_ring"][0], b["footprint_ring"][-1])
        self.assertEqual(len(b["footprint_ring"]), 5)

    def test_generate_starters_writes_twelve_valid_cities(self):
        with tempfile.TemporaryDirectory() as tmp:
            paths = brt.generate_starters(Path(tmp))
            self.assertEqual(len(paths), 12)
            ids = set()
            for p in paths:
                data = json.loads(p.read_text(encoding="utf-8"))
                ids.add(data["metadata"]["id"])
                self.assertEqual(data["format_version"], 1)
                self.assertGreaterEqual(len(data["buildings"]), 24)
            self.assertEqual(
                ids,
                {
                    "us-nyc-bay-ridge",
                    "jp-tokyo-shibuya",
                    "gb-london-soho",
                    "fr-paris",
                    "br-sao-paulo",
                    "eg-cairo",
                    "in-mumbai",
                    "au-sydney",
                    "ng-lagos",
                    "us-los-angeles",
                    "sg-singapore",
                    "no-oslo",
                },
            )


if __name__ == "__main__":
    unittest.main()
