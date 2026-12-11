"""Shared tables, formulas and the tool registry live in one place each."""
from __future__ import annotations

import re
from datetime import date, datetime
from pathlib import Path
from zoneinfo import ZoneInfo

from fastapi.testclient import TestClient

from app.chat import PARTNER_TOOLS, SHARED_TOOLS, SPECIALISTS
from app.ganzhi import BRANCHES, SEXAGENARY, STEMS, day_index, sexagenary_by_pair, sexagenary_index, year_index
from app.localtime import day_exists, day_start, local_time_issue
from app.main import app
from app.mcp import TOOL_DEFS, TOOL_RULES
from app.tools import BY_NAME, REGISTRY, REST_TOOLS

APP = Path(__file__).resolve().parents[1] / 'app'


def _sources_with(pattern: str) -> set[str]:
    return {path.name for path in APP.glob('*.py') if re.search(pattern, path.read_text(encoding='utf-8'))}


def test_cycle_tables_and_formulas_are_defined_once():
    assert _sources_with('甲乙丙丁戊己庚辛壬癸') == {'ganzhi.py'}
    assert _sources_with('子丑寅卯辰巳午未申酉戌亥') == {'ganzhi.py'}
    assert _sources_with(r"'正月', '二月'") == {'ganzhi.py'}
    assert _sources_with(r'\b1984\b') == {'ganzhi.py'}
    assert _sources_with(r'date\(2000, *1, *1\)') == {'ganzhi.py'}
    assert _sources_with(r'\(\w+ - 4\) % 1[02]') == set()
    assert _sources_with('ZoneInfoNotFoundError') == {'localtime.py'}
    assert _sources_with(r"'建', *'除'|建除满平定执破危成收开闭") == {'workflows.py'}


def test_cycle_helpers():
    assert all(SEXAGENARY[sexagenary_by_pair(i % 10, i % 12)] == SEXAGENARY[i] == STEMS[i % 10] + BRANCHES[i % 12] for i in range(60))
    assert all(sexagenary_index(text) == i for i, text in enumerate(SEXAGENARY))
    assert SEXAGENARY[day_index(date(2000, 1, 1))] == '戊午' and SEXAGENARY[day_index(date(2024, 2, 10))] == '甲辰'
    assert SEXAGENARY[year_index(1984)] == '甲子' and SEXAGENARY[year_index(2026)] == '丙午'


def test_local_clock_helpers():
    new_york, berlin, apia = ZoneInfo('America/New_York'), ZoneInfo('Europe/Berlin'), ZoneInfo('Pacific/Apia')
    assert local_time_issue(datetime(2026, 3, 8, 2, 30), new_york) == 'skipped'
    assert local_time_issue(datetime(2026, 10, 25, 2, 30), berlin) == 'repeated'
    assert local_time_issue(datetime(2026, 10, 25, 4, 30), berlin) is None
    assert not day_exists(date(2011, 12, 30), apia) and day_exists(date(2011, 12, 31), apia)
    assert day_start(ZoneInfo('America/Sao_Paulo'), date(2018, 11, 4)).isoformat() == '2018-11-04T03:00:00+00:00'


def test_mcp_rest_and_chat_lists_come_from_the_registry():
    assert [tool['name'] for tool in TOOL_DEFS] == [tool.name for tool in REGISTRY]
    assert set(TOOL_RULES) == {tool.name for tool in REGISTRY if tool.rules}
    posts = {route.path: route.name for route in app.routes if 'POST' in getattr(route, 'methods', ())}
    assert {tool.route: tool.handler for tool in REST_TOOLS}.items() <= posts.items()
    assert set(posts) - {tool.route for tool in REST_TOOLS} == {'/api/chat', '/api/chat/stream', '/mcp'}
    assert BY_NAME['solar_terms'].route is None  # served by GET /api/solar-terms/{year}
    members = set(SHARED_TOOLS).union(*(spec['tools'] for spec in SPECIALISTS.values()))
    assert members <= set(BY_NAME) and set(PARTNER_TOOLS) <= set(BY_NAME)


def test_rest_maps_a_refused_value_to_422_and_runs_the_registry_function():
    client = TestClient(app)
    response = client.post('/api/bazi', json={'birth_datetime': '1800-01-01T10:00'})
    assert response.status_code == 422 and response.json() == {'detail': 'Supported birth years: 1901–2099'}
    body = {'birth_datetime': '1995-06-08T14:30'}
    assert client.post('/api/bazi', json=body).json() == BY_NAME['bazi_chart'].run(BY_NAME['bazi_chart'].model(**body))
