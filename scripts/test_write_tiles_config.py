import tempfile
import unittest
from pathlib import Path

import write_tiles_config as w


class WriteTilesConfigTests(unittest.TestCase):
    def test_token_is_embedded_as_one_js_string(self):
        with tempfile.TemporaryDirectory() as d:
            self.assertTrue(w.write(d, {w.ENV: ' abc"def '}))
            text = (Path(d) / 'tiles-config.js').read_text()
            self.assertIn('{ionToken: "abc\\"def"}', text)

    def test_without_the_variable_the_token_is_empty(self):
        with tempfile.TemporaryDirectory() as d:
            self.assertFalse(w.write(d, {}))
            self.assertIn('{ionToken: ""}', (Path(d) / 'tiles-config.js').read_text())


if __name__ == '__main__':
    unittest.main()
