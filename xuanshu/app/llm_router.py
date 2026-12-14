"""Ordered Claude connections: the operator's API keys in turn, then Claude on Google Vertex AI.

Each call starts at the next key, so the keys share the load, and skips a key that was
recently out of credit, rejected or rate limited. Such a key hands the call to the next
key and rests: a rate-limited key until the response's retry-after, an exhausted or
rejected one for half an hour (longer when retry-after says so). An outage or a network
failure is not the key's fault, so it hands the call straight to Vertex AI; so does a
configuration error (a model the key cannot use), which is logged as an error. A rejected
request (400, 413, 422) is either the request's fault, which every connection repeats, or
the account's (a spend limit or a disabled organisation, which the API can report as a
plain 400 whose wording is not stable): it is tried on the next connections, and only when
one of them accepts it do the connections that rejected it count as unable to serve and
rest; when none accepts it, the first rejection is raised and nothing rests.
Earlier connections fail over at once; the last one keeps the SDK's own retries. A call
that already streamed text to the browser never fails over, so an answer is not written
twice. Logs name connections ("anthropic-2", "vertex"), never keys.
"""
from __future__ import annotations

import logging
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import UTC, datetime
from email.utils import parsedate_to_datetime
from typing import Any, Literal, TypeVar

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


# Error codes the API sends with a 429 or 402 when the key's organisation has spent what it may.
OUT_OF_CREDIT_CODES = frozenset({
    'enforced_spend_limit_reached', 'contract_spend_limit_reached',
    'linked_organization_spend_limit_reached', 'linked_organization_billing_unavailable',
})


def _error_code(exc: Any) -> Any:
    body = getattr(exc, 'body', None)
    error = body.get('error') if isinstance(body, dict) else None
    details = error.get('details') if isinstance(error, dict) else None
    return details.get('error_code') if isinstance(details, dict) else None


def _retry_after(exc: Any) -> float | None:
    """Seconds from the response's retry-after header (a number or an HTTP date), if any."""
    value = exc.response.headers.get('retry-after')
    if not value:
        return None
    try:
        return max(0.0, float(value))
    except ValueError:
        pass
    try:
        return max(0.0, (parsedate_to_datetime(value) - datetime.now(UTC)).total_seconds())
    except (TypeError, ValueError):
        return None


def classify(exc: BaseException) -> tuple[str, float, bool] | None:
    """(reason, pause seconds for this key, whether the next key may help) for errors
    another connection may serve; None for errors that are not the API's answer. A
    rejection (400, 413, 422) is 'rejected': ``call`` decides by whether a later
    connection accepts the same request."""
    import anthropic

    if isinstance(exc, anthropic.APIConnectionError):  # includes timeouts
        return 'unavailable', 0.0, False
    if not isinstance(exc, anthropic.APIStatusError):
        return None
    status, code = exc.status_code, _error_code(exc)
    if status == 402 or code in OUT_OF_CREDIT_CODES:
        return 'out_of_credit', max(EXHAUSTED_PAUSE_SECONDS, _retry_after(exc) or 0.0), True
    if status == 429:
        retry_after = _retry_after(exc)
        return 'rate_limited', RATE_LIMITED_PAUSE_SECONDS if retry_after is None else retry_after, True
    if status in (401, 403) or code == 'organization_on_hold':
        return 'key_rejected', EXHAUSTED_PAUSE_SECONDS, True
    if status >= 500 or status in (408, 409):  # 5xx includes 529 overloaded
        return 'unavailable', 0.0, False
    if status in (400, 413, 422) and code != 'organization_url_fetch_disabled':
        return 'rejected', EXHAUSTED_PAUSE_SECONDS, True
    # 404 (no such model, or not for this organisation) and other unexpected answers: the
    # configuration is wrong, the other keys would get the same; Vertex AI may still serve.
    return 'misconfigured', 0.0, False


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
    rejected: list[tuple[Connection, BaseException]] = []
    for position, connection in enumerate(order):
        last = position == len(order) - 1
        if skip_keys and connection.kind == 'anthropic' and not last:
            continue
        try:
            result = attempt(client(connection, last), connection)
        except Exception as exc:
            verdict = None if committed() else classify(exc)
            if verdict is not None and verdict[0] == 'rejected':
                rejected.append((connection, exc))
                if last:
                    raise rejected[0][1] from None
                continue
            if last or verdict is None:
                raise
            reason, pause, next_key_may_help = verdict
            if pause:
                with _state.lock:
                    _state.paused_until[connection.name] = time.monotonic() + pause
            skip_keys = skip_keys or not next_key_may_help
            logger.log(logging.ERROR if reason == 'misconfigured' else logging.WARNING,
                       'llm connection %s failed (%s); trying the next connection', connection.name, reason)
        else:
            _rest_rejecting(rejected, connection)
            return result
    raise AssertionError('unreachable: the last connection either answers or raises')


def _rest_rejecting(rejected: list[tuple[Connection, BaseException]], accepted_by: Connection) -> None:
    """A request another connection accepted was not at fault: each connection that rejected it
    cannot serve and rests like a key out of credit. Accepted by another key, the rejecting key's
    account is the cause (a warning); accepted only by Vertex AI, it may be every key's account or
    their configuration, which someone has to look at (an error)."""
    for connection, _ in rejected:
        with _state.lock:
            _state.paused_until[connection.name] = time.monotonic() + EXHAUSTED_PAUSE_SECONDS
        logger.log(logging.WARNING if accepted_by.kind == connection.kind else logging.ERROR,
                   'llm connection %s rejected a request that %s accepted; resting it',
                   connection.name, accepted_by.name)
