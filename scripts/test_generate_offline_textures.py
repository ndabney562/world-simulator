#!/usr/bin/env python3
"""Unit tests for scripts/generate_offline_textures.py."""

import struct
import tempfile
import unittest
from pathlib import Path

from generate_offline_textures import SPECS, generate_all


def read_png_dimensions(path: Path) -> tuple[int, int]:
    data = path.read_bytes()
    assert data[:8] == b"\x89PNG\r\n\x1a\n", f"Invalid PNG header in {path}"
    width, height = struct.unpack("!II", data[16:24])
    return width, height


class OfflineTexturesTests(unittest.TestCase):
    def test_generates_all_textures_with_valid_dimensions_and_meta(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            out_dir = Path(tmp) / "Resources" / "WorldSimTextures"
            written = generate_all(out_dir)
            self.assertEqual(set(written.keys()), set(SPECS.keys()))
            total_bytes = 0
            for name, (exp_w, exp_h) in SPECS.items():
                png = written[name]
                self.assertTrue(png.is_file())
                self.assertTrue((out_dir / f"{name}.png.meta").is_file())
                self.assertEqual(read_png_dimensions(png), (exp_w, exp_h))
                total_bytes += png.stat().st_size
            self.assertTrue((out_dir.parent / "WorldSimTextures.meta").is_file())
            self.assertLess(total_bytes, 4 * 1024 * 1024)


if __name__ == "__main__":
    unittest.main()
