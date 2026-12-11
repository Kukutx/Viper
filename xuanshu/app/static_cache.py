"""The page and its static files, read and gzip-compressed once per file version.

Compressing on every download (level 9) cost tens of milliseconds of event-loop time for the larger scripts.
Here each file is read and compressed once, keyed by path, modification time and size, so a changed file is
picked up at the next request. Headers stay those of Starlette's ``FileResponse`` (ETag and Last-Modified from
the file's stat), every response is revalidated with them (304 Not Modified), and as before every file is sent
gzip-compressed to clients that accept it. ``Vary: Accept-Encoding`` goes on the 200 and on the 304 alike (RFC 9110
§15.4.5: a 304 repeats the Vary of the 200 it stands for).
"""
from __future__ import annotations

import gzip
import os
import re
import threading
from typing import NamedTuple

import anyio.to_thread
from starlette.datastructures import Headers, MutableHeaders
from starlette.responses import FileResponse, Response
from starlette.staticfiles import NotModifiedResponse, StaticFiles
from starlette.types import Receive, Scope, Send

_MAX_ENTRIES = 256
_QVALUE = re.compile(r'(?:0(?:\.[0-9]{0,3})?|1(?:\.0{0,3})?)')  # RFC 9110 §12.4.2


def accepts_gzip(accept_encoding: str) -> bool:
    """Whether an ``Accept-Encoding`` value allows gzip (RFC 9110 §12.5.3).

    gzip (or its alias x-gzip) is acceptable when listed with a weight above zero, or, when it is not listed, when
    ``*`` is listed with a weight above zero. ``q=0`` refuses it, and a malformed weight counts as zero, since the
    uncompressed bytes are always acceptable.
    """
    listed: float | None = None
    star: float | None = None
    for item in accept_encoding.split(','):
        coding, *params = (part.strip() for part in item.split(';'))
        coding = coding.lower()
        if not coding:
            continue
        weight = 1.0
        for param in params:
            name, _, value = param.partition('=')
            if name.strip().lower() == 'q':
                value = value.strip()
                weight = float(value) if _QVALUE.fullmatch(value) else 0.0
        if coding in ('gzip', 'x-gzip'):
            listed = weight if listed is None else max(listed, weight)
        elif coding == '*':
            star = weight if star is None else max(star, weight)
    if listed is not None:
        return listed > 0
    return star is not None and star > 0


class _Entry(NamedTuple):
    version: tuple[int, int]  # (st_mtime_ns, st_size)
    raw: bytes
    gzipped: bytes


_entries: dict[str, _Entry] = {}
_lock = threading.Lock()


def _version(stat_result: os.stat_result) -> tuple[int, int]:
    return stat_result.st_mtime_ns, stat_result.st_size


def cached(path: str, stat_result: os.stat_result) -> _Entry | None:
    entry = _entries.get(path)
    return entry if entry is not None and entry.version == _version(stat_result) else None


def load(path: str, stat_result: os.stat_result) -> _Entry:
    """Read (and compress) one file version; blocking, so the server calls it in a worker thread."""
    with open(path, 'rb') as handle:
        raw = handle.read()
    gzipped = gzip.compress(raw, compresslevel=9, mtime=0)
    entry = _Entry(_version(stat_result), raw, gzipped)
    with _lock:
        if path not in _entries and len(_entries) >= _MAX_ENTRIES:
            _entries.pop(next(iter(_entries)))
        _entries[path] = entry
    return entry


class _CachedFile(Response):
    """A 200 response with the file's bytes from the cache, gzip-compressed when the client accepts it."""

    def __init__(self, path: str, stat_result: os.stat_result, headers: MutableHeaders, status_code: int,
                 accepts_gzip: bool) -> None:
        self.path, self.stat_result, self.status_code = path, stat_result, status_code
        self.raw_headers, self.accepts_gzip = list(headers.raw), accepts_gzip
        self.background = None

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        entry = cached(self.path, self.stat_result)
        if entry is None:
            entry = await anyio.to_thread.run_sync(load, self.path, self.stat_result)
        headers = MutableHeaders(raw=list(self.raw_headers))
        body = entry.raw
        if self.accepts_gzip:
            body = entry.gzipped
            headers['content-encoding'] = 'gzip'
        headers['content-length'] = str(len(body))
        await send({'type': 'http.response.start', 'status': self.status_code, 'headers': headers.raw})
        await send({'type': 'http.response.body', 'body': b'' if scope['method'].upper() == 'HEAD' else body})
        if self.background is not None:
            await self.background()


class CachedStaticFiles(StaticFiles):
    """``StaticFiles`` (same lookup, path checks and 304 revalidation) serving bytes from the cache."""

    def file_response(self, full_path, stat_result: os.stat_result, scope: Scope, status_code: int = 200) -> Response:
        request_headers = Headers(scope=scope)
        if 'range' in request_headers:
            return super().file_response(full_path, stat_result, scope, status_code)  # partial content, uncompressed
        response = FileResponse(full_path, status_code=status_code, stat_result=stat_result)
        response.headers.add_vary_header('Accept-Encoding')  # on the 304 as well as on the 200
        if self.is_not_modified(response.headers, request_headers):
            return NotModifiedResponse(response.headers)
        return _CachedFile(str(full_path), stat_result, response.headers, status_code,
                           accepts_gzip(request_headers.get('accept-encoding', '')))

    def page(self, name: str, scope: Scope) -> Response:
        """A file served at its own route (``/``, ``/docs``), with the same caching and revalidation."""
        full_path = os.path.join(str(self.directory), name)
        return self.file_response(full_path, os.stat(full_path), scope)
