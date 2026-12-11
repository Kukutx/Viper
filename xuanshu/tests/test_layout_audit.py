"""Layout fixes from the interface audit: things that overlapped, were cut off or fell back to the wrong font."""
import re
from pathlib import Path

from frontend_source import workbench_js

ROOT = Path(__file__).resolve().parents[1]
RAW_CSS = (ROOT / 'static/style.css').read_text(encoding='utf-8')
# Font sizes are tokens of one type scale (--fs-*, defined once on :root); the rules below are checked with each
# token replaced by its value, so they read as the sizes the browser uses.
FS = dict(re.findall(r'--(fs-[\w-]+):([^;}]+)', RAW_CSS[:RAW_CSS.index('}')]))
CSS = re.sub(r'var\(--(fs-[\w-]+)\)', lambda m: FS[m.group(1)], RAW_CSS)
APP = workbench_js()
HTML = (ROOT / 'static/index.html').read_text(encoding='utf-8')


def test_sidebar_button_stays_on_the_panel_edge():
    assert '<div class="run-bar">' in HTML
    assert '@media(min-width:861px){.run-bar{position:sticky;bottom:-22px;' in CSS


def test_day_pillar_badge_and_english_headings():
    # The badge is a ribbon along the pillar's top, in the room every pillar keeps there, instead of over its heading;
    # English headings are not letter-spaced.
    assert '.pillar-badge{display:block;margin:calc(-1 * var(--pad-top)) calc(-1 * var(--pad-x)) 6px;' in CSS
    assert ':lang(en) .pillar-head{letter-spacing:.02em}' in CSS
    # A narrow pillar puts the void mark under its branch.
    assert '.pillar{container:pillar / inline-size}' in CSS and '@container pillar (max-width:240px){:lang(en) .void-mark' in CSS


def test_latin_text_uses_the_sans_face():
    assert '--sans:' in CSS and 'font:.875rem/1.65 var(--sans)' in CSS
    assert '.void-mark{position:absolute;top:4px;left:calc(100% + 6px);font-family:var(--sans);' in CSS
    rule = re.search(r':lang\(en\) :is\(([^)]*(?:\([^)]*\)[^)]*)*)\)\{font-family:var\(--sans\)\}', CSS)
    assert rule and all(s in rule.group(1) for s in ('.wuxing-detail h5 b', '.element-bar>b', '.transform-star', '.cal-title', '.share-text'))
    # The share card's Zi Wei rows follow the interface language too.
    assert "const rowFont = document.documentElement.lang.startsWith('en') ? sans : serif;" in APP
    # The five-phase bars share their columns, so a long English name widens the label for every row.
    assert '.element-bar{display:grid;grid-column:1 / -1;grid-template-columns:subgrid;' in CSS


def test_dayun_axis_label_and_current_dot():
    assert "append(axis, 'small', 'dy-before-label', '起运前');" in APP
    assert '.dy-before small' not in CSS and '.dy-before-label{position:absolute;left:0;bottom:3px;' in CSS
    assert ".dy-decade.is-now::after{content:'';position:absolute;top:5px;right:5px;" in CSS
    assert '.dy-band-age::after' not in CSS


def test_officers_today_and_long_term_names():
    assert '.of-day.is-today .of-gz{margin-top:18px}' in CSS
    assert '.of-jie-name{display:block;overflow-wrap:anywhere}' in CSS


def test_install_commands_and_dialog_tables_stay_inside():
    assert '.pf-steps>li{min-width:0}' in CSS and '.pf-command code{flex:1 1 0;min-width:0;' in CSS
    assert ".pf-command code';" in APP
    # The cross-check dialog marks its scrolling tables; the scrollbar gutter takes the backdrop's tone.
    draw = APP[APP.index('async function openCrosscheck()'):]
    assert 'requestAnimationFrame(markScrollAreas);' in draw[:draw.index('if (crosscheckData) draw(')]
    assert 'html:has(dialog:modal){overflow:hidden;scrollbar-gutter:stable;background:color-mix(' in CSS


def test_every_tool_belongs_to_one_named_group():
    # The six groups are toggle buttons over one strip of tools; each tool names its group, and the groups come in the
    # order of their tools, so the arrow keys move through the strip group by group.
    groups = re.findall(r'<button type="button" class="tool-group" id="group-([a-z]+)" data-group="\1" aria-pressed="false" aria-controls="workspace-tabs">', HTML)
    assert groups == ['chat', 'chart', 'timing', 'relation', 'verify', 'report']
    tools = re.findall(r'<button class="tab" data-tab="[^"]+" data-group="([a-z]+)" role="tab" aria-selected="false" hidden>', HTML)
    assert len(tools) == HTML.count('data-tab=') == 29
    assert [g for i, g in enumerate(tools) if i == 0 or tools[i - 1] != g] == groups
    assert '<div class="tool-groups" id="tool-groups" role="group" aria-label="功能分组">' in HTML
    assert '<div class="tabbar" id="workspace-tabs" role="tablist">' in HTML


