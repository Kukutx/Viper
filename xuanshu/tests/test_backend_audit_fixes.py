"""Regression tests for the backend audit findings (input edges, auth, chat robustness, calendar zones)."""
from __future__ import annotations

import io
import json
import logging
import threading
import time
from datetime import date, timedelta, timezone

import pytest
from fastapi.testclient import TestClient

from app import oauth_resource
from app.astronomy import TERMS, _local_date, calendar_time, chinese_lunar_date, solar_term_jd
from app.main import app
from app.mcp import process_rpc

client = TestClient(app, raise_server_exceptions=False)
BIRTH = {'birth_datetime': '1995-06-08T14:30', 'timezone': 'Asia/Shanghai', 'gender': 'female'}
HUGE_OFFSETS = ('0001-01-01T00:00+14:00', '9999-12-31T23:59-12:00')


def _examples() -> dict[str, dict]:
    schema = client.get('/openapi.json').json()
    return {path: ops['post']['requestBody']['content']['application/json']['example']
            for path, ops in schema['paths'].items() if 'post' in ops and path not in ('/mcp', '/api/chat', '/api/chat/stream')}


def _with_birth(body, when: str):
    if isinstance(body, dict):
        if 'birth_datetime' in body:
            return {**body, 'birth_datetime': when}
        return {key: _with_birth(value, when) for key, value in body.items()}
    if isinstance(body, list):
        return [_with_birth(value, when) for value in body]
    return body


def _tool_call(name: str, arguments: dict, id_=7) -> dict:
    return process_rpc({'jsonrpc': '2.0', 'id': id_, 'method': 'tools/call', 'params': {'name': name, 'arguments': arguments}})


# 1. A UTC offset that pushes year 1 or 9999 past the datetime range is a refused input, never a 500.
@pytest.mark.parametrize('when', HUGE_OFFSETS)
def test_out_of_range_offsets_are_refused_on_every_birth_endpoint(when):
    birth_paths = [(path, body) for path, body in _examples().items() if 'birth_datetime' in json.dumps(body)]
    assert len(birth_paths) >= 25
    for path, body in birth_paths:
        response = client.post(path, json=_with_birth(body, when))
        assert response.status_code == 422, (path, response.text[:200])
    almanac = client.post('/api/daily-almanac', json={'moment': when})
    assert almanac.status_code == 422 and 'between 1901 and 2099' in almanac.text
    result = _tool_call('bazi_chart', {'birth_datetime': when})['result']
    assert result['isError'] and result['structuredContent']['error']['code'] == 'calculation_refused'


def test_unexpected_mcp_failure_keeps_the_request_id(monkeypatch):
    import app.mcp as mcp
    monkeypatch.setattr(mcp, 'call_tool', lambda name, args: 1 / 0)
    response = _tool_call('bazi_chart', BIRTH, id_='req-9')
    assert response == {'jsonrpc': '2.0', 'id': 'req-9', 'error': {'code': -32603, 'message': 'Internal error'}}
    http = client.post('/mcp', json={'jsonrpc': '2.0', 'id': 5, 'method': 'tools/call',
                                     'params': {'name': 'bazi_chart', 'arguments': BIRTH}})
    assert http.headers['content-type'].startswith('application/json') and http.json()['id'] == 5
    from app import stdio
    monkeypatch.setattr('sys.stdin', io.StringIO(json.dumps({'jsonrpc': '2.0', 'id': 11, 'method': 'tools/call',
                                                             'params': {'name': 'bazi_chart', 'arguments': BIRTH}}) + '\n'))
    out = io.StringIO()
    monkeypatch.setattr('sys.stdout', out)
    stdio.run()
    assert json.loads(out.getvalue())['id'] == 11


