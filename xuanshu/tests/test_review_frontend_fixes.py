"""Source checks for the workbench fixes made after the independent frontend review (findings F1-F11, N1, N2).

The browser smoke (scripts/browser_smoke.py) drives most of these in Chromium; these checks keep the shape of each fix
in place without a browser.
"""
from __future__ import annotations

import re

from frontend_source import STATIC, workbench_js


def read(name: str) -> str:
    return (STATIC / name).read_text(encoding='utf-8')


def feature_reset(source: str, name: str) -> str:
    """The reset() of one registerFeature call, as text."""
    start = source.index(f"registerFeature('{name}'")
    body = source[start:source.index('\n});', start)]
    return body[body.index('reset('):]


def test_consultation_reset_drops_the_run_out_and_the_person_drafts():
    source = read('feature/integration.js')
    reset = feature_reset(source, 'consult')
    # A reply to a run sent for the chart before is dropped, and so is where the conversation had got to.
    assert 'consultTicket++' in reset and 'consultPending = false' in reset and 'consultCursor = null' in reset
    # Leave to use the birth data (and the second person, and the facts) is about one person.
    assert 'samePerson(previous, currentInput)' in reset
    for key in ('useBirth: false', 'usePartner: false', "partnerDate: ''", "facts: ''"):
        assert key in reset
    # A redraw while a run is out keeps the button disabled.
    assert "if(consultPending){launch.disabled=true;" in source


def test_periods_and_birth_moment_qimen_audit_drop_replies_for_the_chart_before():
    dayun = read('feature/dayun.js')
    assert 'dayunTicket++; dayunPending = false;' in feature_reset(dayun, 'dayun')
    assert 'if (ticket === dayunTicket) {dayunResult = data;' in dayun
    qimen = read('feature/qimen.js')
    assert "if (qimenAuditRun && qimenAuditRun.mode !== 'custom') {qimenAuditRun = null; qimenAuditPending = false;}" in feature_reset(qimen, 'qimen')
    assert 'if (qimenAuditRun !== mine) return;' in qimen


def test_qimen_audit_keeps_unchanged_prefill_out_of_the_check():
    qimen = read('feature/qimen.js')
    payload = qimen[qimen.index('function qimenAuditPayload'):qimen.index('function qimenAuditKept')]
    # Prefilled fields left as they are compare XuanShu with itself: they are not sent.
    assert '!qaKept(d, number, k, v)' in payload
    # A field the user picks is theirs from then on.
    assert 'qaOwn(d, null, key)' in qimen and 'qaOwn(d, n, key)' in qimen and 'touched = true' in qimen
    # A value already there (chosen or from JSON) is not taken over as prefill when it equals XuanShu's.
    assert 'else if (current === value) now[key] = value' not in qimen
    # The result, its print and the export list them apart.
    assert "line.id = 'qimen-audit-prefilled'" in qimen and "'qr-mark is-prefill', '沿用预填'" in qimen
    assert 'prefilled_unchanged: qaKeptExport(kept)' in qimen and 'note: calT(QA_KEPT_NOTE)' in qimen
    i18n = read('i18n.js')
    for text in ('沿用预填、不参与比较：', '这些格子是玄枢自己的值，不计入上面的一致数和结论。', '沿用预填'):
        assert f"['{text}', '" in i18n


def test_workbench_still_builds_dom_nodes_only():
    assert not re.search(r'\.(innerHTML|outerHTML)\s*=|insertAdjacentHTML|document\.write', workbench_js())


def test_one_sticky_offset_for_focus_jumps_and_the_result_reveal():
    css, dom = read('style.css'), read('core/dom.js')
    # The root's scroll padding adds every bar that sticks: header, tool strip and the contents bar while it sticks.
    assert 'html{-webkit-text-size-adjust:100%;scroll-padding-top:calc(var(--header-h) + var(--strip-h, 0px) + var(--page-index-h, 0px) + 14px)}' in css
    # The bar's height goes on the root element (not on #result), so focus moves and scrollIntoView see it.
    assert "document.documentElement.style.setProperty('--page-index-h', px + 'px')" in dom
    assert "result.style.setProperty('--page-index-h'" not in dom
    # No second offset on headings only: the root padding covers every element.
    assert 'h4.subheading{scroll-margin-top:calc(var(--page-index-h' not in css
    # The workspace still lands right under the header, and a tall table still fits under every bar.
    assert 'scroll-margin-top:calc(-1 * (var(--strip-h, 0px) + var(--page-index-h, 0px)))' in css
    assert 'max-height:calc(100vh - var(--header-h) - var(--strip-h, 0px) - var(--page-index-h, 0px) - 40px)' in css
    # A page without a contents bar leaves no height behind.
    assert "if (!document.getElementById('page-index')) setPageIndexHeight(0);" in read('app/view.js')


