#!/usr/bin/env python3
"""Run every repository check in order and stop at the first failure.

This is the one command to run before finishing a change, and the one CI runs::

    python3 tools/check.py                  # local: the spec cross-check is skipped if skills-ref is absent
    python3 tools/check.py --require-spec   # CI: skills-ref must be installed and pass

Steps, in order: generated adapters are in sync, tool unit tests, repository validation,
behavioral eval export, the Agent Skills reference validator, and smoke builds of the
claude.ai ZIPs and the live eval suite into a temporary directory (nothing under dist/
is touched). Size and coverage advisories are printed but never fail the run.
"""

from __future__ import annotations

import argparse
import os
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Sequence

DEFAULT_ROOT = Path(__file__).resolve().parents[1]


def steps(root: Path, require_spec: bool, scratch: Path) -> list[tuple[str, list[str]]]:
    tools = root / "tools"
    python = sys.executable
    spec = [python, str(tools / "check_spec.py"), "--root", str(root)]
    if not require_spec:
        spec.append("--skip-missing")
    return [
        ("generated adapters are in sync", [python, str(tools / "sync_adapters.py"), "--root", str(root), "--check"]),
        ("tool unit tests", [python, "-m", "unittest", "discover", "-s", "tests"]),
        ("repository validation", [python, str(tools / "validate_repo.py")]),
        ("behavioral eval export", [python, str(tools / "export_behavioral_evals.py"), "--check"]),
        ("Agent Skills specification", spec),
        (
            "claude.ai ZIP smoke build",
            [python, str(tools / "package_web_skills.py"), "--root", str(root), "--output", str(scratch / "claude-web")],
        ),
        (
            "live eval suite smoke build",
            [python, str(tools / "build_live_evals.py"), "--root", str(root), "--output", str(scratch / "live-evals")],
        ),
    ]


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--root", type=Path, default=DEFAULT_ROOT)
    parser.add_argument("--require-spec", action="store_true", help="Fail when skills-ref is not installed.")
    return parser


def main(argv: Sequence[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    root = args.root.resolve()
    grouped = os.environ.get("GITHUB_ACTIONS") == "true"
    with tempfile.TemporaryDirectory(prefix="superskills-check-") as scratch:
        plan = steps(root, args.require_spec, Path(scratch))
        for number, (label, command) in enumerate(plan, start=1):
            title = f"[{number}/{len(plan)}] {label}"
            print(f"::group::{title}" if grouped else f"\n== {title}", flush=True)
            completed = subprocess.run(command, cwd=root, check=False)
            if grouped:
                print("::endgroup::", flush=True)
            if completed.returncode != 0:
                print(f"check failed at step {number} ({label}); fix it and re-run tools/check.py", file=sys.stderr)
                return completed.returncode or 1
    print(f"\nall {len(plan)} checks passed")
    return 0


if __name__ == "__main__":
    sys.exit(main())
