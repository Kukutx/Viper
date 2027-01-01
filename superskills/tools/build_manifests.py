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
also fills two generated blocks between marker comments, so neither drifts from what it describes:

README.md        the category table: install name, Skill count and description of every plugin
docs/skills.md   the Skill index for people: per plugin, each Skill's folder link, SKILL.md H1 and
                 frontmatter description, with a marker linking to LICENSE.txt for adapted Skills

The Skill index is generated from frontmatter, not authored: the Router Catalog stays the only authored
catalog of individual Skills and the only one that routes.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path
from typing import Callable, Sequence

if __package__:
    from .generate_skill_yaml import skill_title
    from .layout import (
        ENTRYPOINT,
        PLUGIN_MANIFEST,
        PLUGIN_PREFIX,
        PLUGINS_DIR,
        SKILL_LICENSE_FILE,
        SKILLS_DIR,
        categories,
        skill_dirs,
    )
    from .validator_markdown import frontmatter
else:
    from generate_skill_yaml import skill_title
    from layout import (
        ENTRYPOINT,
        PLUGIN_MANIFEST,
        PLUGIN_PREFIX,
        PLUGINS_DIR,
        SKILL_LICENSE_FILE,
        SKILLS_DIR,
        categories,
        skill_dirs,
    )
    from validator_markdown import frontmatter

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
SKILL_INDEX = Path("docs") / "skills.md"
SKILL_INDEX_BEGIN = "<!-- BEGIN GENERATED: skill index (tools/build_manifests.py) -->"
SKILL_INDEX_END = "<!-- END GENERATED: skill index -->"
ADAPTED_MARK = "†"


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
    """Repository root that hosts read marketplaces from: the nearest folder with .git, else root.

    A source archive has no .git: there it is the nearest folder that already holds a marketplace.
    """
    for marker in (Path(".git"), CLAUDE_MARKETPLACE):
        for folder in (root, *root.parents):
            if (folder / marker).exists():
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


def _cell(value: object) -> str:
    """Text that stays inside one Markdown table cell."""
    return " ".join(str(value).split()).replace("|", "\\|")


def _skills_by_category(root: Path) -> dict[str, list[Path]]:
    grouped: dict[str, list[Path]] = {}
    for folder in skill_dirs(root):
        grouped.setdefault(folder.parent.parent.name, []).append(folder)
    return grouped


def render_plugin_table(root: Path) -> str:
    """Markdown table of every category plugin: install name, Skill count and description."""
    counts = {category: len(folders) for category, folders in _skills_by_category(root).items()}
    plugins = read_plugins(root)
    rows = [
        f"| `{category}` | `{manifest['name']}` | {counts.get(category, 0)} | {_cell(manifest['description'])} |"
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


def render_skill_index(root: Path) -> str:
    """One section per plugin with a row per Skill: folder link, SKILL.md H1 and description.

    Links are relative to docs/. Skills adapted from another project get a marker that links to the
    LICENSE.txt their folder ships with the upstream notices.
    """
    grouped = _skills_by_category(root)
    plugins = read_plugins(root)
    sections: list[str] = []
    adapted = 0
    for category, manifest in plugins:
        folders = grouped.get(category, [])
        sections += [
            "",
            f"## {category}",
            "",
            f"`{manifest['name']}` · {len(folders)} 个 Skill · {_cell(manifest['description'])}",
            "",
            "| Skill | 标题 | 描述 |",
            "| --- | --- | --- |",
        ]
        for folder in folders:
            text = folder.joinpath(ENTRYPOINT).read_text(encoding="utf-8")
            metadata, _ = frontmatter(text)
            target = f"../{PLUGINS_DIR}/{category}/{SKILLS_DIR}/{folder.name}"
            name = f"[`{folder.name}`]({target}/)"
            if (folder / SKILL_LICENSE_FILE).is_file():
                adapted += 1
                name += f" [{ADAPTED_MARK}]({target}/{SKILL_LICENSE_FILE})"
            title = skill_title(text, folder.name)
            sections.append(f"| {name} | {_cell(title)} | {_cell(metadata.get('description', ''))} |")
    total = sum(len(folders) for folders in grouped.values())
    contents = " · ".join(f"[{category}](#{category})" for category, _ in plugins)
    return "\n".join(
        [
            f"共 {len(plugins)} 个插件、{total} 个 Skill。标 {ADAPTED_MARK} 的 {adapted} 个改编自其他项目，"
            f"{ADAPTED_MARK} 链接到随 Skill 分发的 `{SKILL_LICENSE_FILE}`（上游许可声明）。",
            "",
            contents,
            *sections,
        ]
    )


def _refreshed(root: Path, relative: Path, begin: str, end: str, render: Callable[[Path], str]) -> str | None:
    """A document with its generated block re-rendered, or None when the document does not exist."""
    path = root / relative
    if not path.is_file():
        return None
    text = path.read_text(encoding="utf-8")
    start, stop = text.find(begin), text.find(end)
    if start < 0 or stop < start:
        raise ManifestError(f"{relative.as_posix()}: generated block markers are missing or out of order")
    return text[: start + len(begin)] + "\n" + render(root) + "\n" + text[stop:]


def expected_readme(root: Path) -> str | None:
    """README.md with its plugin table refreshed, or None when there is no README."""
    return _refreshed(root, README, README_BEGIN, README_END, render_plugin_table)


def expected_skill_index(root: Path) -> str | None:
    """docs/skills.md with its Skill index refreshed, or None when there is no such file."""
    return _refreshed(root, SKILL_INDEX, SKILL_INDEX_BEGIN, SKILL_INDEX_END, render_skill_index)


def expected_documents(root: Path) -> dict[Path, str]:
    """Every generated document that exists, keyed by path relative to root."""
    documents = {README: expected_readme(root), SKILL_INDEX: expected_skill_index(root)}
    return {relative: content for relative, content in documents.items() if content is not None}


def _stale(root: Path, relative: Path, expected: str | None) -> list[str]:
    if expected is None or (root / relative).read_text(encoding="utf-8") == expected:
        return []
    return [relative.as_posix()]


def stale_readme(root: Path) -> list[str]:
    return _stale(root, README, expected_readme(root))


def stale_skill_index(root: Path) -> list[str]:
    return _stale(root, SKILL_INDEX, expected_skill_index(root))


def stale_documents(root: Path) -> list[str]:
    """Generated documents whose block is out of date: README.md, docs/skills.md."""
    return [
        relative.as_posix()
        for relative, content in expected_documents(root).items()
        if (root / relative).read_text(encoding="utf-8") != content
    ]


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
        (root / PLUGINS_DIR / category / PLUGIN_MANIFEST).write_text(render(manifest), encoding="utf-8", newline="\n")


def write_manifests(root: Path) -> None:
    repo = marketplace_root(root)
    for relative, content in expected_manifests(root).items():
        path = repo / relative
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content, encoding="utf-8", newline="\n")
    for relative, content in expected_documents(root).items():
        (root / relative).write_text(content, encoding="utf-8", newline="\n")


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
            stale = stale_manifests(root) + stale_documents(root)
            if stale:
                print(f"generated files are out of date: {stale}; run python tools/sync_adapters.py", file=sys.stderr)
                return 1
            print("marketplace manifests, the README plugin table and docs/skills.md are up to date")
            return 0
        if args.version:
            set_version(root, args.version)
        write_manifests(root)
    except ManifestError as exc:
        print(f"manifest build failed: {exc}", file=sys.stderr)
        return 1
    print(f"marketplace manifests and generated documents written for {len(read_plugins(root))} plugins")
    return 0


if __name__ == "__main__":
    sys.exit(main())
