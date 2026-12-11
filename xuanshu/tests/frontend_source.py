"""The browser workbench's scripts as tests read them.

static/index.html is the one list of the workbench scripts and their load order. The workbench itself (the files
under static/core, static/feature and static/app) is read here as one text in that order, for tests that check the
client code for a pattern without caring which file holds it.
"""
from __future__ import annotations

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
STATIC = ROOT / 'static'
WORKBENCH_DIRS = ('core', 'feature', 'app')


def page_scripts() -> list[str]:
    """Every script index.html loads, relative to static/, in load order."""
    html = (STATIC / 'index.html').read_text(encoding='utf-8')
    return re.findall(r'<script src="/static/([\w./-]+)"(?: defer)?></script>', html)


def workbench_scripts() -> list[str]:
    return [name for name in page_scripts() if name.split('/')[0] in WORKBENCH_DIRS]


def workbench_js() -> str:
    return '\n'.join((STATIC / name).read_text(encoding='utf-8') for name in workbench_scripts())
