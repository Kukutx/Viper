"""Strict RFC 9728 discovery and JWT verification for an external OAuth issuer.

This module is deliberately a *resource server*, not an identity provider:
passwords, account registration, client secrets and refresh tokens belong to
an external, independently secured authorization server (OIDC/OAuth).
"""
from __future__ import annotations

import hashlib
import hmac
import os
import threading
import time
from functools import lru_cache
from urllib.parse import urlsplit

import jwt
from jwt import PyJWKClient
from jwt.exceptions import PyJWTError

SCOPE = 'astro:read'


def _https_url(value: str) -> bool:
    if not value or len(value) > 2048:
        return False
    try:
        parsed = urlsplit(value)
    except ValueError:
        return False
    try:
        return (parsed.scheme == 'https' and bool(parsed.hostname) and
                parsed.username is None and parsed.password is None and
                parsed.fragment == '' and parsed.query == '' and
                parsed.port in (None, 443))
    except ValueError:
        return False


def config() -> dict | None:
    """Return validated OAuth settings, or fail closed for partial configuration."""
    keys = ('ASTRO_OAUTH_ISSUER', 'ASTRO_OAUTH_JWKS_URL',
            'ASTRO_OAUTH_AUDIENCE', 'ASTRO_PUBLIC_BASE_URL')
    values = {name: os.environ.get(name, '').strip() for name in keys}
    if not any(values.values()):
        return None
    if not all(_https_url(value) for value in values.values()):
        raise ValueError('OAuth requires HTTPS issuer, JWKS, audience and public base URL')
    issuer, jwks, audience, base = [values[name].rstrip('/') for name in keys]
    if urlsplit(jwks).netloc != urlsplit(issuer).netloc:
        raise ValueError('OAuth JWKS URL must share the issuer HTTPS host')
    if urlsplit(audience).netloc != urlsplit(base).netloc or audience != base + '/mcp':
        raise ValueError('OAuth audience must equal ASTRO_PUBLIC_BASE_URL/mcp')
    if urlsplit(base).path not in ('', '/'):
        raise ValueError('ASTRO_PUBLIC_BASE_URL must be the HTTPS origin without path')
    return {'issuer': issuer, 'jwks': jwks, 'audience': audience,
            'base': base, 'resource_metadata': base + '/.well-known/oauth-protected-resource/mcp'}


@lru_cache(maxsize=8)
def jwks_client(url: str) -> PyJWKClient:
    # PyJWT caches complete JWKS for 5 minutes; key rotation uses bounded refresh.
    return PyJWKClient(url, cache_jwk_set=True, lifespan=300, timeout=5)


def token_ok(value: str) -> bool:
    """Offline JOSE checks before bounded JWKS lookup; deny on any failure."""
    cfg = config()
    if not cfg or not value or len(value) > 8192:
        return False
    if _recently_verified(value, cfg):
        return True
    try:
        header = jwt.get_unverified_header(value)
        if header.get('alg') not in ('RS256', 'ES256') or not isinstance(header.get('kid'), str):
            return False
        if not 1 <= len(header['kid']) <= 256:
            return False
        key = jwks_client(cfg['jwks']).get_signing_key_from_jwt(value).key
        claims = jwt.decode(value, key=key, algorithms=['RS256', 'ES256'],
                            issuer=cfg['issuer'], audience=cfg['audience'],
                            options={'require': ['sub', 'iss', 'aud', 'exp'], 'strict_aud': True},
                            leeway=10)
        if not isinstance(claims.get('sub'), str) or not claims['sub'].strip():
            return False
        scopes = claims.get('scope', claims.get('scp', ''))
        if isinstance(scopes, str):
            scopes = scopes.split(' ')
        if not isinstance(scopes, list) or SCOPE not in scopes:
            return False
        _remember(value, cfg, float(claims['exp']))
        return True
    except (PyJWTError, ValueError, TypeError, OSError):
        return False


def bearer_token(header: str) -> str | None:
    """The credentials of an ``Authorization: Bearer <token>`` header; the scheme is case-insensitive (RFC 9110)."""
    scheme, _, supplied = header.partition(' ')
    if scheme.lower() != 'bearer' or not supplied.strip():
        return None
    return supplied.strip()


def static_token_ok(supplied: str) -> bool:
    """Constant-time comparison with MCP_BEARER_TOKEN. Bytes, not str: compare_digest refuses non-ASCII text."""
    static_token = os.environ.get('MCP_BEARER_TOKEN', '')
    return bool(static_token) and hmac.compare_digest(supplied.encode('utf-8', 'surrogateescape'),
                                                      static_token.encode('utf-8', 'surrogateescape'))


# Tokens verified recently: sha256(token) -> monotonic deadline. A browser or agent sends the same token with
# every request, so a short cache spares a signature check (and a possible JWKS fetch) per call. A token stays
# valid here for at most VERIFIED_TTL seconds and never past its own exp claim.
VERIFIED_TTL = 60
_VERIFIED_MAX = 256
_verified: dict[str, float] = {}
_verified_lock = threading.Lock()


def _cache_key(value: str, cfg: dict) -> str:
    # The issuer settings are part of the key: a token checked under one configuration proves nothing under another.
    material = '\n'.join((cfg['issuer'], cfg['jwks'], cfg['audience'], value))
    return hashlib.sha256(material.encode('utf-8', 'surrogateescape')).hexdigest()


def _remember(value: str, cfg: dict, exp: float) -> None:
    deadline = time.monotonic() + max(0.0, min(VERIFIED_TTL, exp - time.time()))
    key = _cache_key(value, cfg)
    with _verified_lock:
        if len(_verified) >= _VERIFIED_MAX:
            now = time.monotonic()
            for stale in [k for k, until in _verified.items() if until <= now] or list(_verified)[:_VERIFIED_MAX // 4]:
                _verified.pop(stale, None)
        _verified[key] = deadline


def _recently_verified(value: str, cfg: dict) -> bool:
    key = _cache_key(value, cfg)
    with _verified_lock:
        until = _verified.get(key)
        if until is not None and until <= time.monotonic():
            del _verified[key]
            until = None
    return until is not None


def is_authorized(header: str) -> bool:
    supplied = bearer_token(header)
    if supplied is None:
        return False
    # An enabled external OAuth issuer is the only authority in public mode:
    # a stale static development token must not bypass scope/audience checks.
    if config() is not None:
        return token_ok(supplied)
    return static_token_ok(supplied)


def needs_network(header: str) -> bool:
    """Whether checking this header may block on the issuer's JWKS (OAuth on and the token not verified recently);
    the web server then runs the check in a worker thread instead of on the event loop."""
    supplied = bearer_token(header)
    if supplied is None:
        return False
    cfg = config()
    return cfg is not None and not _recently_verified(supplied, cfg)


def challenge() -> str:
    cfg = config()
    if cfg:
        return f'Bearer resource_metadata="{cfg["resource_metadata"]}", scope="{SCOPE}"'
    return 'Bearer'


def metadata() -> dict:
    cfg = config()
    if not cfg:
        raise ValueError('External OAuth is not configured')
    return {
        'resource': cfg['audience'],
        'authorization_servers': [cfg['issuer']],
        'scopes_supported': [SCOPE],
        'bearer_methods_supported': ['header'],
        'resource_documentation': cfg['base'] + '/docs',
    }