def test_contents_bar_links_wrap_within_reach():
    css, dom = read('style.css'), read('core/dom.js')
    sticky = css[css.index('.page-index{position:sticky'):]
    sticky = sticky[:sticky.index('}')]
    # No hidden sideways scrolling: links wrap, every one in reach of a pointer.
    assert 'overflow-x:auto' not in sticky and 'scrollbar-width:none' not in sticky and 'nowrap' not in sticky
    # Past two rows the bar stays under the title instead of covering the page.
    assert '.page-index.is-tall{position:static;' in css
    assert 'const PAGE_INDEX_ROWS = 2;' in dom and "nav.classList.toggle('is-tall', rows > PAGE_INDEX_ROWS);" in dom


AUTO_OPEN_PAGES = [  # file, address, page name
    ('feature/audits.js', '/api/annual', 'annual'), ('feature/audits.js', '/api/time-audit', 'time'),
    ('feature/audits.js', '/api/quality-audit', 'quality'), ('feature/audits.js', '/api/deep-review', 'deep'),
    ('feature/dayun.js', '/api/birth-boundaries', 'boundaries'), ('feature/calendar.js', '/api/annual-timeline', 'timeline'),
]


def test_auto_open_pages_drawn_mid_run_show_it_and_keep_the_run():
    fetch = read('core/fetch.js')
    assert 'const chartSlot = url => chartSlots[url] ||= requestSlot({chart: true});' in fetch
    assert 'function chartSlotStatus(url, button, message, busy, failed) {' in fetch
    for name, url, page in AUTO_OPEN_PAGES:
        source = read(name)
        # Drawn while its run is out: button disabled, progress written, a placeholder where the result goes.
        assert f"chartSlotStatus('{url}'," in source, (page, url)
        # A failure that lands after the page was drawn again draws it again, so the message shows and the button frees.
        assert f"active === '{page}'" in source.replace('active===', 'active === ') and 'isConnected' in source, page
    audits = read('feature/audits.js')
    assert "if (busy) [prev, next, now].forEach(b => {if (b) b.disabled = true;});" in audits


def test_star_notes_print_keep_their_fold_and_ask_once():
    assert "const PRINT_OPENS = 'details.notes-fold,details.ev-more,details.sn-notes';" in read('core/dom.js')
    notes = read('feature/starnotes.js')
    # A stable id and one open state, so a translated summary does not close it on the next draw.
    assert "box.id = 'star-notes';" in notes and 'box.open = starNotesOpen;' in notes
    # A request on its way is kept per chart and palace, so drawing the panel again does not ask again.
    assert 'kept.set(palaceName, asked);' in notes and 'await kept.get(palaceName)' in notes
    assert 'kept.delete(palaceName)' in notes  # a failure is asked again next time


def test_qimen_now_is_cast_again_for_a_new_chart_and_officer_names_are_announced_translated():
    assert 'setTimeout(refreshQimenNow);' in feature_reset(read('feature/qimen.js'), 'qimen')
    calendar = read('feature/calendar.js')
    assert "announce(calT(o) + ' ' + calT(OFFICER_STATES[next][0]));" in calendar
    assert "announce(o + ' '" not in calendar


def css_rule(css: str, selector: str) -> str:
    """The declarations of the first rule whose selector list is exactly ``selector``."""
    start = css.index(selector + '{')
    return css[start + len(selector) + 1:css.index('}', start)]


def test_compact_boards_break_english_between_words_and_keep_badges_inside():
    css = read('style.css')
    # A word breaks only when wider than the whole palace or cell; anywhere split English names mid-word.
    palace = css_rule(css, '  .ziwei-wrap:not(.is-full)>.ziwei-board .palace')
    assert 'overflow-wrap:break-word' in palace and 'anywhere' not in palace
    for selector in ('.qimen-cell', '.qimen-grid .q-name'):
        assert 'overflow-wrap:break-word' in css_rule(css, selector) and 'anywhere' not in css_rule(css, selector)
    # A transformation badge goes under its star's name rather than past the palace's edge, sized with the text.
    star = css_rule(css, '  .ziwei-wrap:not(.is-full)>.ziwei-board .star-primary .star')
    assert 'flex-wrap:wrap' in star and 'max-width:100%' in star
    assert 'font-size:.75em' in css_rule(css, '  .ziwei-wrap:not(.is-full)>.ziwei-board .hua')
    # English Qimen names get the palace's width in narrow cells, and a one-column board where even that is too narrow.
    assert ':lang(en) .qimen-grid .q-deity{grid-column:1/-1}' in css
    assert re.search(r'@container \(max-width:\d+rem\)\{:lang\(en\) \.qimen-board\{grid-template-columns:minmax\(0,1fr\)\}', css)
    # A contents link longer than the bar wraps inside it.
    assert '.page-index-link{flex:0 1 auto;max-width:100%}' in css


