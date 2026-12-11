"""Read Superskills files as they were at a git commit, for tools that compare against history.

Paths in and out are relative to the Superskills root (the folder holding plugins/), even when
that root is a subfolder of a larger repository such as the Viper monorepo. A ref that ends in
``...`` means the merge base of that ref and HEAD, like ``git diff main...``: what a branch
changed, ignoring later commits on the base.
"""

from __future__ import annotations

import os
import subprocess
from dataclasses import dataclass
from pathlib import Path
from typing import Sequence

# A caller's GIT_DIR, GIT_WORK_TREE or GIT_INDEX_FILE (set inside git hooks, for example) would
# point git at another repository than the one holding the root, so they are dropped.
_REPOSITORY_ENV = ("GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_COMMON_DIR", "GIT_PREFIX")


class GitError(ValueError):
    """Raised when git is missing, the root is not in a checkout, or the ref does not resolve."""


def _git(cwd: Path, *args: str, stdin: bytes | None = None) -> bytes:
    env = {key: value for key, value in os.environ.items() if key not in _REPOSITORY_ENV}
    try:
        completed = subprocess.run(["git", *args], cwd=cwd, input=stdin, capture_output=True, env=env, check=False)
    except FileNotFoundError as error:
        raise GitError("git is not installed or not on PATH") from error
    if completed.returncode != 0:
        message = completed.stderr.decode("utf-8", "replace").strip()
        raise GitError(message or f"git {args[0]} exited with {completed.returncode}")
    return completed.stdout


@dataclass(frozen=True)
class GitSnapshot:
    repo: Path
    prefix: str
    commit: str
    ref: str

    @classmethod
    def open(cls, root: Path, ref: str) -> "GitSnapshot":
        if not ref.strip() or ref.startswith("-"):
            raise GitError(f"invalid git ref '{ref}'")
        try:
            toplevel, prefix = _git(root, "rev-parse", "--show-toplevel", "--show-prefix").decode("utf-8").split("\n")[:2]
        except GitError as error:
            raise GitError(f"{root} is not inside a git checkout ({error})") from error
        repo = Path(toplevel)
        base = ref[:-3] if ref.endswith("...") else ref
        try:
            commit = _git(repo, "rev-parse", "--verify", "--quiet", f"{base}^{{commit}}").decode("utf-8").strip()
        except GitError as error:
            raise GitError(
                f"git ref '{base}' does not name a commit in this checkout; fetch it first (for example "
                "git fetch origin main) or pass a branch, tag or commit that exists"
            ) from error
        if base != ref:
            commit = _git(repo, "merge-base", commit, "HEAD").decode("utf-8").strip()
        return cls(repo, prefix, commit, ref)

    def files(self, *folders: str) -> list[str]:
        """Every file under these root-relative folders at the commit."""
        pathspecs = [f"{self.prefix}{folder}" for folder in folders]
        listing = _git(self.repo, "ls-tree", "-r", "-z", "--name-only", self.commit, "--", *pathspecs)
        paths = [path for path in listing.decode("utf-8").split("\0") if path]
        return sorted(path[len(self.prefix) :] for path in paths if path.startswith(self.prefix))

    def read(self, paths: Sequence[str]) -> dict[str, str | None]:
        """Text of each root-relative path at the commit, or None where it did not exist as a file."""
        if not paths:
            return {}
        if any("\n" in path for path in paths):
            raise GitError("paths with newlines cannot be read from git")
        request = "".join(f"{self.commit}:{self.prefix}{path}\n" for path in paths).encode("utf-8")
        output = _git(self.repo, "cat-file", "--batch", stdin=request)
        texts: dict[str, str | None] = {}
        position = 0
        for path in paths:
            end = output.index(b"\n", position)
            header = output[position:end].decode("utf-8", "replace")
            position = end + 1
            fields = header.rsplit(" ", 2)
            if len(fields) != 3 or not fields[2].isdigit():
                texts[path] = None  # "<object> missing" or "<object> ambiguous"
                continue
            size = int(fields[2])
            blob = output[position : position + size]
            position += size + 1
            texts[path] = normalize(blob.decode("utf-8", "replace")) if fields[1] == "blob" else None
        return texts


def normalize(text: str) -> str:
    """Compare text the same way whatever line endings a checkout uses."""
    return text.replace("\r\n", "\n")
