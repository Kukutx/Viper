"""Contracts of the shared backend pieces: the tool registry's error mapping, the static file cache, local-time
edges, the inventory counts, and the input guards of the time basis and the stdio transport."""
from __future__ import annotations

import dataclasses
import gzip
import io
import json
import os
from datetime import UTC, date, datetime, timedelta
from email.utils import formatdate
from zoneinfo import ZoneInfo

import pytest
from fastapi.testclient import TestClient
from pydantic import BaseModel
from starlette.applications import Starlette
from starlette.routing import Mount

from app import mcp, static_cache, stdio
from app.localtime import day_exists, day_start, local_time_issue, utc_offset, valid_zone
from app.main import app
from app.mcp import TOOL_DEFS, inventory, process_rpc
from app.timebasis import time_basis
from app.tools import BY_NAME, REGISTRY, REST_TOOLS, Tool

client = TestClient(app, raise_server_exceptions=False, base_url='http://127.0.0.1')


def _call(name: str, arguments: dict, id_=3) -> dict:
    return process_rpc({'jsonrpc': '2.0', 'id': id_, 'method': 'tools/call', 'params': {'name': name, 'arguments': arguments}})


# Tool registry: a REST route needs a handler name and the other way round, checked when the registry is built.
def test_tool_route_and_handler_go_together():
    class Args(BaseModel):
        pass

    Tool('t', 't', 'd', Args, lambda args: {})  # neither: an MCP-only tool
    Tool('t', 't', 'd', Args, lambda args: {}, route='/api/t', handler='t')
    for broken in ({'route': '/api/t'}, {'handler': 't'}):
        with pytest.raises(ValueError, match='go together'):
            Tool('t', 't', 'd', Args, lambda args: {}, **broken)
    assert all(tool.route and tool.handler for tool in REST_TOOLS)


def test_calculation_refusal_reads_the_same_on_rest_and_mcp():
    args = {'lunar_year': 2024, 'lunar_month': 1, 'lunar_day': 1, 'is_leap_month': True}  # 2024 has no leap first month
    rest = client.post('/api/lunar-to-gregorian', json=args)
    result = _call('lunar_to_gregorian', args)['result']
    assert rest.status_code == 422
    assert result['isError'] is True and result['structuredContent']['error']['code'] == 'calculation_refused'
    assert rest.json()['detail'] == result['structuredContent']['error']['message'] == result['content'][0]['text']


def test_unexpected_tool_error_is_an_internal_error_not_a_refusal(monkeypatch):
    def broken(_args):
        raise RuntimeError('detail that must not reach the client')

    monkeypatch.setitem(BY_NAME, 'bazi_chart', dataclasses.replace(BY_NAME['bazi_chart'], run=broken))
    response = _call('bazi_chart', {'birth_datetime': '2000-08-16T04:00'}, id_='x-1')
    assert response == {'jsonrpc': '2.0', 'id': 'x-1', 'error': {'code': -32603, 'message': 'Internal error'}}


# Daily almanac: a naive moment in year 1 east of UTC (or 9999 west of it) is a refused input, not a 500.
@pytest.mark.parametrize('moment, zone', [('0001-01-01T00:00', 'Asia/Shanghai'), ('9999-12-31T23:59', 'America/New_York')])
def test_almanac_refuses_moments_at_the_ends_of_the_datetime_range(moment, zone):
    rest = client.post('/api/daily-almanac', json={'moment': moment, 'timezone': zone})
    assert rest.status_code == 422 and 'between 1901 and 2099' in rest.text
    result = _call('daily_almanac', {'moment': moment, 'timezone': zone})['result']
    assert result['isError'] is True and result['structuredContent']['error']['code'] == 'invalid_arguments'
    assert 'between 1901 and 2099' in result['content'][0]['text']


# Static files: HEAD, revalidation by date as well as by ETag, a bounded cache and reproducible gzip bytes.
@pytest.fixture
def static_client(tmp_path, monkeypatch):
    monkeypatch.setattr(static_cache, '_entries', {})
    for name in ('a.js', 'b.js', 'c.js'):
        (tmp_path / name).write_text(f'console.log("{name}");\n' * 50, encoding='utf-8')
    return TestClient(Starlette(routes=[Mount('/s', static_cache.CachedStaticFiles(directory=tmp_path))])), tmp_path