# 2. A non-ASCII bearer token is a failed login, not a crash; the scheme is case-insensitive.
def test_non_ascii_bearer_token_is_unauthorized_not_a_crash(monkeypatch):
    monkeypatch.setenv('MCP_BEARER_TOKEN', 'é' * 40)
    # Non-ASCII header bytes reach the app as non-ASCII text (the audit's repro sent 'Bearer \xe9').
    for header in (b'Bearer \xe9', b'Bearer ' + b'e' * 40, b'Basic abc', b'Bearer'):
        assert client.get('/api/capabilities', headers={'Authorization': header}).status_code == 401
        assert client.post('/mcp', json={'jsonrpc': '2.0', 'id': 1, 'method': 'ping'},
                           headers={'Authorization': header}).status_code == 401
    good = 'é' * 40
    assert oauth_resource.is_authorized('Bearer ' + good) and oauth_resource.is_authorized('bearer ' + good)
    monkeypatch.setenv('MCP_BEARER_TOKEN', 't' * 40)
    assert client.get('/api/capabilities', headers={'Authorization': 'bEaReR ' + 't' * 40}).status_code == 200


# 3. Token checks run once per request and never on the event loop.
def test_api_routes_check_the_token_once(monkeypatch):
    import app.main as main
    calls = []
    original = main.is_authorized
    monkeypatch.setattr(main, 'is_authorized', lambda header: calls.append(header) or original(header))
    monkeypatch.setenv('MCP_BEARER_TOKEN', 't' * 40)
    assert client.post('/api/bazi', json=BIRTH, headers={'Authorization': 'Bearer ' + 't' * 40}).status_code == 200
    assert len(calls) == 1


def _oauth_env(monkeypatch):
    for key, value in (('ASTRO_PUBLIC_BASE_URL', 'https://astro.example.com'), ('ASTRO_OAUTH_ISSUER', 'https://login.example.com'),
                       ('ASTRO_OAUTH_JWKS_URL', 'https://login.example.com/keys'),
                       ('ASTRO_OAUTH_AUDIENCE', 'https://astro.example.com/mcp')):
        monkeypatch.setenv(key, value)
    monkeypatch.delenv('MCP_BEARER_TOKEN', raising=False)


def test_slow_jwks_fetch_does_not_stall_other_requests(monkeypatch):
    import jwt
    _oauth_env(monkeypatch)
    oauth_resource._verified.clear()

    class SlowKeys:
        def get_signing_key_from_jwt(self, token):
            time.sleep(1.5)
            raise jwt.PyJWKClientError('issuer unreachable')

    monkeypatch.setattr(oauth_resource, 'jwks_client', lambda url: SlowKeys())
    part = lambda data: jwt.utils.base64url_encode(json.dumps(data).encode()).decode()
    token = part({'alg': 'RS256', 'kid': 'k1', 'typ': 'JWT'}) + '.' + part({'sub': 'x'}) + '.c2ln'
    assert oauth_resource.needs_network('Bearer ' + token)
    slow = {}

    def protected():
        slow['status'] = client.get('/api/capabilities', headers={'Authorization': 'Bearer ' + token}).status_code

    worker = threading.Thread(target=protected)
    worker.start()
    time.sleep(0.3)  # the token check is now waiting on the issuer
    started = time.perf_counter()
    assert client.get('/health').status_code == 200
    assert time.perf_counter() - started < 1.0
    worker.join()
    assert slow['status'] == 401


def test_verified_tokens_are_cached_briefly_and_never_past_exp(monkeypatch):
    _oauth_env(monkeypatch)
    cfg = oauth_resource.config()
    oauth_resource._verified.clear()
    monkeypatch.setattr(oauth_resource, 'jwks_client', lambda url: pytest.fail('cached token must not reach the issuer'))
    oauth_resource._remember('cached.token.value', cfg, time.time() + 3600)
    assert oauth_resource.token_ok('cached.token.value')
    assert not oauth_resource.needs_network('Bearer cached.token.value')
    oauth_resource._remember('expired.token.value', cfg, time.time() - 5)
    assert not oauth_resource._recently_verified('expired.token.value', cfg)
    # Another issuer configuration does not inherit the cache.
    monkeypatch.setenv('ASTRO_OAUTH_ISSUER', 'https://astro.example.com')
    monkeypatch.setenv('ASTRO_OAUTH_JWKS_URL', 'https://astro.example.com/keys')
    assert not oauth_resource._recently_verified('cached.token.value', oauth_resource.config())
    oauth_resource._verified.clear()


