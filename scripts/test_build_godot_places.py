import json
import unittest

import build_godot_places as b


class GodotPlacesTest(unittest.TestCase):
    def test_copy_is_current(self):
        want = b.render(b.SRC.read_text(encoding="utf-8"))
        self.assertEqual(b.OUT.read_text(encoding="utf-8"), want, "run python3 scripts/build_godot_places.py")

    def test_render_joins_country(self):
        src = "C\t0\tFRA\t2\t40000\tFrance\nP\t488566\t23522\t11000000\t10000000\t0\t1\tParis\t1,2\n"
        self.assertEqual(json.loads(b.render(src)), [[488566, 23522, 10000000, "Paris", "France"]])


if __name__ == "__main__":
    unittest.main()
