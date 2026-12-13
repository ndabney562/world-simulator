#!/usr/bin/env python3
"""Run the Unity 3D Tiles frame capture so that it can never hang.

It runs Unity in batch mode, because the GUI editor stops ticking while the Mac's screen is
locked. Unity GUI runs also stop on a modal dialog when a killed run left Temp/UnityLockfile or backup
scenes behind, and a stalled editor would hold the heavy-guard lock for hours. This wrapper:
1. moves a stale lockfile and backup scenes to the Trash first, when no Unity has the
   project open;
2. kills Unity if its log has no new lines for --idle seconds, or after --cap seconds.

Usage (wrap it in heavy-guard on a shared Mac):
  python3 scripts/capture_tiles_frames.py --out /tmp/tiles
Exit codes: Unity's own (0 ok, 2-5 see TilesFrameCapture.cs), 124 when the watchdog stopped it.
"""

import argparse
import os
import shutil
import subprocess
import sys
import time
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
PROJECT = REPO / "apps" / "unity"
UNITY = "/Applications/Unity/Hub/Editor/6000.3.26f1/Unity.app/Contents/MacOS/Unity"
WATCHDOG_EXIT = 124


def lock_holders(project):
    """PIDs holding Temp/UnityLockfile open (Unity keeps it open while it has the project)."""
    lock = Path(project) / "Temp" / "UnityLockfile"
    if not lock.exists():
        return []
    out = subprocess.run(["lsof", "-t", "--", str(lock)], capture_output=True, text=True).stdout
    return [int(pid) for pid in out.split() if pid.isdigit()]


def project_open_elsewhere(project, ps_output=None, holders=None):
    """True when a running Unity may have this project open. Errs on the side of "open".

    The lockfile owner is the reliable check. As a second check, ps lines are matched against
    the whole project path (ps does not quote arguments, so paths may contain spaces); a Unity
    started with a relative -projectPath cannot be resolved and counts as open.
    """
    if holders is None:
        holders = lock_holders(project)
    if holders:
        return True
    if ps_output is None:
        ps_output = subprocess.run(["ps", "-axo", "args"], capture_output=True, text=True).stdout
    target = str(Path(project).resolve())
    for line in ps_output.splitlines():
        if "Unity.app/Contents/MacOS/Unity" not in line or "-projectPath " not in line:
            continue
        arg = line.split("-projectPath ", 1)[1]
        if arg.startswith(target) and (len(arg) == len(target) or arg[len(target)] in " /"):
            return True
        if not arg.startswith("/"):
            return True
    return False


def clear_stale_temp(project, trash, open_elsewhere=False):
    """Move a stale lockfile and backup scenes out of Temp. Returns the moved names."""
    if open_elsewhere:
        return []
    temp = Path(project) / "Temp"
    moved = []
    stamp = time.strftime("%Y%m%d-%H%M%S")
    for name in ("UnityLockfile", "__Backupscenes"):
        item = temp / name
        if item.exists():
            Path(trash).mkdir(parents=True, exist_ok=True)
            shutil.move(str(item), str(Path(trash) / ("worldsim-" + stamp + "-" + name)))
            moved.append(name)
    return moved


def run_with_watchdog(cmd, log, idle, cap, poll=1.0, env=None):
    """Run cmd; kill it when log stops growing for idle seconds or after cap seconds."""
    start = time.monotonic()
    proc = subprocess.Popen(cmd, env=env)
    last_size, last_change = -1, start
    while proc.poll() is None:
        time.sleep(poll)
        now = time.monotonic()
        size = Path(log).stat().st_size if Path(log).exists() else 0
        if size != last_size:
            last_size, last_change = size, now
        reason = None
        if now - last_change > idle:
            reason = "no new log lines for %d s" % idle
        elif now - start > cap:
            reason = "over the %d s cap" % cap
        if reason:
            print("capture watchdog: " + reason + "; stopping Unity", flush=True)
            proc.terminate()
            try:
                proc.wait(timeout=15)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.wait()
            return WATCHDOG_EXIT
    return proc.returncode


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--out", required=True, help="folder for the PNG frames")
    parser.add_argument("--idle", type=int, default=600, help="seconds without new log lines")
    parser.add_argument("--cap", type=int, default=1800, help="hard limit in seconds")
    parser.add_argument("--log", default=str(REPO / "unity-capture.log"))
    args = parser.parse_args(argv)

    moved = clear_stale_temp(PROJECT, Path.home() / ".Trash", project_open_elsewhere(PROJECT))
    if moved:
        print("moved stale Unity files to the Trash: " + ", ".join(moved), flush=True)
    log = Path(args.log)
    if log.exists():
        log.unlink()
    # Batch mode: the GUI editor stops ticking while the Mac's screen is locked.
    env = dict(os.environ, WORLD_SIM_CAPTURE_EXIT="1", WORLD_SIM_CAPTURE_DIR=args.out,
               WORLD_SIM_STREAM_TILES_IN_BATCH="1")
    cmd = [UNITY, "-batchmode", "-projectPath", str(PROJECT), "-executeMethod",
           "WorldSim.EditorTools.TilesFrameCapture.Run", "-logFile", str(log)]
    code = run_with_watchdog(cmd, log, args.idle, args.cap, poll=5.0, env=env)
    print("capture exit=%d" % code, flush=True)
    return code


if __name__ == "__main__":
    sys.exit(main())
