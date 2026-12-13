#!/usr/bin/env python3
"""Tests for capture_tiles_frames.py: stale Unity files are cleared and stalls end."""

import os
import sys
import tempfile
import time
import unittest
from pathlib import Path

import capture_tiles_frames as ctf


class ClearStaleTempTest(unittest.TestCase):
    def test_moves_lockfile_and_backup_scenes_to_trash(self):
        with tempfile.TemporaryDirectory() as d:
            project, trash = Path(d) / "unity", Path(d) / "trash"
            (project / "Temp" / "__Backupscenes").mkdir(parents=True)
            (project / "Temp" / "UnityLockfile").touch()
            (project / "Temp" / "Burst").mkdir()
            moved = ctf.clear_stale_temp(project, trash)
            self.assertEqual(moved, ["UnityLockfile", "__Backupscenes"])
            self.assertFalse((project / "Temp" / "UnityLockfile").exists())
            self.assertFalse((project / "Temp" / "__Backupscenes").exists())
            self.assertTrue((project / "Temp" / "Burst").exists())
            self.assertEqual(len(list(trash.iterdir())), 2)

    def test_leaves_files_when_unity_has_the_project_open(self):
        with tempfile.TemporaryDirectory() as d:
            project = Path(d) / "unity"
            (project / "Temp").mkdir(parents=True)
            (project / "Temp" / "UnityLockfile").touch()
            self.assertEqual(ctf.clear_stale_temp(project, Path(d) / "trash", open_elsewhere=True), [])
            self.assertTrue((project / "Temp" / "UnityLockfile").exists())

    def test_detects_unity_running_on_this_project(self):
        ps = ("/Applications/Unity/Hub/Editor/6000.3.26f1/Unity.app/Contents/MacOS/Unity "
              "-projectPath " + str(ctf.PROJECT) + " -executeMethod X\n")
        self.assertTrue(ctf.project_open_elsewhere(ctf.PROJECT, ps, holders=[]))
        self.assertFalse(ctf.project_open_elsewhere(ctf.PROJECT, "/bin/zsh\n", holders=[]))
        other = ps.replace(str(ctf.PROJECT), "/elsewhere/unity")
        self.assertFalse(ctf.project_open_elsewhere(ctf.PROJECT, other, holders=[]))

    def test_project_path_with_spaces_is_detected(self):
        with tempfile.TemporaryDirectory() as d:
            project = Path(d) / "My Projects" / "World Sim" / "unity"
            project.mkdir(parents=True)
            ps = ("/Applications/Unity/Hub/Editor/6000.3.26f1/Unity.app/Contents/MacOS/Unity "
                  "-projectPath " + str(project.resolve()) + " -logFile /tmp/x.log\n")
            self.assertTrue(ctf.project_open_elsewhere(project, ps, holders=[]))
            sibling = ps.replace(str(project.resolve()), str(project.resolve()) + "2")
            self.assertFalse(ctf.project_open_elsewhere(project, sibling, holders=[]))

    def test_relative_project_path_counts_as_open(self):
        ps = "/Applications/Unity/Hub/Editor/x/Unity.app/Contents/MacOS/Unity -projectPath apps/unity\n"
        self.assertTrue(ctf.project_open_elsewhere(ctf.PROJECT, ps, holders=[]))

    def test_lockfile_holder_means_open(self):
        self.assertTrue(ctf.project_open_elsewhere(ctf.PROJECT, "", holders=[4242]))

    def test_lsof_finds_a_process_holding_the_lockfile(self):
        with tempfile.TemporaryDirectory() as d:
            project = Path(d) / "with space" / "unity"
            (project / "Temp").mkdir(parents=True)
            lock = project / "Temp" / "UnityLockfile"
            lock.touch()
            self.assertEqual(ctf.lock_holders(project), [])
            with open(lock):
                self.assertIn(os.getpid(), ctf.lock_holders(project))


class WatchdogTest(unittest.TestCase):
    def test_kills_a_run_whose_log_stops_growing(self):
        with tempfile.TemporaryDirectory() as d:
            log = Path(d) / "log"
            start = time.monotonic()
            code = ctf.run_with_watchdog([sys.executable, "-c", "import time; time.sleep(60)"],
                                         log, idle=1, cap=60, poll=0.2)
            self.assertEqual(code, ctf.WATCHDOG_EXIT)
            self.assertLess(time.monotonic() - start, 20)

    def test_kills_a_run_over_the_cap_even_while_logging(self):
        with tempfile.TemporaryDirectory() as d:
            log = Path(d) / "log"
            script = "import time\nwhile True:\n open(%r,'a').write('x')\n time.sleep(0.1)\n" % str(log)
            code = ctf.run_with_watchdog([sys.executable, "-c", script], log, idle=5, cap=1, poll=0.2)
            self.assertEqual(code, ctf.WATCHDOG_EXIT)

    def test_passes_through_a_normal_exit_code(self):
        with tempfile.TemporaryDirectory() as d:
            code = ctf.run_with_watchdog([sys.executable, "-c", "raise SystemExit(3)"],
                                         Path(d) / "log", idle=5, cap=30, poll=0.1)
            self.assertEqual(code, 3)


if __name__ == "__main__":
    unittest.main()
