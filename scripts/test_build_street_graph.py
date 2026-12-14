#!/usr/bin/env python3
"""Tests for build_street_graph.build_graph (living streets, issue #221)."""

import json
import math
import unittest
from pathlib import Path

import build_street_graph as bsg

LAT0, LON0 = 40.6335, -74.0255
M_LAT = 1 / (bsg.EARTH_R * math.pi / 180)  # degrees of latitude per metre
M_LON = M_LAT / math.cos(math.radians(LAT0))


def node(osm_id, east, north):
    return {"type": "node", "id": osm_id, "lat": LAT0 + north * M_LAT, "lon": LON0 + east * M_LON}


def way(osm_id, nodes, name=None):
    tags = {"highway": "residential"}
    if name is not None:
        tags["name"] = name
    return {"type": "way", "id": osm_id, "nodes": nodes, "tags": tags}


class BuildStreetGraphTest(unittest.TestCase):
    def osm(self):
        return {
            "elements": [
                # A crossroads: 4th Avenue east-west, 67th Street north-south, meeting at node 2.
                way(100, [1, 2, 3], "4th Avenue"),
                way(101, [4, 2, 5], "67th Street"),
                way(102, [5, 6]),                     # an unnamed lane off 67th Street
                way(103, [7, 8], "Island Road"),      # not connected: dropped
                way(104, [3, 9], "4th Avenue"),       # node 9 is outside the radius
                way(105, [6, 6]),                     # a degenerate way
                node(1, -100, 0), node(2, 0, 0), node(3, 100, 0.04),
                node(4, 0, 100), node(5, 0, -100), node(6, 50, -150),
                node(7, 300, 300), node(8, 320, 300),
                node(9, 900, 0),
            ]
        }

    def test_keeps_the_largest_connected_network_in_decimetres(self):
        g = bsg.build_graph(self.osm(), LAT0, LON0)
        pts = [tuple(g["nodes"][i:i + 2]) for i in range(0, len(g["nodes"]), 2)]
        self.assertEqual(len(pts), 6)
        self.assertEqual(sorted(pts), sorted([(-1000, 0), (0, 0), (1000, 0), (0, 1000), (0, -1000), (500, -1500)]))
        edges = [tuple(g["edges"][i:i + 3]) for i in range(0, len(g["edges"]), 3)]
        self.assertEqual(len(edges), 5)
        for a, b, s in edges:
            self.assertLess(a, b)
            self.assertLess(max(a, b), len(pts))
            self.assertLess(s, len(g["streets"]))
        self.assertEqual(sorted(g["streets"]), ["", "4th Avenue", "67th Street"])
        named = {g["streets"][s] for a, b, s in edges if {pts[a], pts[b]} == {(0, 0), (1000, 0)}}
        self.assertEqual(named, {"4th Avenue"})
        self.assertNotIn("Island Road", g["streets"])

    def test_nodes_outside_the_radius_are_cut(self):
        g = bsg.build_graph(self.osm(), LAT0, LON0, radius_m=120)
        pts = {tuple(g["nodes"][i:i + 2]) for i in range(0, len(g["nodes"]), 2)}
        self.assertNotIn((500, -1500), pts)
        self.assertIn((0, 0), pts)

    def test_empty_answer_gives_an_empty_graph(self):
        self.assertEqual(bsg.build_graph({"elements": []}, LAT0, LON0), {"nodes": [], "edges": [], "streets": []})

    def test_projection_matches_to_local(self):
        e, n = bsg.to_local(LAT0 + 10 * M_LAT, LON0 + 20 * M_LON, LAT0, LON0)
        self.assertAlmostEqual(e, 20, places=6)
        self.assertAlmostEqual(n, 10, places=6)

    def test_committed_graphs_are_well_formed(self):
        out = Path(__file__).resolve().parent.parent / "web" / "prototype" / "streets"
        for city, (name, lat, lon) in bsg.CITIES.items():
            doc = json.loads((out / f"{city}.json").read_text())
            self.assertEqual((doc["city"], doc["name"], doc["lat"], doc["lon"]), (city, name, lat, lon))
            self.assertIn("OpenStreetMap", doc["source"])
            n = len(doc["nodes"]) // 2
            self.assertEqual(len(doc["nodes"]) % 2, 0)
            self.assertEqual(len(doc["edges"]) % 3, 0)
            limit = (bsg.RADIUS_M + 1) * 10
            self.assertTrue(all(abs(v) <= limit for v in doc["nodes"]), name)
            edges = doc["edges"]
            self.assertTrue(all(0 <= edges[i] < n and 0 <= edges[i + 1] < n and 0 <= edges[i + 2] < len(doc["streets"])
                                for i in range(0, len(edges), 3)), name)


if __name__ == "__main__":
    unittest.main()
