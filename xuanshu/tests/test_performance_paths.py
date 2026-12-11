"""The faster code paths give the same results as the plain computations they replace."""
from __future__ import annotations

import gzip
import os
import subprocess
import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from starlette.applications import Starlette
from starlette.routing import Mount

from app.astronomy import TERMS, _jie_around_year, chinese_lunar_date, from_jd, jie_neighbors, solar_term_jd, term_neighbors
from app.engines import BirthInput, calculate_bazi, calculate_ziwei, normalized_dt
from app.extended import BirthWindowRequest, birth_window
from app.festivals import sanfu, starts_of_year
from app.main import app, plain_json
from app.qimen import QimenRequest, qimen_chart
from app.static_cache import CachedStaticFiles

ROOT = Path(__file__).resolve().parents[1]


def test_cached_calendar_values_come_back_as_new_dicts():
    first = chinese_lunar_date(date(2026, 2, 17))
    first['day'] = 99
    assert chinese_lunar_date(date(2026, 2, 17))['day'] == 1
    fu = sanfu(2026)
    fu['初伏'] = None
    assert sanfu(2026)['初伏'] == date(2026, 7, 15)
    day, mark = starts_of_year(2026)[0]
    mark['name'] = 'changed'
    assert starts_of_year(2026)[0][1]['name'] != 'changed'


def _jie_brute(instant: datetime):
    events = sorted(((name, event) for year in (instant.year - 1, instant.year, instant.year + 1)
                     for name, event in _jie_around_year(year)), key=lambda item: item[1])
    previous = next((item for item in reversed(events) if item[1] <= instant), None)
    following = next((item for item in events if item[1] > instant), None)
    return previous, following


@pytest.mark.parametrize('year', [1901, 1912, 1928, 1984, 2026, 2099])
def test_bisected_term_lookups_match_a_linear_scan_at_exact_instants(year):
    tick = timedelta(microseconds=1)
    for name, event in _jie_around_year(year):
        for instant in (event - tick, event, event + tick):
            assert jie_neighbors(instant) == _jie_brute(instant)
    for name, longitude, _, _ in TERMS:
        event = from_jd(solar_term_jd(year, longitude))
        assert term_neighbors(event)[0] == (name, event)
        assert term_neighbors(event - tick)[1] == (name, event)


def _window_by_full_charts(request: BirthWindowRequest) -> list[tuple]:
    """The variant signatures as the full BaZi and Zi Wei charts give them."""
    center = normalized_dt(request.birth).astimezone(timezone.utc)
    out = []
    for sample in birth_window(request)['samples']:
        local = (center + timedelta(minutes=sample['offset_minutes'])).astimezone(normalized_dt(request.birth).tzinfo)
        variant = request.birth.model_copy(update={'birth_datetime': local.isoformat(timespec='minutes')})
        bazi, ziwei = calculate_bazi(variant), calculate_ziwei(variant)
        out.append((tuple(bazi['pillars'][key]['text'] for key in ('year', 'month', 'day', 'hour')),
                    ziwei['ming_palace'], ziwei['shen_palace'], ziwei['five_elements_bureau']))
    return out


@pytest.mark.parametrize('birth', [
    {'birth_datetime': '1995-06-08T14:30', 'gender': 'female'},
    {'birth_datetime': '2023-01-21T23:00', 'late_zi_day_rollover': True},
    {'birth_datetime': '1990-02-04T11:00', 'time_mode': 'apparent_solar', 'longitude': 87.6},
    {'birth_datetime': '2026-03-08T01:30', 'timezone': 'America/New_York', 'longitude': -74},
])
def test_birth_window_signatures_equal_the_full_charts(birth):
    request = BirthWindowRequest(birth=BirthInput(**birth), uncertainty_minutes=120, sample_every_minutes=10)
    result = birth_window(request)
    variants = [(tuple(v['pillars'][key] for key in ('year', 'month', 'day', 'hour')), v['ming_palace'],
                 v['shen_palace'], v['five_elements_bureau']) for v in result['variants']]
    assert [variants[s['variant_index'] - 1] for s in result['samples']] == _window_by_full_charts(request)


def test_qimen_refuses_the_readings_the_bazi_chart_refuses():
    edge = BirthInput(birth_datetime='2099-12-31T23:30', time_mode='apparent_solar', longitude=150)
    with pytest.raises(ValueError) as bazi_error:
        calculate_bazi(edge)
    with pytest.raises(ValueError) as qimen_error:
        qimen_chart(QimenRequest(moment=edge))
    assert str(qimen_error.value) == str(bazi_error.value)
    late = BirthInput(birth_datetime='2099-12-31T23:30', late_zi_day_rollover=True)
    assert qimen_chart(QimenRequest(moment=late))['time_basis'] == calculate_bazi(late)['time_basis']


def test_plain_json_renders_like_the_encoder():
    assert plain_json({'a': (1, 2), 'b': {'c': None}}).body == b'{"a":[1,2],"b":{"c":null}}'
    assert plain_json({'day': date(2026, 1, 1)}).body == b'{"day":"2026-01-01"}'
    with pytest.raises(RuntimeError):  # never mistaken for a refused input (422)
        plain_json({'x': float('nan')})


def test_stdio_mcp_does_not_load_fastapi():
    code = 'import sys, app.mcp; sys.exit(1 if "fastapi" in sys.modules else 0)'
    assert subprocess.run([sys.executable, '-c', code], cwd=ROOT).returncode == 0


def test_page_honours_if_none_match():
    client = TestClient(app, base_url='http://127.0.0.1')
    for path in ('/', '/docs', '/static/style.css'):
        first = client.get(path, headers={'accept-encoding': 'gzip'})
        assert first.status_code == 200 and first.headers['content-encoding'] == 'gzip'
        assert first.headers['vary'] == 'Accept-Encoding' and first.headers['cache-control'] == 'no-cache'
        again = client.get(path, headers={'if-none-match': first.headers['etag']})
        assert again.status_code == 304 and again.content == b''


def test_static_bytes_are_compressed_once_and_follow_file_changes(tmp_path):
    page = tmp_path / 'page.js'
    page.write_text('console.log(1);\n' * 200, encoding='utf-8')
    client = TestClient(Starlette(routes=[Mount('/s', CachedStaticFiles(directory=tmp_path))]))
    plain = client.get('/s/page.js', headers={'accept-encoding': 'identity'})
    packed = client.get('/s/page.js', headers={'accept-encoding': 'gzip'})
    assert plain.content == page.read_bytes() == packed.content  # httpx decodes the gzip body
    assert 'content-encoding' not in plain.headers and packed.headers['content-encoding'] == 'gzip'
    raw = client.stream('GET', '/s/page.js', headers={'accept-encoding': 'gzip'})
    with raw as response:
        assert gzip.decompress(b''.join(response.iter_raw())) == page.read_bytes()
    page.write_text('console.log(2);\n', encoding='utf-8')
    stat = page.stat()
    os.utime(page, ns=(stat.st_atime_ns, stat.st_mtime_ns + 1_000_000_000))
    changed = client.get('/s/page.js', headers={'accept-encoding': 'gzip'})
    assert changed.content == b'console.log(2);\n' and changed.headers['etag'] != packed.headers['etag']
    partial = client.get('/s/page.js', headers={'range': 'bytes=0-6'})
    assert partial.status_code == 206 and partial.content == b'console'
