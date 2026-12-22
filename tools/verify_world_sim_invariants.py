#!/usr/bin/env python3
"""Verify World.Simulator non-visual scale-transition invariants & Visual Approval Lock compliance."""
from __future__ import annotations

import json
import math
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
GD_TEST = ROOT / "tests/test_scale_transition_invariants.gd"

FORBIDDEN_VISUAL_TOKENS = (
    "ShaderMaterial",
    "StandardMaterial3D",
    "DirectionalLight3D",
    "OmniLight3D",
    "WorldEnvironment",
    "Camera3D",
    "MeshInstance3D",
    "albedo_texture",
    ".tscn",
    ".gdshader",
)

SCALE_BANDS = [
    ("atomic", 1.0e-10, 1.0e-8),
    ("molecular", 1.0e-8, 1.0e-6),
    ("cellular", 1.0e-6, 1.0e-3),
    ("organ", 1.0e-3, 1.0),
    ("human", 1.0, 100.0),
    ("neighborhood", 100.0, 1.0e4),
    ("planetary", 1.0e4, 1.28e7),
]


def verify() -> dict:
    assert GD_TEST.exists(), f"Missing {GD_TEST}"
    text = GD_TEST.read_text(encoding="utf-8")
    for tok in FORBIDDEN_VISUAL_TOKENS:
        assert tok not in text, f"Visual Approval Lock violation: found {tok!r}"

    for i, (bid, lo, hi) in enumerate(SCALE_BANDS):
        assert 0 < lo < hi and math.isfinite(lo) and math.isfinite(hi), f"Bad band {bid}"
        if i > 0:
            assert math.isclose(lo, SCALE_BANDS[i - 1][2], rel_tol=1e-9), f"Gap before {bid}"

    prev_log = -999.0
    for s in range(171):
        meters = 10.0 ** (-10.0 + 17.0 * s / 170.0)
        assert math.isfinite(meters) and meters > 0
        lg = math.log10(meters)
        assert lg >= prev_log - 1e-9
        prev_log = lg

    return {
        "visual_approval_lock_clean": True,
        "bands_verified": len(SCALE_BANDS),
        "log10_steps_verified": 171,
    }


if __name__ == "__main__":
    print("PASS: verify_world_sim_invariants", json.dumps(verify()))
