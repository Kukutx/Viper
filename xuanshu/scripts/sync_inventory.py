"""Check (or, with --write, rewrite) the MCP tool/resource/prompt and Agent Skill counts the documents mention.

The numbers come from app.mcp.inventory(), which counts the live registries. A line that carries a date in brackets,
such as a dated regression record "（2026-10-10）", describes that day and is left as it is.

    python scripts/sync_inventory.py           # list mentions that disagree; exit 1 if any
    python scripts/sync_inventory.py --write   # rewrite them
"""
from __future__ import annotations

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DOCUMENTS = ('README.md', 'docs/MCP_INTEGRATION.md', 'docs/architecture.md', 'static/index.html')
_END = r'(?![A-Za-z])'
KINDS = {
    'mcp_tools': rf'(?:MCP\s+)?(?:Tools?|TOOLS|callable tools){_END}|(?:MCP\s+)?工具',
    'mcp_resources': rf'(?:Markdown\s+|rule\s+)?(?:Resources?|RESOURCES|resources){_END}|资源',
    'mcp_prompts': rf'(?:Prompts?|PROMPTS|prompt templates){_END}|提示',
    'agent_skills': rf'(?:Agent\s+|AGENT\s+)?(?:Skills?|SKILLS){_END}|技能',
}
LABELS = {'mcp_tools': 'MCP tools', 'mcp_resources': 'MCP resources', 'mcp_prompts': 'MCP prompts',
          'agent_skills': 'Agent Skills'}
MENTION = re.compile(r'(?<![\d.])(?P<count>\d+)(?P<gap>\s*(?:个\s*)?)(?:'
                     + '|'.join(f'(?P<{kind}>{pattern})' for kind, pattern in KINDS.items()) + ')')
DATED = re.compile(r'[（(]\d{4}-\d{2}-\d{2}[）)]')


def mentions(text: str):
    """(line number, match, kind) for every count mention on an undated line."""
    for number, line in enumerate(text.splitlines(), 1):
        if DATED.search(line):
            continue
        for match in MENTION.finditer(line):
            yield number, match, next(kind for kind in KINDS if match.group(kind))


def check(inventory: dict[str, int], root: Path = ROOT) -> list[str]:
    """One message per mention that disagrees with the inventory."""
    problems = []
    for name in DOCUMENTS:
        for number, match, kind in mentions((root / name).read_text(encoding='utf-8')):
            if int(match.group('count')) != inventory[kind]:
                problems.append(f'{name}:{number}: "{match.group(0)}" says {match.group("count")} {LABELS[kind]}, '
                                f'the live inventory has {inventory[kind]} (app.mcp.inventory()); '
                                'run python scripts/sync_inventory.py --write')
    return problems


def write(inventory: dict[str, int], root: Path = ROOT) -> list[str]:
    """Rewrite every disagreeing mention; returns the files changed."""
    changed = []
    for name in DOCUMENTS:
        path = root / name
        text = path.read_text(encoding='utf-8')
        lines = text.split('\n')
        for i, line in enumerate(lines):
            if DATED.search(line):
                continue
            lines[i] = MENTION.sub(lambda m: str(inventory[next(k for k in KINDS if m.group(k))]) + m.group(0)[len(m.group('count')):], line)
        updated = '\n'.join(lines)
        if updated != text:
            path.write_text(updated, encoding='utf-8')
            changed.append(name)
    return changed


def main(argv: list[str]) -> int:
    sys.path.insert(0, str(ROOT))
    from app.mcp import inventory
    counts = inventory()
    if '--write' in argv:
        changed = write(counts)
        print('updated: ' + ', '.join(changed) if changed else 'all mentions already match', counts)
        return 0
    problems = check(counts)
    print('\n'.join(problems) if problems else f'all mentions match {counts}')
    return 1 if problems else 0


if __name__ == '__main__':
    raise SystemExit(main(sys.argv[1:]))
