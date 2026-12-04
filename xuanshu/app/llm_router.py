"""Ordered Claude connections: the operator's API keys in turn, then Claude on Google Vertex AI.

Each call starts at the next key, so the keys share the load, and skips a key that was
recently out of credit, rejected or rate limited. Such a key hands the call to the next
key; an outage or a network failure is not the key's fault, so it hands the call straight
to Vertex AI. Earlier connections fail over at once; the last one keeps the SDK's own
retries. A call that already streamed text to the browser never fails over, so an answer
is not written twice. Logs name connections ("anthropic-2", "vertex"), never keys.
"""
from __future__ import annotations

import logging
import threading
import time
from dataclasses import dataclass, field
from typing import Any, Callable, Literal, TypeVar

logger = logging.getLogger('xuanshu.llm')

RATE_LIMITED_PAUSE_SECONDS = 30.0
# Out of credit or a rejected key: try it again after half an hour rather than on every call.
EXHAUSTED_PAUSE_SECONDS = 1800.0

T = TypeVar('T')
Kind = Literal['anthropic', 'vertex']


@dataclass(frozen=True)
class Connection:
    name: str
    kind: Kind
    api_key: str | None = field(default=None, repr=False)
    vertex_project: str | None = None
    vertex_region: str | None = None


class _State:
    def __init__(self) -> None:
        self.lock = threading.Lock()
        self.turn = 0
        self.paused_until: dict[str, float] = {}


_state = _State()


def reset() -> None:
    """Forget key rotation and pauses (tests)."""
    global _state
    _state = _State()


def connections(config: Any, start: str | None = None) -> list[Connection]:
    """The order for one call: every key starting from the next in turn (or from ``start``,
    the key that served the earlier rounds of the same answer, so its prompt cache is
    reused), then Vertex AI. With no keys the SDK reads ANTHROPIC_API_KEY /
    ANTHROPIC_AUTH_TOKEN itself, unless Vertex AI is configured, which is then the only connection."""
    keys = [Connection(f'anthropic-{index}', 'anthropic', api_key=key)
            for index, key in enumerate(config.api_keys, start=1)]
    if keys:
        names = [key.name for key in keys]
        if start in names:
            first = names.index(start)
        else:
            with _state.lock:
                first = _state.turn % len(keys)
                _state.turn += 1
        keys = keys[first:] + keys[:first]
    elif not config.vertex_project:
        keys = [Connection('anthropic', 'anthropic')]
    vertex = ([Connection('vertex', 'vertex', vertex_project=config.vertex_project, vertex_region=config.vertex_region)]
              if config.vertex_project else [])
    return keys + vertex


def client(connection: Connection, last: bool) -> Any:
    import anthropic

    retries = {} if last else {'max_retries': 0}
    if connection.kind == 'vertex':
        return anthropic.AnthropicVertex(project_id=connection.vertex_project, region=connection.vertex_region, **retries)
    if connection.api_key:
        return anthropic.Anthropic(api_key=connection.api_key, **retries)
    return anthropic.Anthropic(**retries)


def claude_api_extras(connection: Connection) -> dict[str, Any]:
    """Request fields only the Claude API takes: re-run a safety-classifier decline on
    Anthropic's recommended fallback model. Vertex AI has no server-side fallback."""
    if connection.kind != 'anthropic':
        return {}
    return {'betas': ['server-side-fallback-2026-07-01'], 'fallbacks': 'default'}


def _error_code(exc: Any) -> Any:
    body = getattr(exc, 'body', None)
    error = body.get('error') if isinstance(body, dict) else None
    details = error.get('details') if isinstance(error, dict) else None
    return details.get('error_code') if isinstance(details, dict) else None


def classify(exc: BaseException) -> tuple[str, float, bool] | None:
    """(reason, pause seconds for this key, whether the next key may help) for errors
    another connection can serve; None for errors that every connection would repeat."""
    import anthropic

    if isinstance(exc, anthropic.APIConnectionError):  # includes timeouts
        return 'unavailable', 0.0, False
    if not isinstance(exc, anthropic.APIStatusError):
        return None
    status = exc.status_code
    if status == 402 or _error_code(exc) == 'enforced_spend_limit_reached':
        return 'out_of_credit', EXHAUSTED_PAUSE_SECONDS, True
    if status == 429:
        return 'rate_limited', RATE_LIMITED_PAUSE_SECONDS, True
    if status in (401, 403):
        return 'key_rejected', EXHAUSTED_PAUSE_SECONDS, True
    if status >= 500:  # includes 529 overloaded
        return 'unavailable', 0.0, False
    return None


def call(config: Any, attempt: Callable[[Any, Connection], T], committed: Callable[[], bool] = lambda: False,
         start: str | None = None) -> T:
    """Run ``attempt(client, connection)`` on each connection in order until one answers.
    ``committed`` returns True once output reached the user; failures after that propagate."""
    order = connections(config, start)
    now = time.monotonic()
    with _state.lock:
        ready = [c for c in order if _state.paused_until.get(c.name, 0.0) <= now]
    # When every connection is paused, trying them beats failing without a request.
    order = ready or order
    skip_keys = False
    for position, connection in enumerate(order):
        last = position == len(order) - 1
        if skip_keys and connection.kind == 'anthropic' and not last:
            continue
        try:
            return attempt(client(connection, last), connection)
        except Exception as exc:
            verdict = None if last or committed() else classify(exc)
            if verdict is None:
                raise
            reason, pause, next_key_may_help = verdict
            if pause:
                with _state.lock:
                    _state.paused_until[connection.name] = time.monotonic() + pause
            skip_keys = skip_keys or not next_key_may_help
            logger.warning('llm connection %s failed (%s); trying the next connection', connection.name, reason)
    raise AssertionError('unreachable: the last connection either answers or raises')
