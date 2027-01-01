"""Prints rust=true or rust=false: whether this CI run must run the Rust jobs.

Pull requests and pushes to main whose every changed file is on the safe list below skip the Rust jobs. A new
top-level folder, an ambiguous/force push, a manual workflow_dispatch, or any path nobody listed runs them.
Rust tests read data/, tests/saves/ and web/prototype/streets/, so those are not listed.
"""

import os
import subprocess
import sys

# Paths that no crate, Rust test or Rust CI step reads.
SAFE_PREFIXES = ("apps/", "docs/", "tests/web/", "web/")
SAFE_FILES = ("HANDOFF.md", "PROJECT.md", "README.md", ".gitignore")
# Exceptions inside the safe folders: Rust compiles these in with include_str!.
RUST_READS = ("web/prototype/streets/",)
ZERO_SHA = "0" * 40


def is_safe(path):
    if path.startswith(RUST_READS):
        return False
    return path in SAFE_FILES or path.startswith(SAFE_PREFIXES)


def needs_rust(event, paths):
    """`paths` is None when the changed files could not be listed."""
    if event not in ("pull_request", "push") or not paths:
        return True
    return not all(is_safe(p) for p in paths)


def _git_diff_paths(base_ref):
    result = subprocess.run(
        ["git", "diff", "--name-only", "--no-renames", "-z", base_ref, "HEAD"],
        capture_output=True,
        encoding="utf-8",
        errors="surrogateescape",  # a name that is not UTF-8 is still a changed file
    )
    if result.returncode != 0:
        print(result.stderr, file=sys.stderr)
        return None
    return [p for p in result.stdout.split("\0") if p]


def changed_paths(event="pull_request", before=None):
    if event == "pull_request":
        # HEAD is the pull request's merge commit; its first parent is the base branch.
        return _git_diff_paths("HEAD^1")
    if event == "push":
        if not before or before == ZERO_SHA:
            return None
        # Fail open if `before` is not in the shallow clone (e.g. force-push or deep multi-commit push).
        check = subprocess.run(
            ["git", "cat-file", "-e", f"{before}^{{commit}}"],
            capture_output=True,
        )
        if check.returncode != 0:
            return None
        return _git_diff_paths(before)
    return None


if __name__ == "__main__":
    event = os.environ.get("EVENT", "")
    before = os.environ.get("BEFORE", "")
    paths = changed_paths(event, before) if event in ("pull_request", "push") else None
    rust = needs_rust(event, paths)
    print(f"{event}: {len(paths or [])} changed files, rust={rust}", file=sys.stderr)
    print(f"rust={str(rust).lower()}")
