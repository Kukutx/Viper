"""Claude connection order: keys in turn, failover between keys, then Claude on Vertex AI.

No network: a stand-in ``anthropic`` module records which connection each request used.
"""
from __future__ import annotations

import logging
import sys
import types

import pytest

from app import chat as chat_module, chat_verify, llm_router
from app.chat import ChatConfig, ChatRequest, anthropic_loop, chat_config


class APIConnectionError(Exception):
    pass


class APIStatusError(Exception):
    def __init__(self, status_code, error_code=None, retry_after=None):
        super().__init__(f'status {status_code}')
        self.status_code = status_code
        self.body = {'type': 'error', 'error': {'type': 'x', 'details': {'error_code': error_code} if error_code else None}}
        self.response = types.SimpleNamespace(headers={'retry-after': retry_after} if retry_after else {})


def _message(text='好', stop='end_turn', content=None):
    blocks = content if content is not None else [types.SimpleNamespace(type='text', text=text)]
    return types.SimpleNamespace(stop_reason=stop, content=blocks)


class FakeSdk:
    """``failures`` maps a connection name to errors raised by its next requests."""

    def __init__(self, failures=None, replies=None):
        self.failures = {name: list(errors) for name, errors in (failures or {}).items()}
        self.replies = list(replies or [])
        self.requests = []  # (connection name, client options, request fields)
        self.module = types.SimpleNamespace(
            APIConnectionError=APIConnectionError, APIStatusError=APIStatusError,
            Anthropic=lambda **options: self._client(f"key:{options.get('api_key')}", options),
            AnthropicVertex=lambda **options: self._client('vertex', options))

    def _client(self, who, options):
        def create(**request):
            self.requests.append((who, options, request))
            errors = self.failures.get(who)
            if errors:
                raise errors.pop(0)
            return self.replies.pop(0) if self.replies else _message()

        class Stream:
            def __init__(self, request):
                self.request = request

            def __enter__(self):
                self.message = create(**self.request)
                return self

            def __exit__(self, *exc):
                return False

            def __iter__(self):
                for block in self.message.content:
                    if block.type == 'text':
                        yield types.SimpleNamespace(type='text', text=block.text)

            def get_final_message(self):
                return self.message

        messages = types.SimpleNamespace(create=create, stream=lambda **request: Stream(request))
        return types.SimpleNamespace(beta=types.SimpleNamespace(messages=messages))

    def used(self):
        return [who for who, _, _ in self.requests]


@pytest.fixture
def sdk(monkeypatch):
    def install(failures=None, replies=None):
        fake = FakeSdk(failures, replies)
        monkeypatch.setitem(sys.modules, 'anthropic', fake.module)
        return fake
    llm_router.reset()
    yield install
    llm_router.reset()


KEYS = ChatConfig('anthropic', 'claude-opus-5-5', api_keys=('sk-one', 'sk-two'))
WITH_VERTEX = ChatConfig('anthropic', 'claude-opus-5-5', api_keys=('sk-one', 'sk-two'), vertex_project='demo-project')


def ask(config):
    return llm_router.call(config, lambda client, connection: client.beta.messages.create(model=config.model))


def test_each_call_starts_at_the_next_key(sdk):
    fake = sdk()
    for _ in range(3):
        ask(KEYS)
    assert fake.used() == ['key:sk-one', 'key:sk-two', 'key:sk-one']