def test_header_search_box_and_footer_docs_link():
    assert '@media(max-width:1240px){.ui-lang>span{display:none}}' in CSS
    assert '@media(max-width:1080px){.brand small{display:none}}' in CSS
    assert '.ws-search{display:inline-flex;' in CSS
    # The header's API link is hidden on a phone, so the footer carries one there; the arrow is a drawn icon.
    assert ('<a class="footer-link footer-docs" href="/docs" target="_blank" rel="noopener"><span>API 文档</span>'
            '<svg class="icon" aria-hidden="true" focusable="false"><use href="#i-external"/></svg></a>') in HTML
    assert '@media(max-width:1000px){.header-right .docs-link{display:none}.footer-docs{display:inline-flex;align-items:center;gap:4px}}' in CSS


def test_taiji_emblem_is_drawn_and_centre_text_sits_on_plates():
    assert "'☯'" not in APP and '☯' not in HTML
    # The result area starts empty: the first tool opened at start-up draws it (no empty state flashes first).
    assert APP.count('taijiMark(') == 3 and HTML.count('<svg class="taiji"') == 0
    assert '<div id="result" role="tabpanel" tabindex="-1"></div>' in HTML
    assert '.board-center.see-through>:not(.center-symbol){padding:0 6px;border-radius:4px;background:var(--panel)}' in CSS


def test_small_labels_are_at_least_eleven_pixels():
    # Badges and notes that stand on their own (the year marks, this chart, duty star and door, the UTC start, the
    # lunar entry hint, parameter types, the jie note in the officers month) are 11px; the phone calendar keeps its own.
    for rule in ('.ay-facts small.ay-now{margin-left:6px;font-size:.6875rem;', 'small.yt-now{font-size:.6875rem;', '.bt-utc{font-size:.6875rem;',
                 '.bt-pillar small{font-size:.6875rem;', '.qh-tag{font-size:.6875rem;', '.qh-duty{font-size:.6875rem;', '.ic-tag{font-size:.6875rem;',
                 '.form-section>summary small{color:var(--muted);font-size:.6875rem;', '.ag-param small{font-size:.6875rem;',
                 '.of-jie{display:block;margin-top:2px;font-size:.6875rem;'):
        assert rule in CSS, rule
    assert 'html[lang=en] .qh-name,html[lang=en] .qh-bureau,html[lang=en] .qh-duty{white-space:normal;text-align:center;line-height:1.2}' in CSS
    assert 'html[lang=en] .ic-name{white-space:normal;' in CSS
    # On a 360px phone today's mark keeps inside its day.
    assert '.of-date{top:3px;left:4px;font-size:.625rem}.of-day.is-today .of-date{left:2px;padding:0 3px}' in CSS


def test_more_small_labels_and_narrow_cells():
    # The rest of the labels standing on their own are 11px too: the palette kind, the pillar search axis, the deep
    # review pillars and file hashes, the group pillars, the report step numbers, the API required mark and the
    # date scan notes; the dense timeline and date picker cells keep theirs.
    for rule in ('.palette-kind{flex:none;padding:1px 6px;border:1px solid var(--border);border-radius:999px;font-size:.6875rem;',
                 'width:18px;height:18px;border-radius:999px;background:var(--panel3);font-size:.6875rem;', '.ps-mark small{font-size:.6875rem;',
                 '.ps-now small{position:absolute;top:15px;left:50%;transform:translateX(-50%);font-size:.6875rem;',
                 '.ev-self{border-left:1px solid currentColor;padding-left:4px;margin-left:2px;font-size:.6875rem}', '.ev-pillar small{font-size:.6875rem;',
                 '.ev-hash{font-size:.6875rem;', '.group-pillar small{font-size:.6875rem;', '.api-req{display:inline-block;margin-left:6px;font-size:.6875rem;',
                 '.ds-reason{display:block;margin-top:3px;font-size:.6875rem;', '.ds-hours{display:flex;flex-direction:column;margin-top:3px;font-size:.6875rem;'):
        assert rule in CSS, rule
    assert 'html[lang="en"] .ds-reason{' not in CSS
    # A date scan day too narrow for its hour and bureau puts the bureau on the next line instead of over the next day.
    assert '.ds-hour-bureau{display:inline-block}' in CSS and '.ds-hour-bureau{white-space:nowrap}' not in CSS
    assert "const line = texts(append(hours, 'span'), h.local_time, ' '); append(line, 'span', 'ds-hour-bureau', chartLine(h));" in APP
    # Two group cards a row on a phone: pillar names in letters take two pillars a row, and no pillar overflows.
    assert '.group-pillars{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:4px}' in CSS
    assert '@container group-member (max-width:156px){html:not(:lang(zh),:lang(ja),:lang(ko)) .group-pillars{grid-template-columns:repeat(2,minmax(0,1fr))}}' in CSS


