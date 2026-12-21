#!/usr/bin/env python3
"""
Headless Godot 4.8 smoke + ADR-0052 scale-ladder monotonicity check for World.Simulator.
Zero visual edits — strictly verifies scene load and Scales.LADDER contract.
"""
import re, subprocess, sys
from pathlib import Path

ROOT = Path("/Users/noahdabney/AI.Stuff/Apps/World.Simulator/apps/godot")
SCALES = ROOT / "scripts" / "scales.gd"

# 1. Verify ADR-0052 scale ladder in scales.gd is strictly descending, contiguous, and covers BUILT_MIN..BUILT_MAX
scales_txt = SCALES.read_text()
planck_l = float(re.search(r"const\s+PLANCK_L\s*:=\s*([-0-9.]+)", scales_txt).group(1))
top_l = float(re.search(r"const\s+TOP_L\s*:=\s*([-0-9.]+)", scales_txt).group(1))
built_max = float(re.search(r"const\s+BUILT_MAX\s*:=\s*([-0-9.]+)", scales_txt).group(1))
built_min = float(re.search(r"const\s+BUILT_MIN\s*:=\s*([-0-9.]+)", scales_txt).group(1))

bands = []
for m in re.finditer(r'\[\s*(PLANCK_L|[-0-9.]+)\s*,\s*([-0-9.]+)\s*,\s*"([^"]+)"\s*,\s*(true|false)\s*\]', scales_txt):
    lo = planck_l if m.group(1) == "PLANCK_L" else float(m.group(1))
    hi = float(m.group(2))
    bands.append((lo, hi, m.group(3), m.group(4) == "true"))

assert len(bands) >= 12, f"Expected >=12 scale ladder bands, found {len(bands)}"
assert abs(bands[0][1] - top_l) < 1e-6, f"Top band hi {bands[0][1]} != TOP_L {top_l}"
assert abs(bands[-1][0] - planck_l) < 1e-6, f"Bottom band lo {bands[-1][0]} != PLANCK_L {planck_l}"
for i in range(len(bands)):
    assert bands[i][0] < bands[i][1], f"Inverted band: {bands[i]}"
    if i > 0:
        assert abs(bands[i][1] - bands[i - 1][0]) < 1e-6, f"Gap/overlap between {bands[i-1]} and {bands[i]}"
built_bands = [b for b in bands if b[3]]
assert len(built_bands) >= 7, f"Expected >=7 built bands, found {len(built_bands)}"
assert built_bands[0][1] >= built_max and built_bands[-1][0] <= built_min, "Built bands must span BUILT_MIN..BUILT_MAX"
print(
    f"[ADR-0052] OK: {len(bands)} contiguous descending bands ({len(built_bands)} built) covering L=[{built_min}, {built_max}]",
    flush=True,
)

# 2. Run headless Godot 4.8 scene load smoke test
r = subprocess.run(["/opt/homebrew/bin/godot", "--headless", "--path", str(ROOT), "--quit"], check=False)
print(f"World.Simulator Godot headless exit={r.returncode}", flush=True)
sys.exit(r.returncode)
