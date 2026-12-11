#!/usr/bin/env python3
"""Generate the Superskills entries of both plugin marketplaces from plugins/<category>/plugin.json.

<repo>/.claude-plugin/marketplace.json     Claude Code
<repo>/.agents/plugins/marketplace.json    Codex and ChatGPT

Superskills lives in a folder of the Viper monorepo, and hosts read a marketplace only at the root of a
repository, so both files sit at the repository root (the nearest folder with .git, or the Superskills root
when there is none). They are shared with the other projects of the repository: this tool owns only the
entries named superskills-*, keeps every other entry and the file's own header, and writes plugin sources
relative to the repository root.

Each plugin.json is the only authored copy of a plugin's name, version and description. The same data
also fills the category table in README.md between the generated-block markers, so the README never
drifts from the plugins it describes (the Router Catalog stays the only list of individual Skills).
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path
from typing import Sequence

if __package__:
    from .layout import PLUGIN_MANIFEST, PLUGIN_PREFIX, PLUGINS_DIR, categories, skill_dirs
else:
    from layout import PLUGIN_MANIFEST, PLUGIN_PREFIX, PLUGINS_DIR, categories, skill_dirs

DEFAULT_ROOT = Path(__file__).resolve().parents[1]
CLAUDE_MARKETPLACE = Path(".claude-plugin") / "marketplace.json"
CODEX_MARKETPLACE = Path(".agents") / "plugins" / "marketplace.json"
MARKETPLACE_NAME = "viper"
MARKETPLACE_DESCRIPTION = "Plugins and Agent Skills from Kukutx/Viper."
OWNER = {"name": "Kukutx", "url": "https://github.com/Kukutx"}
CODING_CATEGORIES = {"development", "ecommerce", "meta"}
VERSION_RE = re.compile(r"^\d+\.\d+\.\d+$")
README = Path("README.md")
README_BEGIN = "<!-- BEGIN GENERATED: plugin table (tools/build_manifests.py) -->"
README_END = "<!-- END GENERATED: plugin table -->"


class ManifestError(ValueError):
    """Raised when plugin manifests cannot be read or generated."""


def read_plugins(root: Path) -> list[tuple[str, dict[str, str]]]:
    plugins: list[tuple[str, dict[str, str]]] = []
    for category in categories(root):
        path = root / PLUGINS_DIR / category / PLUGIN_MANIFEST
        try:
            plugins.append((category, json.loads(path.read_text(encoding="utf-8"))))
        except (OSError, json.JSONDecodeError) as error:
            raise ManifestError(f"{path.relative_to(root).as_posix()}: unreadable plugin manifest ({error})") from error
    if not plugins:
        raise ManifestError("no plugins found")
    return plugins


def render(payload: dict[str, object]) -> str:
    return json.dumps(payload, ensure_ascii=False, indent=2) + "\n"


def marketplace_root(root: Path) -> Path:
    """Repository root that hosts read marketplaces from: the nearest folder with .git, else root."""
    for folder in (root, *root.parents):
        if (folder / ".git").exists():
            return folder
    return root


def _merge(existing_path: Path, header: dict[str, object], ours: list[dict[str, object]]) -> str:
    """Keep the existing file's header and foreign entries; replace the superskills-* entries."""
    payload: dict[str, object] = dict(header)
    if existing_path.is_file():
        try:
            existing = json.loads(existing_path.read_text(encoding="utf-8"))
        except json.JSONDecodeError as error:
            raise ManifestError(f"{existing_path}: unreadable marketplace ({error})") from error
        if not isinstance(existing, dict) or not isinstance(existing.get("plugins", []), list):
            raise ManifestError(f"{existing_path}: marketplace must be an object with a plugins list")
        payload = dict(existing)
    others = [
        entry
        for entry in payload.get("plugins", [])
        if not str(entry.get("name", "")).startswith(PLUGIN_PREFIX)
    ]
    payload["plugins"] = others + ours
    return render(payload)