def test_palace_stars_and_rule_cards_keep_inside():
    # In letters a main star with its brightness and badge (Tian Tong High 权) outgrows a 106px palace with the side
    # panel back: the brightness and badges take the next line, the name kept whole; in Chinese and Japanese the star
    # stays on one line. A minor star moves to the next line whole, and one longer than the line wraps inside it.
    assert '.star-primary .star{white-space:nowrap}' in CSS
    assert 'html:not(:lang(zh),:lang(ja),:lang(ko)) .star-primary .star{white-space:normal}' in CSS
    assert 'html:not(:lang(zh),:lang(ja),:lang(ko)) :is(.star-primary,.star-secondary) .bright{display:inline-block;text-decoration:inherit;text-underline-offset:4px}' in CSS
    assert '.star-secondary .star{display:inline-block;white-space:normal}' in CSS
    # The rule comparison cards are at least 16em each and wrap, instead of an auto first column taking the length of
    # its English sentence and leaving the two field lists a few letters wide.
    assert '.rule-summary{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,16em),1fr));' in CSS
    assert 'minmax(150px,auto) minmax(0,1fr) minmax(0,1fr)' not in CSS
    # An English audit palace too narrow for a label beside its value puts the label above it.
    assert '.qr-board-result .qr-cell{display:flex;flex-direction:column;gap:6px;padding:8px 10px 10px;container:qr-cell / inline-size}' in CSS
    assert '@container qr-cell (max-width:190px){html[lang="en"] .qr-value{grid-template-columns:minmax(0,1fr);gap:0}}' in CSS
    # The browser smoke walks every page in English at 900 px for an element running out of its box.
    smoke = (ROOT / 'scripts/browser_smoke.py').read_text(encoding='utf-8')
    assert 'OVERFLOW = ' in smoke and 'assert overflow == {}, overflow' in smoke


def test_boundary_line_keeps_the_birth_label_inside_a_cut_window():
    # Cut at the supported years the window is no longer symmetric: the pin comes from the birth instant, stays on the
    # track, and the label slides to stay on the line, on a row of its own clear of the start and end times.
    js = workbench_js()
    assert "birthAt = d.birth_utc ? Date.parse(d.birth_utc) : t0 + span / 2" in js
    assert "pin.style.left = `clamp(6px, ${birthAtPct}%, calc(100% - 6px))`" in js
    assert "birthLabel.style.transform = `translateX(-${birthAtPct}%)`" in js
    assert "'bt-axis' + (clipped.length ? ' has-birth-row' : '')" in js
    assert '.bt-axis.has-birth-row .bt-axis-birth{top:1.5em}' in CSS


def test_long_typed_names_wrap_inside_their_cards():
    # A name typed as one long run wraps anywhere; in a table cell it stays whole and the table scrolls instead.
    assert '.user-text{overflow-wrap:anywhere}' in CSS
    assert ':is(td,th).user-text,:is(td,th) .user-text{overflow-wrap:break-word}' in CSS
    # Only the tags are pills: a name or a day count inside a tag is plain text, and a wrapped tag is a rounded box.
    assert '.meta-tags span{' not in CSS and '.meta-tags>span{font-size:.75rem;' in CSS and 'border-radius:15px}' in CSS
    # A saved profile's name and birth time wrap as a pair, so a medium name moves the time down instead of breaking.
    assert '.group-profile-text{flex:1 1 auto;min-width:0;display:flex;flex-wrap:wrap;align-items:baseline;gap:0 8px}' in CSS
    assert '.group-profile small{margin-left:auto;font-size:.6875rem;white-space:nowrap}' in CSS
    js = workbench_js()
    assert "const what = append(row, 'span', 'group-profile-text');" in js
    assert '  .dm-sens .dm-sens-name{white-space:normal}' in CSS