# 4 and 5. Chat: a failing tool is reported to the model; provider errors are 502; runs have their own bounded pool.
def _chat_enabled(monkeypatch):
    import app.chat as chat
    monkeypatch.setattr(chat, 'chat_status', lambda: {'enabled': True, 'provider': 'openai', 'model': 'm'})
    monkeypatch.setattr(chat, 'chat_config', lambda: chat.ChatConfig('openai', 'm'))
    return chat


def test_unexpected_tool_error_goes_back_to_the_model(monkeypatch):
    chat = _chat_enabled(monkeypatch)
    monkeypatch.setattr(chat, 'call_tool', lambda name, args: (_ for _ in ()).throw(OverflowError('date value out of range')))
    seen = {}

    def loop(config, system, history, tools, execute, emit=None, cancelled=None):
        seen['result'] = execute('bazi_chart', BIRTH)
        return 'ok', 'end_turn'

    monkeypatch.setitem(chat.LOOPS, 'openai', loop)
    response = client.post('/api/chat', json={'messages': [{'role': 'user', 'content': 'hi'}], 'verify': False})
    assert response.status_code == 200
    assert seen['result'][1] is True and 'OverflowError' in seen['result'][0]
    assert response.json()['trace'][0]['ok'] is False


def _chat_failure_on_both_routes(monkeypatch, error):
    """(status, detail) of /api/chat and of the stream's error event when the model loop raises ``error``."""
    chat = _chat_enabled(monkeypatch)

    def loop(config, system, history, tools, execute, emit=None, cancelled=None):
        raise error

    monkeypatch.setitem(chat.LOOPS, 'openai', loop)
    body = {'messages': [{'role': 'user', 'content': 'hi'}], 'verify': False}
    response = client.post('/api/chat', json=body)
    events = [json.loads(line) for line in client.post('/api/chat/stream', json=body).text.splitlines() if line]
    assert events[-1]['type'] == 'error' and (events[-1]['status'], events[-1]['detail']) == (response.status_code, response.json()['detail'])
    return response.status_code, response.json()['detail']


def test_provider_failure_is_502_on_both_chat_routes(monkeypatch):
    status, detail = _chat_failure_on_both_routes(monkeypatch, ConnectionError('provider unreachable at 10.0.0.7'))
    assert (status, detail) == (502, 'ConnectionError: the model provider could not be reached')


def _fake_sdk(name, base):
    """A stand-in SDK module with the exception classes the server classifies (no network, no real SDK needed)."""
    import types
    sdk = types.ModuleType(name)
    sdk.__dict__[base] = type(base, (Exception,), {})
    sdk.APIError = type('APIError', (sdk.__dict__[base],), {})
    sdk.APIConnectionError = type('APIConnectionError', (sdk.APIError,), {})
    sdk.APITimeoutError = type('APITimeoutError', (sdk.APIConnectionError,), {})

    class APIStatusError(sdk.APIError):
        def __init__(self, message, status_code):
            super().__init__(message)
            self.status_code = status_code

    sdk.APIStatusError = APIStatusError
    sdk.RateLimitError = type('RateLimitError', (APIStatusError,), {})
    sdk.APIResponseValidationError = type('APIResponseValidationError', (sdk.APIError,), {})
    return sdk


