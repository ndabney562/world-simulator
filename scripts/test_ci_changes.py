"""Tests for ci_changes.py: a pull request skips the Rust jobs only when it cannot affect them."""

import re
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import ci_changes as cc  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent


class NeedsRust(unittest.TestCase):
    def test_app_web_and_docs_changes_skip(self):
        self.assertFalse(cc.needs_rust("pull_request", ["apps/godot/main.gd", "web/prototype/app.js", "docs/a.md"]))

    def test_one_other_file_runs(self):
        for path in ("core/Cargo.toml", "data/places/places.tsv", "tests/saves/a.wssave", ".github/workflows/ci.yml",
                     "scripts/check_core_deps.py", "web/prototype/streets/1.json", "new-folder/x"):
            self.assertTrue(cc.needs_rust("pull_request", ["apps/a", path]), path)

    def test_main_manual_and_unknown_run(self):
        self.assertTrue(cc.needs_rust("push", ["apps/a"]))
        self.assertTrue(cc.needs_rust("workflow_dispatch", ["apps/a"]))
        self.assertTrue(cc.needs_rust("pull_request", None))
        self.assertTrue(cc.needs_rust("pull_request", []))

    def test_every_file_rust_reads_outside_core_runs(self):
        """A new ../../../<path> in a Rust file fails here until that path counts as a Rust change."""
        found = set()
        for source in (ROOT / "core").rglob("*.rs"):
            if "target" in source.parts:
                continue
            for path in re.findall(r"(?:\.\./){3,}([^\"{]+)", source.read_text(encoding="utf-8")):
                found.add(path)
        self.assertTrue(found)
        for path in found:
            self.assertFalse(cc.is_safe(path if "." in path.rsplit("/", 1)[-1] else path.rstrip("/") + "/x"), path)


if __name__ == "__main__":
    unittest.main()