def test_head_sends_the_headers_of_the_body_without_it(static_client):
    http, root = static_client
    head = http.head('/s/a.js', headers={'accept-encoding': 'gzip'})
    body = gzip.compress((root / 'a.js').read_bytes(), compresslevel=9, mtime=0)
    assert head.status_code == 200 and head.content == b''
    assert head.headers['content-encoding'] == 'gzip' and head.headers['content-length'] == str(len(body))


def test_revalidation_by_etag_and_by_date(static_client):
    http, _ = static_client
    first = http.get('/s/a.js')
    assert http.get('/s/a.js', headers={'if-none-match': '"other"'}).status_code == 200
    assert http.get('/s/a.js', headers={'if-none-match': f'"other", {first.headers["etag"]}'}).status_code == 304
    later = formatdate(datetime.now(UTC).timestamp() + 3600, usegmt=True)
    earlier = formatdate(datetime.now(UTC).timestamp() - 86400 * 365 * 30, usegmt=True)
    assert http.get('/s/a.js', headers={'if-modified-since': later}).status_code == 304
    assert http.get('/s/a.js', headers={'if-modified-since': earlier}).status_code == 200


def test_cache_keeps_at_most_its_limit_and_drops_the_oldest(static_client, monkeypatch):
    http, root = static_client
    monkeypatch.setattr(static_cache, '_MAX_ENTRIES', 2)
    for name in ('a.js', 'b.js', 'c.js'):
        assert http.get(f'/s/{name}').content == (root / name).read_bytes()
    assert sorted(os.path.basename(path) for path in static_cache._entries) == ['b.js', 'c.js']
    assert http.get('/s/a.js').content == (root / 'a.js').read_bytes()  # read again after eviction


def test_gzip_bytes_do_not_depend_on_when_they_were_made(tmp_path):
    page = tmp_path / 'page.js'
    page.write_text('x = 1;\n' * 100, encoding='utf-8')
    first = static_cache.load(str(page), page.stat()).gzipped
    os.utime(page, ns=(page.stat().st_atime_ns, page.stat().st_mtime_ns + 5_000_000_000))
    again = static_cache.load(str(page), page.stat()).gzipped
    assert first == again and first[4:8] == b'\0\0\0\0'  # gzip header MTIME left at zero


# Local time: zone names, skipped and repeated readings, skipped days and where a day begins.
@pytest.mark.parametrize('name', ['Mars/Phobos', '', '../etc/passwd', '/etc/localtime', 'Asia/Shanghai\x00', 'Etc/../Asia/Shanghai'])
def test_zone_names_outside_the_database_are_refused(name):
    with pytest.raises(ValueError, match='Unknown IANA timezone'):
        valid_zone(name)


@pytest.mark.parametrize('zone, reading, issue', [
    ('America/New_York', datetime(2024, 3, 10, 2, 30), 'skipped'),
    ('America/New_York', datetime(2024, 11, 3, 1, 30), 'repeated'),
    ('America/New_York', datetime(2024, 6, 1, 12, 0), None),
    ('Pacific/Apia', datetime(2011, 12, 30, 12, 0), 'skipped'),  # Samoa skipped the whole day
    ('America/Havana', datetime(2024, 11, 3, 0, 30), 'repeated'),  # clocks fall back from 01:00 to 00:00
    ('Asia/Shanghai', datetime(1901, 1, 1, 0, 0), None),
])
def test_local_time_issue(zone, reading, issue):
    assert local_time_issue(reading, ZoneInfo(zone)) == issue


def test_skipped_days_and_day_starts():
    apia = ZoneInfo('Pacific/Apia')
    assert [day_exists(date(2011, 12, d), apia) for d in (29, 30, 31)] == [True, False, True]
    with pytest.raises(ValueError, match='does not exist'):
        day_start(apia, date(2011, 12, 30))
    # Daylight saving began at midnight: the day starts at 01:00 local.
    assert day_start(ZoneInfo('America/Sao_Paulo'), date(2018, 11, 4)) == datetime(2018, 11, 4, 3, tzinfo=UTC)
    # Midnight came twice: the day starts at the first one (UTC-4, not UTC-5).
    assert day_start(ZoneInfo('America/Havana'), date(2024, 11, 3)) == datetime(2024, 11, 3, 4, tzinfo=UTC)
    assert day_start(ZoneInfo('Asia/Shanghai'), date(2024, 1, 1)) == datetime(2023, 12, 31, 16, tzinfo=UTC)