@pytest.mark.parametrize(('module', 'base'), [('anthropic', 'AnthropicError'), ('openai', 'OpenAIError')])
def test_sdk_errors_are_502_with_a_fixed_reason(monkeypatch, module, base):
    import sys
    sdk = _fake_sdk(module, base)
    monkeypatch.setitem(sys.modules, module, sdk)
    body = "Error code: 429 - {'error': {'message': 'key sk-secret over quota'}}"
    cases = [
        (sdk.RateLimitError(body, 429), 'RateLimitError: the model provider answered HTTP 429'),
        # An error event inside a streamed answer (overloaded_error) arrives on the 200 response.
        (sdk.APIStatusError('overloaded_error sk-secret', 200), 'APIStatusError: the model provider reported an error'),
        (sdk.APITimeoutError('timed out reading https://internal.example/v1'), 'APITimeoutError: the model provider could not be reached'),
        (sdk.APIConnectionError('connection refused sk-secret'), 'APIConnectionError: the model provider could not be reached'),
        (sdk.APIResponseValidationError('unexpected body sk-secret'), 'APIResponseValidationError: the model provider request failed'),
        (sdk.__dict__[base]('The api_key client option must be set: sk-secret'), f'{base}: the model provider request failed'),
    ]
    for error, expected in cases:
        assert _chat_failure_on_both_routes(monkeypatch, error) == (502, expected)


def test_network_errors_are_502_with_a_fixed_reason(monkeypatch):
    import httpx
    request = httpx.Request('POST', 'https://llm.internal.example/v1/chat?key=sk-secret')
    cases = [
        (httpx.ConnectTimeout('timed out sk-secret', request=request), 'ConnectTimeout: the model provider could not be reached'),
        (httpx.ConnectError('refused sk-secret', request=request), 'ConnectError: the model provider could not be reached'),
        (httpx.HTTPStatusError('sk-secret', request=request, response=httpx.Response(503, request=request)),
         'HTTPStatusError: the model provider answered HTTP 503'),
        (httpx.DecodingError('bad gzip sk-secret', request=request), 'DecodingError: the model provider request failed'),
        (TimeoutError('read timed out sk-secret'), 'TimeoutError: the model provider could not be reached'),
    ]
    for error, expected in cases:
        assert _chat_failure_on_both_routes(monkeypatch, error) == (502, expected)


@pytest.mark.parametrize('error', [KeyError('secret'), AttributeError("'NoneType' object has no attribute 'secret'"),
                                   RuntimeError('secret'), ZeroDivisionError('secret')])
def test_unexpected_chat_error_is_a_generic_500_and_logged(monkeypatch, caplog, error):
    with caplog.at_level(logging.ERROR, logger='app.main'):
        status, detail = _chat_failure_on_both_routes(monkeypatch, error)
    assert (status, detail) == (500, 'Internal server error') and 'secret' not in detail
    logged = [record for record in caplog.records if record.name == 'app.main' and record.exc_info]
    assert len(logged) == 2 and all(record.exc_info[1] is error for record in logged)  # both routes, with the traceback


def test_value_errors_and_unavailable_keep_their_status(monkeypatch):
    assert _chat_failure_on_both_routes(monkeypatch, ValueError('conversation too long')) == (422, 'conversation too long')
    import app.chat as chat
    assert _chat_failure_on_both_routes(monkeypatch, chat.ChatUnavailable('未配置')) == (503, '未配置')


