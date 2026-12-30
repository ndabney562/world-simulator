"""Prints rust=true or rust=false: whether this CI run must run the Rust jobs.

Only a pull request whose every changed file is on the list below may skip them. A new top-level folder, or any
path nobody listed, runs them. Rust tests read data/, tests/saves/ and web/prototype/streets/, so those are not listed.
"""

import os
import subprocess
import sys

# Paths that no crate, Rust test or Rust CI step reads.
SAFE_PREFIXES = ("apps/", "docs/", "tests/web/", "web/")
SAFE_FILES = ("HANDOFF.md", "PROJECT.md", "README.md", ".gitignore")
# Exceptions inside the safe folders: Rust compiles these in with include_str!.
RUST_READS = ("web/prototype/streets/",)


def is_safe(path):
    if path.startswith(RUST_READS):
        return False
    return path in SAFE_FILES or path.startswith(SAFE_PREFIXES)


def needs_rust(event, paths):
    """`paths` is None when the changed files could not be listed."""
    if event != "pull_request" or not paths:
        return True
    return not all(is_safe(p) for p in paths)


def changed_paths():
    # HEAD is the pull request's merge commit; its first parent is the base branch. --no-renames lists both the old
    # and the new path, so moving a file out of core/ still counts as a core/ change.
    result = subprocess.run(
        ["git", "diff", "--name-only", "--no-renames", "-z", "HEAD^1", "HEAD"],
        capture_output=True,
        encoding="utf-8",
        errors="surrogateescape",  # a name that is not UTF-8 is still a changed file
    )
    if result.returncode != 0:
        print(result.stderr, file=sys.stderr)
        return None
    return [p for p in result.stdout.split("\0") if p]


if __name__ == "__main__":
    event = os.environ.get("EVENT", "")
    paths = changed_paths() if event == "pull_request" else None
    rust = needs_rust(event, paths)
    print(f"{event}: {len(paths or [])} changed files, rust={rust}", file=sys.stderr)
    print(f"rust={str(rust).lower()}")
