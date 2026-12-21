#!/usr/bin/env python3
"""
Headless Godot 4.8 smoke + ADR-0052 depth-band monotonic check for World.Simulator.
Zero visual edits — strictly verifies scene load and depth-band contract.
"""
import re, subprocess, sys
from pathlib import Path

ROOT = Path("/Users/noahdabney/AI.Stuff/Apps/World.Simulator/apps/godot")
HUD = ROOT / "scripts" / "hud.gd"
RIG = ROOT / "scripts" / "zoom_rig.gd"

# 1. Verify ADR-0052 depth-band thresholds are strictly descending and cover L_MIN..L_MAX
hud_txt = HUD.read_text()
rig_txt = RIG.read_text()
l_max = float(re.search(r"const\s+L_MAX\s*:=\s*([-0-9.]+)", rig_txt).group(1))
l_min = float(re.search(r"const\s+L_MIN\s*:=\s*([-0-9.]+)", rig_txt).group(1))
bands = [(float(m.group(1)), m.group(2)) for m in re.finditer(r'\[\s*([-0-9.]+)\s*,\s*"([^"]+)"', hud_txt)]
assert len(bands) >= 8, f"Expected >=8 ADR-0052 bands, found {len(bands)}"
for i in range(len(bands) - 1):
    assert bands[i][0] > bands[i + 1][0], f"Non-descending band order: {bands[i]} vs {bands[i+1]}"
assert bands[0][0] < l_max and bands[-1][0] < l_min, "Bands must span L_MIN..L_MAX"
print(f"[ADR-0052] OK: {len(bands)} strictly descending depth bands covering L=[{l_min}, {l_max}]", flush=True)

# 2. Run headless Godot 4.8 scene load smoke test
r = subprocess.run(["/opt/homebrew/bin/godot", "--headless", "--path", str(ROOT), "--quit"], check=False)
print(f"World.Simulator Godot headless exit={r.returncode}", flush=True)
sys.exit(r.returncode)