def test_chat_runs_on_its_own_bounded_pool(monkeypatch):
    import app.main as main
    chat = _chat_enabled(monkeypatch)
    threads = []

    def loop(config, system, history, tools, execute, emit=None, cancelled=None):
        threads.append(threading.current_thread().name)
        return 'ok', 'end_turn'

    monkeypatch.setitem(chat.LOOPS, 'openai', loop)
    body = {'messages': [{'role': 'user', 'content': 'hi'}], 'verify': False}
    assert client.post('/api/chat', json=body).status_code == 200
    assert threads and threads[0].startswith('xuanshu-chat')
    # With every slot taken, a further chat is refused at once instead of queueing.
    taken = 0
    while main._chat_slots.acquire(blocking=False):
        taken += 1
    try:
        assert taken == main.CHAT_WORKERS
        for path in ('/api/chat', '/api/chat/stream'):
            busy = client.post(path, json=body)
            assert busy.status_code == 429 and busy.headers['retry-after']
        assert client.post('/api/bazi', json=BIRTH).status_code == 200  # charts are unaffected
    finally:
        for _ in range(taken):
            main._chat_slots.release()


# 6. Chart confidence shifts the instant, not the wall clock.
def test_chart_confidence_shifts_in_utc_across_daylight_saving():
    from app.chat_verify import _facts_at
    from app.engines import BirthInput, calculate_bazi
    spring = BirthInput(birth_datetime='2026-03-08T03:30', timezone='America/New_York')
    an_hour_earlier = calculate_bazi(BirthInput(birth_datetime='2026-03-08T01:30', timezone='America/New_York'))
    assert _facts_at(spring, -60)['八字时柱'] == an_hour_earlier['pillars']['hour']['text'] != _facts_at(spring, 0)['八字时柱']
    autumn = BirthInput(birth_datetime='2026-11-01T01:30-05:00', timezone='America/New_York')
    first_reading = calculate_bazi(BirthInput(birth_datetime='2026-11-01T01:30-04:00', timezone='America/New_York'))
    assert _facts_at(autumn, -60)['八字时柱'] == first_reading['pillars']['hour']['text']


# 7. One clock time a daylight-saving switch skips or repeats no longer fails a whole scan or review.
@pytest.mark.parametrize('start,zone,hour,day,reason', [
    ('2026-03-01', 'America/New_York', '02:30', '2026-03-08', 'skipped'),
    ('2026-10-20', 'Europe/Berlin', '02:30', '2026-10-25', 'repeated'),
    ('2011-12-28', 'Pacific/Apia', '12:00', '2011-12-30', 'skipped'),
])
def test_date_scan_lists_hours_without_a_single_instant(start, zone, hour, day, reason):
    response = client.post('/api/date-scan', json={'start_date': start, 'days': 10, 'hours': [hour], 'timezone': zone})
    assert response.status_code == 200, response.text
    data = response.json()
    by_day = {c['date']: c for c in data['candidates']}
    assert by_day[day]['missing_hours'] == [{'local_time': hour, 'reason': reason}] and by_day[day]['hour_charts'] == []
    assert all(len(c['hour_charts']) == 1 and c['missing_hours'] == [] for d, c in by_day.items() if d != day)
    assert any('missing_hours' in line for line in data['limitations'])
    plain = client.post('/api/date-scan', json={'start_date': start, 'days': 3}).json()
    assert all('missing_hours' not in c for c in plain['candidates'])


def test_life_path_accepts_an_event_on_a_skipped_day():
    response = client.post('/api/life-path', json={
        'birth': {'birth_datetime': '1990-01-01T12:00', 'timezone': 'Pacific/Apia', 'gender': 'male'},
        'events': [{'date': '2011-12-30', 'title': 'x'}, {'date': '2012-03-01', 'title': 'y'}]})
    assert response.status_code == 200, response.text
    assert [e['solar_year_pillar'] for e in response.json()['events']] == ['辛卯', '壬辰']


# 8. Any ISO 8601 form of the birth time gives the same unknown-hour check.
def test_rule_matrix_reads_basic_iso_dates():
    from app.rule_matrix import RuleMatrixRequest, rule_matrix
    extended = rule_matrix(RuleMatrixRequest(birth={'birth_datetime': '2000-02-04T12:00'}, hour_unknown=True))
    basic = rule_matrix(RuleMatrixRequest(birth={'birth_datetime': '20000204T1200'}, hour_unknown=True))
    assert basic['uncertain_fields'] == extended['uncertain_fields'] == ['年柱', '月柱', '日柱', '农历', '生年四化']


