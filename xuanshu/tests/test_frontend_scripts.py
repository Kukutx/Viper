"""The browser workbench is split into classic scripts that share one global scope (static/core, static/feature,
static/app). index.html loads them as `defer` scripts in a fixed order: a file may use, while it loads, only what the
files before it declared, and a name declared at the top level of two scripts is a SyntaxError that silently
disables the whole later file. These checks need no JavaScript tooling: a small tokenizer finds each script's
top-level declarations.
"""
from __future__ import annotations

import re
from pathlib import Path

from frontend_source import STATIC, WORKBENCH_DIRS, page_scripts, workbench_scripts

# The order index.html must keep. Shared foundations first (DOM helpers, state, form input, tables, chart requests),
# then one file per feature, then the page shell (render, tabs, birth form) and start-up. A file may call into a
# later one only from code that runs after start-up (event handlers, renders).
WORKBENCH_ORDER = [
    'core/dom.js', 'core/state.js', 'core/input.js', 'core/symbols.js', 'core/fetch.js', 'core/features.js',
    'feature/navigation.js', 'feature/qimen.js', 'feature/ziwei.js', 'feature/starnotes.js', 'feature/bazi.js', 'feature/calendar.js',
    'feature/decision.js', 'feature/rules.js', 'feature/relations.js', 'feature/today.js', 'feature/lookup.js',
    'feature/audits.js', 'feature/report.js', 'feature/dayun.js', 'feature/integration.js', 'feature/share.js',
    'app/view.js', 'app/form.js', 'app/init.js',
]
PAGE_ORDER = ['theme.js', 'common.js', 'markdown.js', 'chat.js', *WORKBENCH_ORDER, 'vault.js', 'cities.js', 'tips.js', 'datepicker.js',
              'i18n.js']
# i18n.js adds these to the same page when a language needs them.
LANGUAGE_TABLES = ['zh-tw-map.js', 'i18n-extra.js']

_WORD = re.compile(r'(?:[^\W\d]|\$)[\w$]*')  # identifiers may be any Unicode letters (CJK object keys)
_PUNCT = re.compile(r'=>|\.\.\.|[=!]==?|\*\*=?|<<=?|>>>?=?|[<>]=?|&&=?|\|\|=?|\?\?=?|\?\.(?!\d)|\+\+|--|[-+*/%&|^]=?|[={}()\[\];,.:?~!#@]')
# After these a slash starts a regular expression, not a division.
_REGEX_AFTER_WORDS = {'return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void', 'throw', 'case', 'do',
                      'else', 'yield', 'await'}


def tokens(source: str):
    """(kind, text, depth, newline_before) for each token outside comments; strings and regexes are one token."""
    out, i, n, depth, newline, stack = [], 0, len(source), 0, True, []
    while i < n:
        c = source[i]
        if c == '\n':
            newline, i = True, i + 1
            continue
        if c.isspace():
            i += 1
            continue
        if source.startswith('//', i):
            i = source.find('\n', i)
            i = n if i < 0 else i
            continue
        if source.startswith('/*', i):
            i = source.index('*/', i + 2) + 2
            continue
        if c in '\'"':
            j = i + 1
            while source[j] != c:
                j += 2 if source[j] == '\\' else 1
            out.append(('str', source[i:j + 1], depth, newline))
            i, newline = j + 1, False
            continue
        if c == '`' or (c == '}' and stack and stack[-1] == depth):
            # A template literal, or its continuation after a ${...} part closes.
            if c == '}':
                stack.pop()
                depth -= 1
            j = i + 1
            while True:
                if source[j] == '\\':
                    j += 2
                elif source[j] == '`':
                    j += 1
                    break
                elif source.startswith('${', j):
                    depth += 1
                    stack.append(depth)
                    j += 2
                    break
                else:
                    j += 1
            out.append(('str', source[i:j], depth, newline))
            i, newline = j, False
            continue
        if c == '/':
            prev = out[-1] if out else None
            if prev is None or (prev[0] == 'punct' and prev[1] not in (')', ']', '}')) or (
                    prev[0] == 'word' and prev[1] in _REGEX_AFTER_WORDS):
                j, in_class = i + 1, False
                while in_class or source[j] != '/':
                    if source[j] == '\\':
                        j += 1
                    elif source[j] == '[':
                        in_class = True
                    elif source[j] == ']':
                        in_class = False
                    j += 1
                j += 1
                while j < n and (source[j].isalnum()):
                    j += 1
                out.append(('regex', source[i:j], depth, newline))
                i, newline = j, False
                continue
        match = _WORD.match(source, i)
        if match:
            out.append(('word', match.group(), depth, newline))
            i, newline = match.end(), False
            continue
        if c.isdigit():
            match = re.compile(r'[\w.]+').match(source, i)
            out.append(('num', match.group(), depth, newline))
            i, newline = match.end(), False
            continue
        match = _PUNCT.match(source, i)
        assert match, f'unexpected character {c!r} at {i}'
        text = match.group()
        if text in '{([':
            out.append(('punct', text, depth, newline))
            depth += 1
        elif text in '})]':
            depth -= 1
            out.append(('punct', text, depth, newline))
        else:
            out.append(('punct', text, depth, newline))
        i, newline = match.end(), False
    assert depth == 0 and not stack, 'unbalanced brackets'
    return out