def test_contrast_theme_keeps_a_frame_on_every_button():
    # Gold-filled run buttons and buttons that fill a heading cell keep a frame once a contrast theme drops colour.
    assert '.consult-shortcuts>button.scan-run,.qr-run .scan-run,.layer-btn,.api-send{border:1px solid ButtonText}' in CSS
    assert '  .fh-pick,.yt-year,.tl-year,.ds-pick,.qr-extra-remove{border:1px solid ButtonText}' in CSS


def test_json_tree_rows_are_tall_enough_to_tap():
    assert '.jv-node>summary{padding-block:2.5px}' in CSS


def test_contrast_theme_keeps_drop_downs_and_data_marks():
    # Gradients go in a contrast theme: the browser's own drop-down comes back, bars and pins take system colours.
    assert '  select:not([multiple]):not([size]){appearance:auto}' in CSS
    assert '  .element-fill,.element-legend i,.dm-mark,.ps-mark::after{forced-color-adjust:none;background:CanvasText}' in CSS
    assert '  .today-term-fill,.bt-pin{forced-color-adjust:none;background:Highlight}' in CSS
    assert '  .dm-seg,.dm-swatch,.ag-dot,.group-dot:not(.dot-unknown){forced-color-adjust:none}' in CSS
    # Only the chosen candidate day takes the Highlight ring; every candidate has its own frame.
    assert '.ds-day.is-selected,.dy-decade.is-picked,' in CSS and '.ds-day.is-pick,.dy-decade' not in CSS
    assert '.qr-extra-remove{min-width:24px;min-height:24px;' in CSS
    smoke = (ROOT / 'scripts/browser_smoke.py').read_text(encoding='utf-8')
    assert 'found += page.evaluate(UNFRAMED) + page.evaluate(MARKS_LOST)' in smoke


def test_wider_text_spacing_cuts_nothing_off():
    # WCAG 1.4.12: with a reader's own line, letter and word spacing, labels wrap or their box grows instead.
    assert '.dy-axis{position:relative;display:grid;grid-template-rows:auto;min-height:120px;min-width:600px;padding:18px 0 24px}' in CSS
    assert '.dy-band{position:relative;grid-row:1;' in CSS and 'axis.style.gridTemplateColumns = ' in APP
    assert '.dy-band small{max-width:100%;' in CSS
    assert '.shensha-tag{max-width:100%;padding:0 6px;border:1px solid var(--border);border-radius:11px;' in CSS
    assert 'line-height:1.6;word-break:keep-all;overflow-wrap:normal;cursor:help}' in CSS
    assert '.luck-cell .luck-marks{margin-inline:-5px;max-width:calc(100% + 10px)}' in CSS
    assert '.luck-cell .luck-mark,.group-year-row .luck-mark{max-width:100%;white-space:normal}' in CSS
    assert '.group-member-head strong{min-width:0}' in CSS
    assert '.ag-method{min-width:0;' in CSS and '.ag-param code{min-width:0;font-size:.75rem;overflow-wrap:anywhere}' in CSS
    assert '.chat-panel .profile-actions button{width:auto;flex:0 1 auto;max-width:100%;' in CSS
    assert '.qr-value dd{display:flex;flex-wrap:wrap;gap:0 8px;margin:0;color:var(--text);overflow-wrap:anywhere}' in CSS
    assert 'width:max-content;margin:2px auto 0' not in CSS
    # A named day in the calendar or the date picker shows its whole name, however many lines it takes; only a tool's
    # long description folds, behind its own Show more.
    assert re.findall(r'-webkit-line-clamp:\d', CSS) == ['-webkit-line-clamp:3']
    smoke = (ROOT / 'scripts/browser_smoke.py').read_text(encoding='utf-8')
    assert 'spaced = page.add_style_tag(content=SPACING)' in smoke


def test_keyboard_focus_stays_visible():
    # A focused field has a solid ring (at least 3:1, and kept by a contrast theme, which drops shadows) and a soft halo.
    assert ('.input-panel input:not([type=checkbox]):focus-visible,.input-panel select:focus-visible{outline:2px solid var(--gold2);'
            'outline-offset:1px;box-shadow:0 0 0 4px var(--ring)}') in CSS
    # A field reached with Tab scrolls clear of the sticky run bar at the foot of the side panel.
    assert '.input-panel{scroll-padding-bottom:76px}' in CSS
    assert 'box-shadow:0 0 0 3px var(--ring)' not in CSS
    assert '.chat-composer:has(textarea:focus-visible){outline:2px solid var(--gold2);' in CSS
    # A chosen item with focus shows a double ring rather than hiding the focus ring behind its own.
    assert '.ic-hour.is-picked:focus-visible{outline:6px double var(--gold2);outline-offset:-3px}' in CSS
    assert '.palace-btn.selected:focus-visible,.ziwei-board .palace.fly-end:focus-visible{outline:6px double var(--gold2);outline-offset:-5px}' in CSS
    assert ',[aria-pressed="true"]):focus-visible{outline:6px double Highlight;outline-offset:-3px}' in CSS
    smoke = (ROOT / 'scripts/browser_smoke.py').read_text(encoding='utf-8')
    assert 'found += page.evaluate(UNFRAMED) + page.evaluate(MARKS_LOST) + page.evaluate(FOCUS_HIDDEN)' in smoke