def test_page_controls_show_icons_from_the_sprite_not_arrow_characters():
    paths = [*(STATIC / 'feature').glob('*.js'), STATIC / 'chat.js']
    sources = {path.name: path.read_text(encoding='utf-8') for path in paths}
    # No control text ends in ↗ ↓ → or steps with ‹ › ←; the icon is decoration and the text stays the name.
    # (A → between two values, as in 甲 → 乙, is notation, not a control label.)
    for name, source in sources.items():
        for literal in re.findall(r"'([^'\\\n]*(?:\\.[^'\\\n]*)*)'", source):
            if re.fullmatch(r'← .+ →', literal):
                continue  # a swipe hint pointing both ways (左右滑动…), a paragraph rather than a control
            assert not re.search(r' [↗↓→]$|^[‹←] | ›$', literal), (name, literal)
    symbols = read('core/symbols.js')
    assert "function withIcon(el, name, before = false)" in symbols
    assert "icon(name, 'icon-sm icon-lead')" in symbols and "icon(name, 'icon-sm icon-trail')" in symbols
    assert "withIcon(append(parent, 'a', cls, text), 'external')" in read('core/dom.js')
    index = read('index.html')
    used = set(re.findall(r"withIcon\([^;]*?'(external|download|chevron-[a-z]+)'", workbench_js() + read('core/dom.js')))
    assert used >= {'download', 'chevron-down', 'chevron-left', 'chevron-right'}
    for name in used | {'external'}:
        assert f'<symbol id="i-{name}"' in index, name
    # The labels without their arrows are in the dictionary.
    ui = read('i18n.js')
    for label in ('下载 JSON', '下载 Markdown 报告', '下载全部 JSON', '导出咨询报告 Markdown', '导出带证据的 Markdown',
                  '完整报告与重跑方法', '打开参考来源', '方法出处', '早五年', '晚五年', '本宫飞化与古籍注解'):
        assert f"['{label}', '" in ui, label


def test_review_three_follow_ups():
    """Second review: term times off their listed day, drafts typed before the first chart, a prefill for another moment."""
    symbols, calendar = read('core/symbols.js'), read('feature/calendar.js')
    # A 1912–1928 term just before the Beijing-meridian midnight carries the next UTC+8 date: every place that shows a
    # term time on its day goes through one helper, which then writes the date as well.
    assert 'const termClock = (iso, day) => iso.slice(0, 10) === day ?' in symbols
    # (The month's term chips always write the date, so they read the instant as it is.)
    assert "term.append(' ' + termClock(t.time_china, d.date) + ' ');" in calendar  # the day's detail
    assert "termText(t.name) + ' ' + termClock(t.time_china, d.date)" in calendar  # the day cell's name for screen readers
    assert "time: termClock(j.time_china, d.date)" in calendar  # the officer calendar's jie line
    assert "t.name + ' ' + termClock(t.time_china, d.date)" in symbols  # the text and spreadsheet export
    # A draft written before the first chart is kept for it; only another person clears it.
    for name in ('feature/integration.js', 'feature/dayun.js', 'feature/report.js'):
        assert 'previous && !samePerson(previous, currentInput)' in read(name), name
    # The Qimen prefill belongs to the moment it was cast for; another moment makes its values the reference's again.
    qimen = read('feature/qimen.js')
    assert "d.prefill = {...prefill, moment: JSON.stringify(moment)}" in qimen
    assert "d.prefill.moment === JSON.stringify(qimenAuditMoment(d))" in qimen
    assert "const now = qaPrefillNow(d), pre = now && (number === null ? now.root : now.palaces[number]);" in qimen
    assert "confirmPre.id = 'qimen-audit-prefill-confirm'" in qimen and "stalePre.id = 'qimen-audit-prefill-stale'" in qimen