def _pattern_names(toks, k):
    """Names bound by the binding at toks[k] (an identifier or a destructuring pattern); returns (names, next index)."""
    kind, text, depth, _ = toks[k]
    if kind == 'word':
        return [text], k + 1
    names, j = [], k + 1
    # Inside {a, b: c, d = 1, ...rest} or [a, , b = 2]: a name followed by ':' is a key, not a binding.
    while not (toks[j][2] == depth and toks[j][1] in '}]'):
        if toks[j][2] == depth + 1:
            word = toks[j][0] == 'word'
            follows = toks[j + 1][1] if j + 1 < len(toks) else ''
            before = toks[j - 1][1]
            if word and follows != ':' and before in ('{', '[', ',', '...', ':'):
                names.append(toks[j][1])
        j += 1
    return names, j + 1


_STATEMENT_WORDS = {'let', 'const', 'var', 'function', 'async', 'class', 'if', 'for', 'while', 'do', 'try', 'switch',
                    'return', 'throw', 'document', 'window'}


def top_level_names(source: str) -> list[str]:
    toks, names, k = tokens(source), [], 0
    while k < len(toks):
        kind, text, depth, newline = toks[k]
        before = toks[k - 1] if k else None
        starts = before is None or before[1] in (';', '}') or newline
        if depth or kind != 'word' or not starts:
            k += 1
            continue
        if text == 'async' and toks[k + 1][1] == 'function':
            k += 1
            text = 'function'
        if text in ('function', 'class'):
            j = k + 1 + (toks[k + 1][1] == '*')
            names.append(toks[j][1])
            k = j + 1
            continue
        if text in ('let', 'const', 'var') and toks[k + 1][0] == 'word' or (
                text in ('let', 'const', 'var') and toks[k + 1][1] in '{['):
            j = k + 1
            while True:
                found, j = _pattern_names(toks, j)
                names.extend(found)
                # Skip the initializer to the next declarator or the end of the statement.
                while j < len(toks):
                    t = toks[j]
                    if t[2] == 0 and t[1] in (',', ';'):
                        break
                    if t[2] == 0 and t[3] and t[0] == 'word' and t[1] in _STATEMENT_WORDS and toks[j - 1][1] not in (
                            '=', '(', ',', '?', ':', '&&', '||', '??', '+', '-', '=>'):
                        break
                    j += 1
                if j < len(toks) and toks[j][1] == ',':
                    j += 1
                    continue
                break
            k = j
            continue
        k += 1
    return names


def _source(name: str) -> str:
    return (STATIC / name).read_text(encoding='utf-8')


