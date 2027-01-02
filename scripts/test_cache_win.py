"""Tests for CACHE WIN CI workflow caching and Godot OSM disk cache contracts."""

import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CI_YML = ROOT / ".github" / "workflows" / "ci.yml"
CITY_GD = ROOT / "apps" / "godot" / "scripts" / "city_level.gd"


def _job_block(text: str, job_name: str) -> str:
    pattern = re.compile(rf"^  {re.escape(job_name)}:\n(.*?)(?=^  [a-z0-9_-]+:\n|\Z)", re.M | re.S)
    m = pattern.search(text)
    if not m:
        raise AssertionError(f"Job {job_name!r} not found in ci.yml")
    return m.group(1)


class CacheWinContractTest(unittest.TestCase):
    def test_ci_shared_rust_cache_and_lookup_only_guardrail(self):
        text = CI_YML.read_text(encoding="utf-8")
        rust_job = _job_block(text, "rust")
        week_job = _job_block(text, "rust-mac-week")

        self.assertIn("uses: Swatinem/rust-cache@v2", rust_job)
        self.assertIn('shared-key: "ws-rust-core"', rust_job)
        self.assertNotIn("save-if: false", rust_job)
        self.assertNotIn("lookup-only: true", rust_job)

        self.assertIn("uses: Swatinem/rust-cache@v2", week_job)
        self.assertIn('shared-key: "ws-rust-core"', week_job)
        self.assertIn("save-if: false", week_job)
        self.assertNotIn("lookup-only: true", week_job)

    def test_ci_rustup_toolchain_cache_with_verification_and_distinct_keys(self):
        text = CI_YML.read_text(encoding="utf-8")
        rust_job = _job_block(text, "rust")
        week_job = _job_block(text, "rust-mac-week")

        for job in (rust_job, week_job):
            self.assertIn("uses: actions/cache@v4", job)
            self.assertIn("path: ~/.rustup/toolchains", job)
            self.assertIn("${{ hashFiles('core/rust-toolchain.toml') }}", job)
            self.assertIn("steps.rustup-cache.outputs.cache-hit", job)
            self.assertIn("rustc --version", job)
            self.assertIn("rustup toolchain install", job)

        self.assertIn("-clippy-rustfmt", rust_job)
        self.assertIn("cargo clippy --version", rust_job)
        self.assertIn("-minimal", week_job)
        self.assertNotIn("-clippy-rustfmt", week_job)

    def test_city_level_osm_cache_constants_and_guardrails(self):
        gd = CITY_GD.read_text(encoding="utf-8")
        self.assertIn("const OSM_TILEJSON_TTL_S := 86400", gd)
        self.assertIn("const OSM_DISK_MAX_FILES := 250", gd)
        self.assertIn("const OSM_DISK_MAX_BYTES := 64 * 1024 * 1024", gd)
        self.assertIn("401, 403, 404, 410", gd)
        self.assertIn('fname.ends_with(".pbf")', gd)


if __name__ == "__main__":
    unittest.main()