# 9. With the 23:00 day change the BaZi lunar date is the day the day pillar counts, as in the Zi Wei chart.
def test_bazi_lunar_date_follows_the_23_00_day_change():
    from app.engines import BirthInput, calculate_bazi, calculate_ziwei
    late = BirthInput(birth_datetime='2023-01-21T23:30', late_zi_day_rollover=True)
    bazi, ziwei = calculate_bazi(late), calculate_ziwei(late)
    assert bazi['pillars']['day']['text'] == '庚辰'
    assert bazi['lunar_date'] == ziwei['lunar_date'] == chinese_lunar_date(date(2023, 1, 22))
    plain = calculate_bazi(BirthInput(birth_datetime='2023-01-21T23:30'))
    assert plain['lunar_date'] == chinese_lunar_date(date(2023, 1, 21)) and plain['lunar_date']['day'] == 30
    edge = calculate_bazi(BirthInput(birth_datetime='2099-12-31T23:30', late_zi_day_rollover=True))
    assert edge['lunar_date'] == chinese_lunar_date(date(2100, 1, 1), allow_rollover_day=True)
    from app.pillar_search import PillarSearchRequest, pillars_to_dates
    found = pillars_to_dates(PillarSearchRequest(year='壬寅', month='癸丑', day='庚辰', hour='丙子', late_zi_day_rollover=True,
                                                 start_year=2023, end_year=2023))
    assert found['matches'][0]['start'].startswith('2023-01-21T23:00')
    assert found['matches'][0]['lunar_date'] == bazi['lunar_date']


# 10. Half an emoji in a chat message (a client cut it by UTF-16 units) does not lock the conversation.
def test_lone_surrogate_in_chat_text_is_repaired_elsewhere_refused(monkeypatch):
    chat = _chat_enabled(monkeypatch)
    seen = {}

    def loop(config, system, history, tools, execute, emit=None, cancelled=None):
        seen['text'] = history[-1]['content']
        return 'ok', 'end_turn'

    monkeypatch.setitem(chat.LOOPS, 'openai', loop)
    raw = b'{"messages":[{"role":"user","content":"\\u4f60\\u597d \\ud83d"}],"verify":false}'
    response = client.post('/api/chat', content=raw, headers={'content-type': 'application/json'})
    assert response.status_code == 200 and seen['text'] == '你好 �'
    for path, body in (('/api/bazi', b'{"birth_datetime":"\\ud83d"}'),
                       ('/api/chat', b'{"messages":[{"role":"user","content":"x"}],"language":"\\ud83d"}')):
        refused = client.post(path, content=body, headers={'content-type': 'application/json'})
        assert refused.status_code == 400 and 'surrogate' in refused.text


# 11. Valid births early on 1901-01-01 whose solar-time reading falls in December 1900 are charted.
def test_solar_time_reading_in_december_1900_is_charted():
    west = {'birth_datetime': '1901-01-01T10:00', 'time_mode': 'mean_solar', 'longitude': -180}
    bazi = client.post('/api/bazi', json=west)
    assert bazi.status_code == 200, bazi.text
    assert bazi.json()['time_basis']['effective_local_reading'] == '1900-12-31T14:00:00'
    assert bazi.json()['lunar_date'] == chinese_lunar_date(date(1900, 12, 31), allow_december_1900=True)
    assert client.post('/api/ziwei', json=west).status_code == 200
    search = client.post('/api/pillars-to-dates', json={'year': '庚子', 'month': '戊子', 'day': '戊寅', 'time_mode': 'mean_solar',
                                                        'longitude': -180, 'start_year': 1901, 'end_year': 1901})
    assert search.status_code == 200 and search.json()['count'] >= 1
    window = client.post('/api/birth-window', json={'birth': {'birth_datetime': '1901-01-01T00:10'}, 'uncertainty_minutes': 120})
    assert window.status_code == 200
    data = window.json()
    assert data['clipped_to_supported_range'] == ['start'] and data['samples'][0]['local_time'] == '1901-01-01T00:00+08:00'
    assert any('1901–2099' in line for line in data['limitations'])
    assert client.post('/api/birth-window', json={'birth': BIRTH}).json()['clipped_to_supported_range'] == []
    # The public lunar lookup keeps its documented range.
    assert client.get('/api/lunar/1900-12-31').status_code == 422
    with pytest.raises(ValueError):
        chinese_lunar_date(date(1900, 11, 30), allow_december_1900=True)


