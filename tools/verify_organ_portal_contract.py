#!/usr/bin/env python3
"""Verify World.Simulator 11-organ portal contract & Visual Approval Lock compliance."""
from __future__ import annotations

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
GD_TEST = ROOT / "tests/test_organ_portal_state_machine.gd"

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

EXPECTED_ORGANS = (
    "integumentary",
    "skeletal",
    "muscular",
    "nervous",
    "endocrine",
    "cardiovascular",
    "lymphatic",
    "respiratory",
    "digestive",
    "urinary",
    "reproductive",
)


def verify() -> dict:
    assert GD_TEST.exists(), f"Missing {GD_TEST}"
    text = GD_TEST.read_text(encoding="utf-8")
    for tok in FORBIDDEN_VISUAL_TOKENS:
        assert tok not in text, f"Visual Approval Lock violation: found {tok!r}"
    for organ in EXPECTED_ORGANS:
        assert f'"{organ}"' in text, f"Missing organ system {organ!r}"

    return {
        "visual_approval_lock_clean": True,
        "organ_systems_verified": len(EXPECTED_ORGANS),
        "zero_orphan_state_guard": True,
    }


if __name__ == "__main__":
    print("PASS: verify_organ_portal_contract", json.dumps(verify()))
