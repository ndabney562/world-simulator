import json
import tempfile
import unittest
from pathlib import Path

import build_godot_land as b


def square(x0, y0, x1, y1):
    return {"type": "Feature", "geometry": {"type": "Polygon", "coordinates": [[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]]}}


class GodotLandTest(unittest.TestCase):
    def test_clip_keeps_the_part_inside(self):
        c = b.clip([(-1.0, -1.0), (3.0, -1.0), (3.0, 3.0), (-1.0, 3.0)], 0, 0, 1, 1)
        self.assertAlmostEqual(abs(b.area(c)), 1.0)
        self.assertTrue(all(0 <= x <= 1 and 0 <= y <= 1 for x, y in c))

    def test_quantize_is_tile_local_and_drops_repeats(self):
        q = b.quantize([(10.0, 20.0), (10.5, 20.0), (10.5, 20.0), (10.5, 20.25), (10.0, 20.0)], 10, 20)
        self.assertEqual(q, [(0, 0), (b.Q // 2, 0), (b.Q // 2, b.Q // 4)])

    def test_all_land_tiles_go_in_full(self):
        # A 3 x 2 degree block of land: every 1-degree tile is full, none has an outline.
        data = b.build({"features": [square(10, 40, 13, 42)]})
        self.assertEqual(sorted(data["full"]), [[40, 10], [40, 11], [40, 12], [41, 10], [41, 11], [41, 12]])
        self.assertEqual(data["tiles"], {})

    def test_coast_tiles_keep_their_outline(self):
        # Half a tile of land: the tile has one ring covering half its area.
        data = b.build({"features": [square(5.0, -3.0, 5.5, -2.0)]})
        self.assertEqual(data["full"], [])
        rings = data["tiles"]["-3,5"]
        pts = [(rings[0][i], rings[0][i + 1]) for i in range(0, len(rings[0]), 2)]
        self.assertAlmostEqual(abs(b.area(pts)), b.Q * b.Q / 2)

    def test_lakes_are_a_layer_of_their_own(self):
        # Land does not cut out lakes (Natural Earth's land fills Lake Michigan), so a lake inside an
        # all-land tile keeps the tile full and goes in the lake layer.
        data = b.build({"features": [square(10, 40, 11, 41)]}, {"features": [square(10.25, 40.25, 10.75, 40.75)]})
        self.assertEqual(data["full"], [[40, 10]])
        rings = data["lakes"]["40,10"]
        pts = [(rings[0][i], rings[0][i + 1]) for i in range(0, len(rings[0]), 2)]
        self.assertAlmostEqual(abs(b.area(pts)), b.Q * b.Q / 4)
        self.assertEqual(b.build({"features": [square(10, 40, 11, 41)]})["lakes"], {})

    def test_written_file_is_json_one_tile_per_line(self):
        data = b.build({"features": [square(0, 0, 1, 1), square(2.0, 0.0, 2.5, 0.5)]}, {"features": [square(0.2, 0.2, 0.4, 0.4)]})
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / "land.json"
            b.write(data, p)
            self.assertEqual(json.loads(p.read_text()), json.loads(json.dumps(data)))
            self.assertEqual(sum(1 for line in p.read_text().splitlines() if line.startswith('  "')), len(data["tiles"]) + len(data["lakes"]))


if __name__ == "__main__":
    unittest.main()