# 12. The date scan validates its time zone like every other request.
@pytest.mark.parametrize('hours', [[], ['10:00']])
def test_date_scan_rejects_an_unknown_time_zone(hours):
    response = client.post('/api/date-scan', json={'start_date': '2026-03-01', 'days': 3, 'hours': hours, 'timezone': 'Not/AZone<script>'})
    assert response.status_code == 422
    assert response.json()['detail'][0]['loc'] == ['body', 'timezone'] and 'BirthInput' not in response.text


# 13. 1912-1928 solar terms sit on the day of the Beijing-meridian calendar everywhere.
def test_1912_to_1928_terms_use_the_calendar_zone():
    from app.features import CalendarRequest, calendar_days
    from app.festivals import sanfu
    from app.workflows import DayOfficerRequest, day_officer_calendar
    moved = set()
    for year in range(1912, 1929):
        for name, longitude, _, _ in TERMS:
            jd = solar_term_jd(year, longitude)
            day = _local_date(jd)
            if day != (calendar_time(jd).astimezone(timezone(timedelta(hours=8)))).date():
                moved.add((year, name))
            listed = calendar_days(CalendarRequest(start_date=day, days=1))['days'][0]['solar_terms']
            assert name in [t['name'] for t in listed], (year, name)
    assert moved == {(1912, '小寒'), (1912, '寒露'), (1917, '大雪'), (1927, '白露'), (1928, '夏至')}
    from app.festivals import _term_day
    assert _term_day(1928, '夏至') == date(1928, 6, 21)  # the fu count starts here (neither day is a geng day)
    assert sanfu(1928)['初伏'] == date(1928, 7, 19)
    officers = day_officer_calendar(DayOfficerRequest(start_date=date(1917, 12, 7), days=2))['days']
    assert [d['jie_boundary_on_date'] for d in officers] == [True, False] and officers[0]['jie_on_date']['name'] == '大雪'


