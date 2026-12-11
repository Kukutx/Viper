"""The one pinned expectation of how many MCP tools, resources, prompts and Agent Skills XuanShu offers.

Every other test and smoke script compares against app.mcp.inventory(); when a tool, resource, prompt or skill is
added or removed, change PINNED here and run `python scripts/sync_inventory.py --write` to update the documents.
"""
from __future__ import annotations

import importlib.util
from pathlib import Path

from fastapi.testclient import TestClient

from app.main import app
from app.mcp import inventory, process_rpc

ROOT = Path(__file__).resolve().parents[1]
PINNED = {'mcp_tools': 34, 'mcp_resources': 18, 'mcp_prompts': 15, 'agent_skills': 18}


def _sync():
    spec = importlib.util.spec_from_file_location('sync_inventory', ROOT / 'scripts/sync_inventory.py')
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_inventory_is_pinned():
    assert inventory() == PINNED


def test_transports_report_the_inventory():
    counts = inventory()
    assert TestClient(app).get('/api/capabilities').json()['counts'] == counts
    for method, key, kind in (('tools/list', 'tools', 'mcp_tools'), ('resources/list', 'resources', 'mcp_resources'),
                              ('prompts/list', 'prompts', 'mcp_prompts')):
        assert len(process_rpc({'jsonrpc': '2.0', 'id': 1, 'method': method})['result'][key]) == counts[kind]


def test_documents_mention_the_live_inventory():
    sync = _sync()
    assert {'README.md', 'docs/MCP_INTEGRATION.md', 'static/index.html'} <= set(sync.DOCUMENTS)
    problems = sync.check(inventory())
    assert not problems, '\n' + '\n'.join(problems)
    found = {kind for name in sync.DOCUMENTS
             for _, _, kind in sync.mentions((ROOT / name).read_text(encoding='utf-8'))}
    assert found == set(PINNED)


def test_check_names_file_line_and_counts_and_write_fixes_them(tmp_path):
    sync = _sync()
    for name in sync.DOCUMENTS:
        (tmp_path / name).parent.mkdir(parents=True, exist_ok=True)
        (tmp_path / name).write_text('', encoding='utf-8')
    readme = ('Intro\n**7 Tools、2 Resources、3 Prompts、4 Skills**\n共 9 个 MCP 工具，`skills/` 5 个 Skill。\n'
              '回归记录（2026-10-10）：25 个 MCP 工具与 REST 一致。\n')
    (tmp_path / 'README.md').write_text(readme, encoding='utf-8')
    (tmp_path / 'static/index.html').write_text('<footer><span>1 MCP TOOLS</span><span>18 AGENT SKILLS</span></footer>\n',
                                                encoding='utf-8')
    problems = sync.check(PINNED, tmp_path)
    assert problems[0] == ('README.md:2: "7 Tools" says 7 MCP tools, the live inventory has 34 '
                           '(app.mcp.inventory()); run python scripts/sync_inventory.py --write')
    assert [p.split(': "')[0] for p in problems] == ['README.md:2'] * 4 + ['README.md:3'] * 2 + ['static/index.html:1']
    assert sync.write(PINNED, tmp_path) == ['README.md', 'static/index.html']
    assert (tmp_path / 'README.md').read_text(encoding='utf-8') == (
        'Intro\n**34 Tools、18 Resources、15 Prompts、18 Skills**\n共 34 个 MCP 工具，`skills/` 18 个 Skill。\n'
        '回归记录（2026-10-10）：25 个 MCP 工具与 REST 一致。\n')
    assert '<span>34 MCP TOOLS</span><span>18 AGENT SKILLS</span>' in (tmp_path / 'static/index.html').read_text(encoding='utf-8')
    assert sync.check(PINNED, tmp_path) == []
