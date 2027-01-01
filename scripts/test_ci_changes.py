"""Tests for ci_changes.py: a pull request skips the Rust jobs only when it cannot affect them."""

import os
import re
import subprocess
import sys
import tempfile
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
        self.assertFalse(cc.needs_rust("push", ["apps/a", "web/prototype/app.js", "docs/a.md"]))
        self.assertTrue(cc.needs_rust("push", ["apps/a", "core/Cargo.toml"]))
        self.assertTrue(cc.needs_rust("push", None))
        self.assertTrue(cc.needs_rust("push", []))
        self.assertTrue(cc.needs_rust("workflow_dispatch", ["apps/a"]))
        self.assertTrue(cc.needs_rust("pull_request", None))
        self.assertTrue(cc.needs_rust("pull_request", []))

    def test_push_changed_paths_handles_valid_zero_and_missing_before(self):
        with tempfile.TemporaryDirectory() as repo:
            def git(*args):
                return subprocess.run(
                    ["git", "-C", repo, "-c", "user.name=t", "-c", "user.email=t@example.com", *args],
                    check=True, capture_output=True, text=True,
                ).stdout.strip()
            git("init", "-q")
            (Path(repo) / "web").mkdir()
            (Path(repo) / "web" / "a.js").write_text("1\n")
            git("add", "web/a.js")
            git("commit", "-q", "-m", "base")
            base_sha = git("rev-parse", "HEAD")
            (Path(repo) / "web" / "a.js").write_text("2\n")
            git("add", "web/a.js")
            git("commit", "-q", "-m", "web change")
            before_cwd = os.getcwd()
            os.chdir(repo)
            try:
                self.assertEqual(cc.changed_paths("push", base_sha), ["web/a.js"])
                self.assertIsNone(cc.changed_paths("push", cc.ZERO_SHA))
                self.assertIsNone(cc.changed_paths("push", "deadbeef" * 5))
            finally:
                os.chdir(before_cwd)

    def test_every_file_rust_reads_outside_core_runs(self):
        """A new ../ reference that leaves core/ fails here until that path counts as a Rust change."""
        core = ROOT / "core"
        found = set()
        for source in core.rglob("*.rs"):
            if "target" in source.relative_to(core).parts:
                continue
            crate = next(p for p in source.parents if (p / "Cargo.toml").exists())
            for ref in re.findall(r"(?:\.\./)+[^\"{\s]*", source.read_text(encoding="utf-8")):
                # include_str! starts at the source file, CARGO_MANIFEST_DIR at the crate.
                for base in (source.parent, crate):
                    path = (base / ref).resolve()
                    if path.is_relative_to(ROOT) and not path.is_relative_to(core):
                        found.add(path.relative_to(ROOT).as_posix())
        self.assertIn("web/prototype/streets/1.json", found)
        self.assertIn("data/regions", found)
        for path in found:
            self.assertFalse(cc.is_safe(path if "." in path.rsplit("/", 1)[-1] else path + "/x"), path)

    def test_changed_paths_survive_a_name_that_is_not_utf8(self):
        with tempfile.TemporaryDirectory() as repo:
            def git(*args, **kwargs):
                return subprocess.run(["git", "-C", repo, "-c", "user.name=t", "-c", "user.email=t@example.com", *args],
                                      check=True, capture_output=True, **kwargs).stdout
            git("init", "-q")
            git("commit", "-q", "--allow-empty", "-m", "base")
            blob = git("hash-object", "-w", "--stdin", input=b"x").strip()
            git("update-index", "-z", "--index-info", input=b"100644 " + blob + b"\tcore/\xff.rs\0")
            git("commit", "-q", "-m", "odd name")
            before = os.getcwd()
            os.chdir(repo)
            try:
                paths = cc.changed_paths()
            finally:
                os.chdir(before)
        self.assertEqual(len(paths), 1)
        self.assertTrue(cc.needs_rust("pull_request", paths))


if __name__ == "__main__":
    unittest.main()
