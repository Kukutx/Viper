"""The page chrome: grouped tool navigation that sticks under the header, the workspace bar, the introduction that
folds away, the first tool opened, results scrolled into view and the drawn icons."""
import re
from pathlib import Path

from frontend_source import workbench_js

ROOT = Path(__file__).resolve().parents[1]
CSS = (ROOT / 'static/style.css').read_text(encoding='utf-8')
APP = workbench_js()
HTML = (ROOT / 'static/index.html').read_text(encoding='utf-8')
THEME = (ROOT / 'static/theme.js').read_text(encoding='utf-8')
CHAT = (ROOT / 'static/chat.js').read_text(encoding='utf-8')
NAV = (ROOT / 'static/feature/navigation.js').read_text(encoding='utf-8')


def test_groups_select_the_strip_of_tools():
    # The selected group is the open tool's group: its button is pressed, only its tools are shown and the tablist is
    # named by it. A group's button opens the tool last used in it, so a selected tab is always on show.
    body = NAV[NAV.index('function updateToolNavigation() {'):NAV.index('// The arrow keys, Home and End move along the groups')]
    assert "toolGroups.forEach(other => other.setAttribute('aria-pressed', String(other === group)));" in body
    assert "tabs.forEach(other => {other.hidden = other.dataset.group !== key;});" in body
    assert "$('#workspace-tabs').setAttribute('aria-labelledby', group.id);" in body
    assert "const tab = lastInGroup.get(group.dataset.group) || groupTabs(group.dataset.group)[0];" in body
    # activateTab shows the new group before its pill slides.
    view = APP[APP.index('function activateTab(tab, updateUrl = true) {'):]
    assert view.index('updateToolNavigation();') < view.index('slideTabPill(previous, tab);')
    # The arrow keys walk the groups; on the tabs they cross into the neighbouring group, Home and End stay in it.
    assert "toolGroups[next].focus();" in NAV
    assert "tabs[(at + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length]" in APP
    assert "const next = event.key === 'Home' ? shown[0] : event.key === 'End' ? shown[shown.length - 1]" in APP


def test_the_navigation_sticks_under_the_header_and_keeps_headings_clear():
    assert '.tool-nav{position:sticky;top:calc(var(--header-h) - var(--groups-h, 44px));z-index:30;' in CSS
    # Once stuck, the groups tuck under the header (out of the tab order) and the strip leads with the list button.
    assert '.tool-nav.is-stuck .tool-groups{visibility:hidden}' in CSS
    assert '.tool-nav:is(.is-stuck,.is-compact) .tool-all,.tool-strip.is-crowded .tool-all{display:inline-flex}' in CSS
    # Where the six groups do not fit one row, the navigation turns compact: the strip's group button stands in.
    assert '.tool-nav.is-compact .tool-groups{display:none}' in CSS
    assert "toolNav.classList.toggle('is-compact', bar.scrollWidth > bar.clientWidth + 1);" in NAV
    assert "root.style.setProperty('--strip-h', Math.ceil(toolStrip.getBoundingClientRect().height) + 'px');" in NAV
    # A heading scrolled to or a field reached with Tab is never left under the header, the strip or a page's sticky
    # contents bar (--page-index-h, core/dom.js).
    assert ('html{-webkit-text-size-adjust:100%;scroll-padding-top:calc(var(--header-h) + var(--strip-h, 0px) + '
            'var(--page-index-h, 0px) + 14px)}') in CSS
    # The workspace itself, scrolled to, starts at its top edge.
    assert 'scroll-margin-top:calc(-1 * (var(--strip-h, 0px) + var(--page-index-h, 0px)))' in CSS


def test_every_tool_is_listed_in_one_dialog():
    assert '<dialog class="tool-sheet" id="tool-sheet" aria-labelledby="tool-sheet-title">' in HTML
    assert ('<button type="button" class="tool-all" id="tool-all" aria-haspopup="dialog"') in HTML
    sheet = NAV[NAV.index('function openToolSheet() {'):NAV.index("$('#tool-all').addEventListener('click', openToolSheet);")]
    assert "list.setAttribute('aria-labelledby', head.id);" in sheet and "button.setAttribute('aria-current', 'true');" in sheet
    assert "toolSheet.close(); activateTab(tab); tab.focus();" in sheet
    # On a phone the groups give way to the strip's one button and the list rises from the bottom.
    phone = CSS[CSS.index('  /* One sticky row: the group button that lists every tool, then the group\'s tools. */'):]
    assert phone.startswith("  /* One sticky row: the group button that lists every tool, then the group's tools. */\n  .tool-groups{display:none}")
    assert '.tool-sheet{width:100%;max-width:100%;max-height:85vh;max-height:85dvh;margin:auto 0 0;' in phone


def test_workspace_bar_names_the_tool_and_folds_its_actions():
    assert '<h2 id="ws-title">命盘工作台</h2>' in HTML and 'class="section-num"' not in HTML and '.section-num' not in CSS
    assert "$('#ws-title').textContent = sourceText(tab);" in NAV
    # The birth chip opens the form; the search button opens the palette; share, print and export fold into a menu
    # on a phone that closes on Escape or a press outside it.
    assert '<button type="button" class="birth-chip" id="birth-chip" data-tip="修改出生信息">' in HTML
    assert "$('#birth-chip').addEventListener('click', () => focusBirthField('birth_datetime'));" in NAV
    assert 'aria-expanded="false" aria-controls="ws-actions" aria-label="更多操作"' in HTML
    assert "[wsMore, wsActions].forEach(el => el.addEventListener('keydown', event => {if (event.key === 'Escape' && wsActions.classList.contains('is-open')) {setMoreOpen(false); wsMore.focus();}}));" in NAV


