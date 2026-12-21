#!/usr/bin/env python3
import subprocess, sys
r = subprocess.run(
    ["/opt/homebrew/bin/godot", "--headless", "--path", "/Users/noahdabney/AI.Stuff/Apps/World.Simulator/apps/godot", "--quit"],
    check=False,
)
print(f"World.Simulator Godot headless exit={r.returncode}", flush=True)
sys.exit(r.returncode)