@pytest.mark.parametrize('error, pause', [
    (APIStatusError(402), llm_router.EXHAUSTED_PAUSE_SECONDS),
    (APIStatusError(429, 'enforced_spend_limit_reached'), llm_router.EXHAUSTED_PAUSE_SECONDS),
    (APIStatusError(429, 'contract_spend_limit_reached'), llm_router.EXHAUSTED_PAUSE_SECONDS),
    (APIStatusError(402, 'linked_organization_billing_unavailable'), llm_router.EXHAUSTED_PAUSE_SECONDS),
    (APIStatusError(429, 'enforced_spend_limit_reached', retry_after='7200'), 7200),
    (APIStatusError(401), llm_router.EXHAUSTED_PAUSE_SECONDS),
    (APIStatusError(403), llm_router.EXHAUSTED_PAUSE_SECONDS),
    (APIStatusError(400, 'organization_on_hold'), llm_router.EXHAUSTED_PAUSE_SECONDS),
    (APIStatusError(429), llm_router.RATE_LIMITED_PAUSE_SECONDS),
    (APIStatusError(429, retry_after='90'), 90),
])
def test_a_key_that_cannot_serve_hands_over_to_the_next_key_and_pauses(sdk, error, pause, monkeypatch):
    clock = [1000.0]
    monkeypatch.setattr(llm_router.time, 'monotonic', lambda: clock[0])
    fake = sdk({'key:sk-one': [error]})
    ask(WITH_VERTEX)  # key one's turn: it cannot serve, key two answers
    ask(WITH_VERTEX)  # key two's turn
    ask(WITH_VERTEX)  # key one's turn again, but it is paused
    assert fake.used() == ['key:sk-one', 'key:sk-two', 'key:sk-two', 'key:sk-two']
    clock[0] += pause + 1
    ask(WITH_VERTEX)
    ask(WITH_VERTEX)
    assert fake.used()[-2:] == ['key:sk-two', 'key:sk-one']


def test_both_keys_out_of_credit_fall_back_to_vertex(sdk, caplog):
    fake = sdk({'key:sk-one': [APIStatusError(402)], 'key:sk-two': [APIStatusError(402)]})
    with caplog.at_level(logging.WARNING, logger='xuanshu.llm'):
        ask(WITH_VERTEX)
    assert fake.used() == ['key:sk-one', 'key:sk-two', 'vertex']
    assert fake.requests[-1][1] == {'project_id': 'demo-project', 'region': 'global'}
    assert [r.getMessage() for r in caplog.records] == [
        'llm connection anthropic-1 failed (out_of_credit); trying the next connection',
        'llm connection anthropic-2 failed (out_of_credit); trying the next connection',
    ]
    assert 'sk-' not in caplog.text


def test_retry_after_reads_seconds_and_http_dates():
    later = 'Fri, 04 Dec 2099 12:00:00 GMT'
    assert llm_router._retry_after(APIStatusError(429, retry_after='90')) == 90
    assert llm_router._retry_after(APIStatusError(429, retry_after=later)) > 0
    assert llm_router._retry_after(APIStatusError(429, retry_after='soon')) is None
    assert llm_router._retry_after(APIStatusError(429)) is None


@pytest.mark.parametrize('error', [APIStatusError(500), APIStatusError(529), APIStatusError(408), APIStatusError(409),
                                   APIConnectionError('down')])
def test_an_outage_goes_straight_to_vertex(sdk, error):
    fake = sdk({'key:sk-one': [error]})
    ask(WITH_VERTEX)
    assert fake.used() == ['key:sk-one', 'vertex']


def test_without_vertex_an_outage_still_tries_the_other_key(sdk):
    fake = sdk({'key:sk-one': [APIStatusError(529)]})
    ask(KEYS)
    assert fake.used() == ['key:sk-one', 'key:sk-two']


@pytest.mark.parametrize('status', [400, 413, 422])
def test_a_request_every_connection_rejects_raises_the_first_rejection_and_rests_nothing(sdk, status):
    first = APIStatusError(status)
    fake = sdk({'key:sk-one': [first], 'key:sk-two': [APIStatusError(status)], 'vertex': [APIStatusError(status)]})
    with pytest.raises(APIStatusError) as raised:
        ask(WITH_VERTEX)
    assert raised.value is first
    assert fake.used() == ['key:sk-one', 'key:sk-two', 'vertex']
    ask(WITH_VERTEX)
    ask(WITH_VERTEX)
    assert fake.used()[-2:] == ['key:sk-two', 'key:sk-one'], 'the request was at fault, not the keys'


