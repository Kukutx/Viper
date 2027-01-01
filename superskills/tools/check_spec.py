#!/usr/bin/env python3
"""Validate every Skill folder with the Agent Skills reference validator (``skills-ref``).

``tools/validate_repo.py`` enforces this repository's stricter rules; this check is an
independent cross-check against the specification's own implementation, so a rule this
repository forgot, or a spec change, still fails CI. Install the pinned validator with::

    python3 -m pip install --require-hashes -r tools/requirements-spec.txt
    python3 tools/check_spec.py
    python3 tools/check_spec.py --skip-missing   # succeed with a notice when skills-ref is absent
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path
from typing import Sequence

if __package__:
    from .layout import skill_dirs
else:
    from layout import skill_dirs

DEFAULT_ROOT = Path(__file__).resolve().parents[1]
# The interpreter that is running: Windows has no python3 command.
INSTALL_HINT = f'"{sys.executable}" -m pip install --require-hashes -r tools/requirements-spec.txt'


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--root", type=Path, default=DEFAULT_ROOT)
    parser.add_argument(
        "--skip-missing",
        action="store_true",
        help="Exit 0 with a notice when skills-ref is not installed (local runs); CI omits this flag.",
    )
    return parser


def main(argv: Sequence[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    try:
        from skills_ref.validator import validate  # type: ignore[import-not-found]
    except ImportError:
        message = f"skills-ref is not installed; install it with: {INSTALL_HINT}"
        if args.skip_missing:
            print(f"spec check skipped: {message}")
            return 0
        print(f"spec check failed: {message}", file=sys.stderr)
        return 1

    root = args.root.resolve()
    folders = skill_dirs(root)
    failures = 0
    for folder in folders:
        errors = validate(folder)
        if errors:
            failures += 1
            print(f"{folder.relative_to(root).as_posix()}:", file=sys.stderr)
            for error in errors:
                print(f"  - {error}", file=sys.stderr)
    if failures:
        print(f"spec check failed: {failures} of {len(folders)} Skills break the Agent Skills specification", file=sys.stderr)
        return 1
    print(f"spec check passed: {len(folders)} Skills match the Agent Skills specification (skills-ref)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