# 13b. The day still follows the Beijing meridian, but every time_china is written at UTC+8 (RFC 3339 has no seconds
# in an offset), the same instant /api/solar-terms gives: 1912-03-06 惊蛰 is 06:20+08:00 there and here.
def test_1912_to_1928_time_china_is_written_at_utc8():
    from app.astronomy import BEIJING_MERIDIAN_NOTE
    calendar = client.post('/api/calendar', json={'start_date': '1912-03-06', 'days': 1}).json()
    assert calendar['days'][0]['solar_terms'] == [{'name': '惊蛰', 'time_china': '1912-03-06T06:20+08:00'}]
    assert client.get('/api/solar-terms/1912').json()['terms'][4]['time_china'] == '1912-03-06T06:20:58+08:00'
    officers = client.post('/api/day-officers', json={'start_date': '1912-03-06', 'days': 1}).json()
    assert officers['days'][0]['jie_on_date']['time_china'] == '1912-03-06T06:20+08:00'
    assert BEIJING_MERIDIAN_NOTE in calendar['notes'] and BEIJING_MERIDIAN_NOTE in officers['limitations']
    scan = client.post('/api/date-scan', json={'start_date': '1912-03-05', 'days': 3}).json()
    assert BEIJING_MERIDIAN_NOTE in scan['limitations']
    # A term a few minutes before midnight on the Beijing meridian stays on that day; its UTC+8 time reads the next day.
    late = client.post('/api/calendar', json={'start_date': '1912-01-06', 'days': 2}).json()['days']
    assert late[0]['solar_terms'] == [{'name': '小寒', 'time_china': '1912-01-07T00:07+08:00'}] and late[1]['solar_terms'] == []
    jie = client.post('/api/day-officers', json={'start_date': '1912-01-06', 'days': 1}).json()['days'][0]['jie_on_date']
    assert jie['name'] == '小寒' and jie['time_china'] == '1912-01-07T00:07+08:00'
    for year in (1911, 1912, 1920, 1928, 1929):
        terms = {t['name']: t['time_china'] for t in client.get(f'/api/solar-terms/{year}').json()['terms']}
        for start in (f'{year}-01-01', f'{year}-07-01'):
            days = client.post('/api/calendar', json={'start_date': start, 'days': 31}).json()['days']
            listed = [t for d in days for t in d['solar_terms']]
            assert listed and all(t['time_china'] == terms[t['name']][:16] + '+08:00' for t in listed), (year, listed)
    for start, noted in (('1911-12-31', False), ('1912-01-01', True), ('1928-12-31', True), ('1929-01-01', False)):
        assert (BEIJING_MERIDIAN_NOTE in client.post('/api/calendar', json={'start_date': start, 'days': 1}).json()['notes']) is noted
    assert BEIJING_MERIDIAN_NOTE in client.post('/api/calendar', json={'start_date': '1911-12-31', 'days': 2}).json()['notes']


# 14. A vanishing rating difference does not crash the weight thresholds.
def test_decision_matrix_ignores_unreachable_crossings():
    body = {'question': 'which one?', 'criteria': [{'name': 'A', 'weight': 1}, {'name': 'B', 'weight': 1}],
            'options': [{'name': 'X', 'ratings': {'A': 0, 'B': 5}}, {'name': 'Y', 'ratings': {'A': 5e-324, 'B': 0}}]}
    response = client.post('/api/decision-matrix', json=body)
    assert response.status_code == 200
    assert response.json()['weight_thresholds'][0] == {'criterion': 'A', 'raw_weight': 1.0, 'lower': None, 'upper': None}
    assert not _tool_call('decision_matrix', body)['result']['isError']


# 15. Route titles and field descriptions say what the routes do.
def test_route_titles_and_target_date_range():
    from app.api_docs import ROUTES
    from app.ziwei_horoscope import ZiweiHoroscopeRequest
    assert ROUTES['/api/daily-almanac'][1] == '今日历法卡片' and ROUTES['/api/consultation'][1] == '问题驱动咨询工作流'
    assert '1901-01-01 to 2099-12-31' in ZiweiHoroscopeRequest.model_fields['target_date'].description
    early = client.post('/api/ziwei-horoscope', json={'birth': {'birth_datetime': '1901-01-01T00:10', 'gender': 'male'},
                                                      'target_date': '1901-01-05'})
    assert early.status_code == 200


def test_unexpected_chat_tool_failure_keeps_exception_text_out_of_trace(monkeypatch, caplog):
    """An unexpected tool error reaches the model and the trace as its type only; the text stays in the server log."""
    import app.chat as chat

    def boom(name, args):
        raise KeyError('sk-secret-detail')

    monkeypatch.setattr(chat, 'call_tool', boom)
    run = chat.ChatRun()
    with caplog.at_level('ERROR', logger='app.chat'):
        message, failed = run.execute('daily_almanac', {'date': '2024-02-10'})
    assert failed and message == '工具运行出错：KeyError'
    assert 'sk-secret' not in json.dumps(run.trace, ensure_ascii=False)
    assert any('sk-secret' in (r.exc_text or '') for r in caplog.records)