def test_a_rejection_another_key_accepts_rests_the_rejecting_key(sdk, monkeypatch, caplog):
    # Anthropic's spend-limit and disabled-organisation answers can be a plain 400 with no error code.
    clock = [1000.0]
    monkeypatch.setattr(llm_router.time, 'monotonic', lambda: clock[0])
    fake = sdk({'key:sk-one': [APIStatusError(400)]})
    with caplog.at_level(logging.WARNING, logger='xuanshu.llm'):
        ask(WITH_VERTEX)
    assert [(r.levelno, r.getMessage()) for r in caplog.records] == [
        (logging.WARNING, 'llm connection anthropic-1 rejected a request that anthropic-2 accepted; resting it')]
    ask(WITH_VERTEX)
    ask(WITH_VERTEX)  # key one's turn, but it rests
    assert fake.used() == ['key:sk-one', 'key:sk-two', 'key:sk-two', 'key:sk-two']
    clock[0] += llm_router.EXHAUSTED_PAUSE_SECONDS + 1
    ask(WITH_VERTEX)
    ask(WITH_VERTEX)
    assert fake.used()[-2:] == ['key:sk-two', 'key:sk-one']


def test_a_rejection_only_vertex_accepts_rests_the_keys_and_is_logged_as_an_error(sdk, caplog):
    fake = sdk({'key:sk-one': [APIStatusError(400)], 'key:sk-two': [APIStatusError(400)]})
    with caplog.at_level(logging.WARNING, logger='xuanshu.llm'):
        ask(WITH_VERTEX)
    assert fake.used() == ['key:sk-one', 'key:sk-two', 'vertex']
    assert [(r.levelno, r.getMessage()) for r in caplog.records] == [
        (logging.ERROR, 'llm connection anthropic-1 rejected a request that vertex accepted; resting it'),
        (logging.ERROR, 'llm connection anthropic-2 rejected a request that vertex accepted; resting it')]
    ask(WITH_VERTEX)
    assert fake.used()[-1] == 'vertex', 'both keys rest'
    assert 'sk-' not in caplog.text


@pytest.mark.parametrize('error', [APIStatusError(404), APIStatusError(400, 'organization_url_fetch_disabled'),
                                   APIStatusError(405)])
def test_a_configuration_error_is_logged_as_an_error_and_goes_to_vertex(sdk, error, caplog):
    fake = sdk({'key:sk-one': [error]})
    with caplog.at_level(logging.WARNING, logger='xuanshu.llm'):
        ask(WITH_VERTEX)
    assert fake.used() == ['key:sk-one', 'vertex']
    assert [(r.levelno, r.getMessage()) for r in caplog.records] == [
        (logging.ERROR, 'llm connection anthropic-1 failed (misconfigured); trying the next connection')]
    ask(WITH_VERTEX)
    ask(WITH_VERTEX)
    assert fake.used()[-2:] == ['key:sk-two', 'key:sk-one'], 'a configuration error does not pause the key'


def test_the_last_connection_failure_propagates(sdk):
    fake = sdk({'key:sk-one': [APIStatusError(402)], 'key:sk-two': [APIStatusError(402)], 'vertex': [APIStatusError(503)]})
    with pytest.raises(APIStatusError) as raised:
        ask(WITH_VERTEX)
    assert raised.value.status_code == 503 and fake.used() == ['key:sk-one', 'key:sk-two', 'vertex']


def test_only_the_last_connection_keeps_sdk_retries(sdk):
    fake = sdk({'key:sk-one': [APIStatusError(429)]})
    ask(KEYS)
    assert [options.get('max_retries') for _, options, _ in fake.requests] == [0, None]


def test_without_keys_the_sdk_reads_its_own_environment_or_vertex_serves(sdk):
    fake = sdk()
    ask(ChatConfig('anthropic', 'm'))
    ask(ChatConfig('anthropic', 'm', vertex_project='demo-project', vertex_region='us'))
    assert fake.used() == ['key:None', 'vertex']
    assert fake.requests[1][1] == {'project_id': 'demo-project', 'region': 'us'}


def test_vertex_requests_leave_out_the_claude_api_only_fallback(sdk):
    fake = sdk({'key:sk-one': [APIStatusError(500)]})
    chat_verify.anthropic_verify(WITH_VERTEX, 'system', 'question')
    first, vertex = fake.requests[0][2], fake.requests[1][2]
    assert first['fallbacks'] == 'default' and first['betas'] == ['server-side-fallback-2026-07-01']
    assert 'fallbacks' not in vertex and 'betas' not in vertex and vertex['output_config'] == {'effort': 'low'}