def test_utc_offset_needs_an_aware_datetime():
    assert utc_offset(datetime(2024, 7, 1, tzinfo=ZoneInfo('Europe/Berlin'))) == timedelta(hours=2)
    with pytest.raises(ValueError, match='aware'):
        utc_offset(datetime(2024, 7, 1))


# Inventory: counted from the live registries, never written down.
def test_inventory_counts_the_live_registries(tmp_path, monkeypatch):
    counts = inventory()
    assert counts['mcp_tools'] == len(REGISTRY) == len({tool['name'] for tool in TOOL_DEFS})
    assert counts['mcp_resources'] == len({resource['uri'] for resource in mcp.RESOURCES})
    assert counts['mcp_prompts'] == len({prompt['name'] for prompt in mcp.PROMPTS})
    assert counts['agent_skills'] == len(list((mcp.ROOT / 'skills').glob('*/SKILL.md')))
    (tmp_path / 'skills' / 'only').mkdir(parents=True)
    (tmp_path / 'skills' / 'only' / 'SKILL.md').write_text('---\nname: only\n---\n', encoding='utf-8')
    (tmp_path / 'skills' / 'notes.md').write_text('not a skill', encoding='utf-8')
    monkeypatch.setattr(mcp, 'ROOT', tmp_path)
    assert inventory() == {**counts, 'agent_skills': 1}


# Time basis: the guards behind the request models.
def test_time_basis_refuses_what_it_cannot_correct():
    aware = datetime(2024, 6, 1, 12, tzinfo=ZoneInfo('Asia/Shanghai'))
    for args, message in (((datetime(2024, 6, 1, 12),), 'aware'), ((aware, 'lunar'), 'mode'),
                          ((aware, 'mean_solar'), 'longitude is required'), ((aware, 'clock', 181.0), 'between -180 and 180')):
        with pytest.raises(ValueError, match=message):
            time_basis(*args)
    effective, basis = time_basis(aware, 'clock', 87.6)  # a longitude does not move clock time
    assert effective == aware.replace(tzinfo=None) and basis['effective_shift_minutes'] == 0
    effective, basis = time_basis(aware, 'mean_solar', 120.0)  # the zone's own meridian
    assert effective == aware.replace(tzinfo=None) and basis['longitude_vs_zone_meridian_minutes'] == basis['effective_shift_minutes'] == 0


# stdio: a broken line is a parse error and the session goes on; initialize sets the version for later requests.
def test_stdio_reports_parse_errors_and_keeps_the_negotiated_version(monkeypatch):
    lines = ['{not json\n',
             json.dumps({'jsonrpc': '2.0', 'id': 1, 'method': 'initialize',
                         'params': {'protocolVersion': '2025-06-18', 'capabilities': {}, 'clientInfo': {'name': 't', 'version': '1'}}}) + '\n',
             json.dumps({'jsonrpc': '2.0', 'method': 'notifications/initialized'}) + '\n',
             json.dumps({'jsonrpc': '2.0', 'id': 2, 'method': 'tools/call',
                         'params': {'name': 'solar_terms', 'arguments': {'year': 2024}}}) + '\n']
    seen = []
    real = stdio.process_rpc

    def spy(payload, negotiated):
        seen.append(negotiated)
        return real(payload, negotiated)

    monkeypatch.setattr(stdio, 'process_rpc', spy)
    monkeypatch.setattr('sys.stdin', io.StringIO(''.join(lines)))
    out = io.StringIO()
    monkeypatch.setattr('sys.stdout', out)
    stdio.run()
    replies = [json.loads(line) for line in out.getvalue().splitlines()]
    assert replies[0] == {'jsonrpc': '2.0', 'id': None, 'error': {'code': -32700, 'message': 'Parse error'}}
    assert [reply['id'] for reply in replies[1:]] == [1, 2]  # the notification gets no reply
    assert seen == [None, '2025-06-18', '2025-06-18']
    assert replies[2]['result']['structuredContent']['year'] == 2024