def expected_manifests(root: Path) -> dict[Path, str]:
    """Expected marketplace contents, keyed by path relative to marketplace_root(root)."""
    plugins = read_plugins(root)
    repo = marketplace_root(root)
    prefix = root.relative_to(repo) / PLUGINS_DIR

    def source(category: str) -> str:
        return f"./{(prefix / category).as_posix()}"

    claude_plugins: list[dict[str, object]] = [
        {
            "name": manifest["name"],
            "description": manifest["description"],
            "source": source(category),
            "strict": False,
        }
        for category, manifest in plugins
    ]
    codex_plugins: list[dict[str, object]] = [
        {
            "name": manifest["name"],
            "source": {"source": "local", "path": source(category)},
            "policy": {"installation": "AVAILABLE", "authentication": "ON_INSTALL"},
            "category": "Coding" if category in CODING_CATEGORIES else "Productivity",
        }
        for category, manifest in plugins
    ]
    claude_header = {"name": MARKETPLACE_NAME, "description": MARKETPLACE_DESCRIPTION, "owner": OWNER}
    codex_header = {"name": MARKETPLACE_NAME, "interface": {"displayName": "Viper"}}
    return {
        CLAUDE_MARKETPLACE: _merge(repo / CLAUDE_MARKETPLACE, claude_header, claude_plugins),
        CODEX_MARKETPLACE: _merge(repo / CODEX_MARKETPLACE, codex_header, codex_plugins),
    }


def render_plugin_table(root: Path) -> str:
    """Markdown table of every category plugin: install name, Skill count and description."""
    counts: dict[str, int] = {}
    for folder in skill_dirs(root):
        category = folder.parent.parent.name
        counts[category] = counts.get(category, 0) + 1
    plugins = read_plugins(root)
    rows = [
        f"| `{category}` | `{manifest['name']}` | {counts.get(category, 0)} | "
        f"{str(manifest['description']).replace('|', '\\|')} |"
        for category, manifest in plugins
    ]
    total = sum(counts.values())
    return "\n".join(
        [
            "| 分类 | 插件 | Skill 数 | 内容 |",
            "| --- | --- | ---: | --- |",
            *rows,
            "",
            f"共 {len(plugins)} 个插件、{total} 个 Skill，版本 {plugins[0][1].get('version', '?')}。",
        ]
    )


def expected_readme(root: Path) -> str | None:
    """README.md with its generated block refreshed, or None when the README has no such block."""
    path = root / README
    if not path.is_file():
        return None
    text = path.read_text(encoding="utf-8")
    start, end = text.find(README_BEGIN), text.find(README_END)
    if start < 0 or end < start:
        raise ManifestError(f"{README}: generated plugin table markers are missing or out of order")
    return text[: start + len(README_BEGIN)] + "\n" + render_plugin_table(root) + "\n" + text[end:]


def stale_readme(root: Path) -> list[str]:
    expected = expected_readme(root)
    if expected is None or (root / README).read_text(encoding="utf-8") == expected:
        return []
    return [README.as_posix()]


def stale_manifests(root: Path) -> list[str]:
    stale: list[str] = []
    repo = marketplace_root(root)
    for relative, content in expected_manifests(root).items():
        path = repo / relative
        if not path.is_file() or path.read_text(encoding="utf-8") != content:
            stale.append(relative.as_posix())
    return stale


def set_version(root: Path, version: str) -> None:
    if not VERSION_RE.fullmatch(version):
        raise ManifestError(f"version must be MAJOR.MINOR.PATCH, got '{version}'")
    for category, manifest in read_plugins(root):
        manifest["version"] = version
        (root / PLUGINS_DIR / category / PLUGIN_MANIFEST).write_text(render(manifest), encoding="utf-8")


def write_manifests(root: Path) -> None:
    repo = marketplace_root(root)
    for relative, content in expected_manifests(root).items():
        path = repo / relative
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content, encoding="utf-8")
    readme = expected_readme(root)
    if readme is not None:
        (root / README).write_text(readme, encoding="utf-8")


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=DEFAULT_ROOT)
    parser.add_argument("--version", help="Set this version on every plugin before generating.")
    parser.add_argument("--check", action="store_true", help="Fail when a generated manifest is out of date.")
    return parser


def main(argv: Sequence[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    root = args.root.resolve()
    try:
        if args.check:
            stale = stale_manifests(root) + stale_readme(root)
            if stale:
                print(f"marketplace manifests are out of date: {stale}; run python tools/build_manifests.py", file=sys.stderr)
                return 1
            print("marketplace manifests and the README plugin table are up to date")
            return 0
        if args.version:
            set_version(root, args.version)
        write_manifests(root)
    except ManifestError as exc:
        print(f"manifest build failed: {exc}", file=sys.stderr)
        return 1
    print(f"marketplace manifests written for {len(read_plugins(root))} plugins")
    return 0


if __name__ == "__main__":
    sys.exit(main())