def test_a_streamed_answer_fails_over_only_before_any_text(sdk):
    fake = sdk({'key:sk-one': [APIStatusError(429)]}, replies=[_message('答案')])
    events = []
    reply, stop = anthropic_loop(KEYS, ['s', 'c'], [{'role': 'user', 'content': '你好'}], [],
                                 lambda name, args: ('', False), emit=events.append)
    assert (reply, stop) == ('答案', 'end_turn') and events == [{'type': 'text', 'text': '答案'}]
    assert fake.used() == ['key:sk-one', 'key:sk-two']

    def broken_after_text(client, connection):
        streamed[0] = True
        raise APIStatusError(529)

    streamed = [False]
    with pytest.raises(APIStatusError):
        llm_router.call(WITH_VERTEX, broken_after_text, committed=lambda: streamed[0])


def test_later_rounds_of_one_answer_stay_on_the_same_key(sdk):
    tool_use = types.SimpleNamespace(type='tool_use', id='t1', name='solar_terms', input={'year': 2026})
    fake = sdk(replies=[_message(stop='tool_use', content=[tool_use]), _message('完')])
    reply, _ = anthropic_loop(KEYS, ['s', 'c'], [{'role': 'user', 'content': '节气'}], [],
                              lambda name, args: ('{}', False))
    assert reply == '完' and fake.used() == ['key:sk-one', 'key:sk-one']


def test_keys_come_from_files_and_never_appear_in_errors_or_repr(tmp_path, monkeypatch):
    for name in ('XUANSHU_LLM_PROVIDER', 'XUANSHU_LLM_API_KEY', 'ANTHROPIC_API_KEY', 'XUANSHU_LLM_VERTEX_PROJECT',
                 'XUANSHU_LLM_VERTEX_REGION', 'XUANSHU_LLM_MODEL', 'XUANSHU_LLM_EFFORT'):
        monkeypatch.delenv(name, raising=False)
    one, two = tmp_path / 'one.key', tmp_path / 'two.key'
    one.write_text('sk-ant-first\n', encoding='utf-8')
    two.write_text('sk-ant-second', encoding='utf-8')
    monkeypatch.setenv('XUANSHU_LLM_API_KEY_FILES', f'{one}, {two}')
    monkeypatch.setenv('XUANSHU_LLM_VERTEX_PROJECT', 'demo-project')
    config = chat_config()
    assert (config.provider, config.api_keys, config.vertex_project, config.vertex_region) == (
        'anthropic', ('sk-ant-first', 'sk-ant-second'), 'demo-project', 'global')
    assert 'sk-ant' not in repr(config)
    two.write_text('sk-ant-second sk-ant-third', encoding='utf-8')
    with pytest.raises(ValueError) as raised:
        chat_config()
    # The file is named by its place in the list: its path stays in the server log, its content nowhere.
    assert 'file 2 of the list' in str(raised.value) and str(tmp_path) not in str(raised.value) and 'sk-ant' not in str(raised.value)
    monkeypatch.setenv('XUANSHU_LLM_API_KEY_FILES', str(tmp_path / 'missing.key'))
    with pytest.raises(ValueError, match='cannot read file 1 of the list'):
        chat_config()
    status = chat_module.chat_status()
    assert status == {'enabled': False, 'reason': 'XUANSHU_LLM_API_KEY_FILES: cannot read file 1 of the list'}


def test_vertex_needs_the_vertex_extra(monkeypatch):
    monkeypatch.setattr(chat_module, '_config_from_env', lambda: (WITH_VERTEX, None))
    real_import = __import__

    def no_google_auth(name, *args, **kwargs):
        if name == 'google.auth':
            raise ImportError(name)
        return real_import(name, *args, **kwargs)

    monkeypatch.setattr('builtins.__import__', no_google_auth)
    status = chat_module.chat_status()
    assert status['enabled'] is False and "xuanshu[chat-vertex]" in status['reason']


def test_run_chat_uses_the_router_for_the_verifier_too(sdk, monkeypatch):
    fake = sdk({'key:sk-one': [APIStatusError(402)]})
    monkeypatch.setattr(chat_module, 'VERIFIERS', {'anthropic': chat_verify.anthropic_verify})
    out = chat_module.run_chat(ChatRequest(messages=[{'role': 'user', 'content': '你好'}]), config=KEYS)
    assert out['reply'] == '好' and out['verification']['status'] == 'failed'
    assert fake.used() == ['key:sk-one', 'key:sk-two', 'key:sk-two']