def test_index_html_loads_the_workbench_in_dependency_order():
    assert page_scripts() == PAGE_ORDER
    assert workbench_scripts() == WORKBENCH_ORDER
    html = _source('index.html')
    # Every workbench script is deferred, so they run in document order after parsing; theme.js alone runs at once.
    for name in PAGE_ORDER[1:]:
        assert f'<script src="/static/{name}" defer></script>' in html, name
    assert '<script src="/static/theme.js"></script>' in html


def test_every_workbench_file_is_loaded_and_strict():
    on_disk = sorted(p.relative_to(STATIC).as_posix() for folder in WORKBENCH_DIRS for p in (STATIC / folder).rglob('*.js'))
    assert on_disk == sorted(WORKBENCH_ORDER), 'a script under static/core, feature or app is not in index.html'
    assert not (STATIC / 'app.js').exists()
    for name in WORKBENCH_ORDER:
        assert _source(name).startswith("'use strict';\n"), name


def test_no_top_level_name_is_declared_twice_on_one_page():
    def check(scripts):
        seen: dict[str, str] = {}
        for name in scripts:
            for declared in top_level_names(_source(name)):
                assert declared not in seen, f'{declared} is declared at the top level of {seen[declared]} and {name}'
                seen[declared] = name
        return seen
    workbench = check([*PAGE_ORDER, *LANGUAGE_TABLES])
    assert {'$', 'render', 'readInput', 'postForChart', 'activateTab', 'renderChat', 'UI_TEXT'} <= set(workbench)
    api_page = re.findall(r'<script src="/static/([\w./-]+)"', _source('api.html'))
    assert 'api.js' in api_page
    check([*api_page, *LANGUAGE_TABLES])


def test_declaration_scanner_sees_every_kind_of_declaration():
    sample = '''
'use strict';
const a = 1, b = {x: [1, 2], y: `t${1 + {z: 2}.z}`}, c = /[/]}/g;
let {d, e: f, g = 3, ...h} = {}, [i, , j = 4] = [];
function k() { const inner = 1; }
async function l() {}
class M {}
var n = x => { let o; }
if (true) { const p = 1; }
const q = a
  ? b
  : c
const r = '}' + "{"
'''
    assert top_level_names(sample) == ['a', 'b', 'c', 'd', 'f', 'g', 'h', 'i', 'j', 'k', 'l', 'M', 'n', 'q', 'r']


def _registered_keys(js: str, part: str) -> set[str]:
    """Top-level keys of every ``part: {...}`` object passed to registerFeature (core/features.js)."""
    keys: set[str] = set()
    for match in re.finditer(r'\b' + part + r': \{', js):
        depth, i, body = 1, match.end(), []
        while depth:
            ch = js[i]
            depth += ch == '{'
            depth -= ch == '}'
            body.append(ch if depth == 1 else ' ')
            i += 1
        keys |= {m.group(2) for m in re.finditer(r"(?:^|,)\s*('?)([\w-]+)\1:", ''.join(body))}
    return keys


def test_every_tab_is_drawn_by_a_registered_tool():
    # A tool registers its tabs, reset, export sections and automatic run in its own file (core/features.js);
    # renderView has no list of its own, so a tab nobody registered would draw the data page.
    tabs = set(re.findall(r'data-tab="([\w-]+)"', _source('index.html')))
    js = ''.join(_source(name) for name in WORKBENCH_ORDER)
    pages, chart_pages = _registered_keys(js, 'pages'), _registered_keys(js, 'chartPages')
    assert not pages & chart_pages
    assert tabs == pages | chart_pages, (tabs - pages - chart_pages, pages | chart_pages - tabs)
    assert 'registerFeature(' not in _source('core/features.js').split('function registerFeature', 1)[1].split('\n}', 1)[1]
    # A feature file registers at its end, after every function it names is declared.
    for name in WORKBENCH_ORDER:
        source = _source(name)
        if name.startswith('feature/') and 'registerFeature(' in source:
            tail = source[source.index('registerFeature('):]
            assert not re.search(r'^(?:async )?function ', tail, re.M), name