def test_text_follows_the_browser_text_size():
    # Font sizes are in rem, so a reader who sets a larger text size in the browser gets larger text. Only the
    # labels drawn inside the fixed-size SVG charts and the logo glyph in its fixed square keep px.
    px = set(re.findall(r'([^{}]*)\{[^{}]*font(?:-size)?:[^;}]*\d+(?:\.\d+)?px', CSS))
    svg_labels = re.compile(r'\.(wx-char|wx-count|wx-group|edge-count|node-stem|node-name|brand-mark)\b')
    assert px and all(svg_labels.search(sel) for sel in px), sorted(sel for sel in px if not svg_labels.search(sel))[:5]
    assert 'font:.875rem/1.65 var(--sans)' in CSS
    # The conversion kept every size: at the default text size the smallest is still the 9 px of a phone calendar day.
    sizes = [round(float(v) * 16, 1) for v in re.findall(r'font-size:(\d*\.?\d+)rem', CSS)]
    assert len(sizes) > 600 and min(sizes) == 9 and sizes.count(11) > 100
    # Tables are measured again when the reader changes the text size with the page open, and the smoke test runs
    # every page at the browser's 'Very large' text size.
    assert "new ResizeObserver(remarkScrollAreas).observe(probe);" in APP and '.rem-probe{position:absolute;' in CSS and 'width:1rem;' in CSS
    smoke = (ROOT / 'scripts/browser_smoke.py').read_text(encoding='utf-8')
    assert "LARGER = 'html{font-size:150% !important}'" in smoke and "found += ['larger ' + f for f in" in smoke


def test_design_review_polish():
    # An empty status line takes no room under a run button; it stays in place as the live region.
    assert '.inline-msg:empty{min-height:0;margin:0}' in CSS
    # Before a run a quiet line says nothing is worked out yet; grey bars, which read as loading, come only with a request.
    assert '.xs-empty-idle{margin:' in CSS and '.xs-empty:not(.is-busy) .xs-ghost' not in CSS
    # The Zi Wei board's rows share one height; decade cards share one width.
    assert 'grid-template-rows:repeat(4,minmax(132px,1fr))' in CSS
    assert '.luck-decade{flex:1 0 5.75em;min-width:0;' in CSS
    # The board's centre text keeps a halo of the panel colour, so the lines behind it never cross the letters.
    assert '.board-center>:not(.center-symbol){text-shadow:' in CSS
    # A table taller than the screen keeps its header row in view on a desk, never on paper.
    assert re.search(r'@media screen and \(min-width:861px\)\{\s*\.table-wrap:has\(>\.data-table>thead\)\{max-height:', CSS)
    assert '.table-wrap>.data-table>thead th{position:sticky;top:0;' in CSS
    # The sidebar's top edge fades like its bottom edge, except in a contrast theme.
    assert '.input-panel:not(.collapsed)::before{content:\'\';position:sticky;top:-22px;' in CSS
    assert '@media (min-width:861px) and (forced-colors:active){.input-panel:not(.collapsed)::before{display:none}}' in CSS
    # One serif stack and one page gutter, each defined once.
    assert CSS.count("'Songti SC'") == 1 and CSS.count('--gutter:') == 2
    # Between a phone and a wide desk the compact hero keeps its one link and its fold button at the end of its line.
    assert '@media(min-width:861px) and (max-width:1100px){body.has-chart .hero{grid-template-columns:minmax(0,1fr) auto auto}}' in CSS
    # BaZi glyph tiles never grow wider than their pillar (larger text, narrow phone).
    assert 'width:1.55em;max-width:100%;' in CSS
    # Notes in a row share one rule down their side; the last keeps its room before what follows.
    assert '.disclaimer:has(+.disclaimer){margin-bottom:0}' in CSS and '.disclaimer+.disclaimer{margin-top:0;' in CSS