def test_the_introduction_folds_only_on_a_click_and_can_come_back():
    assert '<button type="button" class="hero-hide" id="intro-hide" aria-controls="hero"' in HTML
    assert 'id="intro-show" aria-controls="hero" aria-expanded="false" aria-label="显示介绍"' in HTML
    # Stored only from the button's click, removed again when the introduction is shown.
    body = NAV[NAV.index("const INTRO_KEY = 'xuanshu-intro';"):NAV.index('// Today\'s chip sits in the header')]
    assert "if (collapsed) localStorage.setItem(INTRO_KEY, 'collapsed'); else localStorage.removeItem(INTRO_KEY);" in body
    assert "$('#intro-hide').addEventListener('click', () => {setIntroCollapsed(true); $('#intro-show').focus();});" in body
    assert NAV.count('localStorage.setItem(INTRO_KEY') == 1
    # Applied before the first paint, so a returning visitor never sees it flash.
    assert "if (localStorage.getItem('xuanshu-intro') === 'collapsed') root.dataset.intro = 'collapsed';" in THEME
    assert ':root[data-intro="collapsed"] .hero{display:none}' in CSS
    assert ':root[data-intro="collapsed"] .intro-show{display:inline-grid}' in CSS
    # Today's chip stays in view: in the header, or on a phone at the head of the introduction, which keeps it.
    assert "home = phoneScreen && phoneScreen.matches ? $('.hero-main') : $('#header-today');" in NAV
    assert '  :root[data-intro="collapsed"] .hero :is(h1,.hero-hide){display:none}' in CSS


def test_first_tool_without_a_model_is_today_and_the_chat_tab_says_so():
    init = APP[APP.index('const LANDING_WAIT = 2500;'):]
    # A tool named in the address opens at once; otherwise the chat service's answer decides, waited for (at most
    # LANDING_WAIT) with nothing drawn, so no tool flashes and is replaced.
    assert "const ready = initialTab ? Promise.resolve() : Promise.race([status, new Promise(resolve => setTimeout(resolve, LANDING_WAIT))]);" in init
    assert "if (!tabsShown) activateTab(" in init
    assert "let active = '';" in APP
    # The chat tab carries a 未启用 badge while the service says no model is configured, not when it could not be read.
    assert "const off = !!chatStatus && chatStatus.enabled === false && !chatStatus.unread;" in NAV
    assert "append(tab, 'span', 'tab-badge', '未启用');" in NAV
    assert '  markChatTab();\n  return chatStatus;\n}' in CHAT and "{enabled:false, unread:true, reason:'无法连接对话服务'}" in CHAT


def test_a_result_below_the_fold_is_brought_into_view():
    body = APP[APP.index('const RUN_REVEAL_WAIT = 20000;'):APP.index('// The tool strip stays under the header')]
    # Only for a run the user pressed, after the run is over and only if the user stayed where they were.
    assert "event.isTrusted && event.target instanceof Element && event.target.closest('button[id$=\"-run\"]')" in body
    assert "if (active !== watch.tool || Math.abs(scrollY - watch.y) > 40) return;" in body
    assert "if (!start || start.getBoundingClientRect().top < innerHeight - 96) return;" in body
    assert "behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'" in body
    assert '.xs-landed{animation:xs-landed 1.6s var(--ease)}' in CSS
    # After a chart is cast on a desk the form scrolls back to its top (unless a field there has the focus); a press
    # on the sticky button does not scroll the form to it first.
    assert "$('#input-panel').scrollTo({top: 0});" in APP
    assert "event.currentTarget.focus({preventScroll: true});" in APP


def test_run_buttons_stay_in_reach_on_a_phone():
    assert '.run-bar{position:sticky;bottom:0;z-index:2;margin:0 -18px -18px;padding:6px 18px max(14px,env(safe-area-inset-bottom));' in CSS
    assert '#result :is(div,section):has(>button[id$="-run"]):not(:has(input,select,textarea)){position:sticky;bottom:0;' in CSS
    assert 'name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"' in HTML


def test_chrome_icons_are_drawn_not_typed():
    body = HTML[HTML.index('<body'):]
    # No platform-dependent symbol characters in the page chrome (key names on keycaps are text).
    plain = re.sub(r'<kbd[^>]*>.*?</kbd>', '', body)
    assert not re.findall('[←-⇿⌀-⏿■-◿☀-➿⋯‹›]', plain)
    # One sprite of stroked symbols drawn in the text colour; every icon used is defined, hidden from assistive
    # technology and never focusable; an icon-only button has a name of its own.
    used = set(re.findall(r'<use href="#(i-[a-z-]+)"/>', HTML)) | {'i-' + name for name in re.findall(r"icon\('([a-z-]+)'", APP)}
    assert used and used == set(re.findall(r'<symbol id="(i-[a-z-]+)"', HTML))
    drawn = re.findall(r'<svg class="icon[^"]*"[^>]*>', HTML)
    assert drawn and all(tag.endswith(' aria-hidden="true" focusable="false">') for tag in drawn)
    assert '.icon{flex:none;width:1.15em;height:1.15em;fill:none;stroke:currentColor;stroke-width:1.5;' in CSS
    for button in re.findall(r'<button[^>]*class="icon-btn[^"]*"[^>]*>', HTML):
        assert 'aria-label="' in button, button
    # Icons drawn by the pages are built as nodes (core/symbols.js icon), never from markup; the arrow-only buttons
    # they sit in are named by aria-label.
    assert "const svg = document.createElementNS(SVG_NS, 'svg'), use = document.createElementNS(SVG_NS, 'use');" in APP
    assert "button.setAttribute('aria-label', words);" in APP and "prev.setAttribute('aria-label', month ? '上一个流月' : '前一天');" in APP
    assert not re.search(r"'[‹›]'", APP)
