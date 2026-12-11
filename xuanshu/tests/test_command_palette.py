"""The tool finder as a command palette: typed words list matching tools and page actions, chosen by keyboard."""
from pathlib import Path

from frontend_source import workbench_js

ROOT = Path(__file__).resolve().parents[1]
CSS = (ROOT / 'static/style.css').read_text(encoding='utf-8')
APP = workbench_js()
HTML = (ROOT / 'static/index.html').read_text(encoding='utf-8')


def test_finder_is_an_aria_combobox_with_a_listbox_in_a_dialog():
    # Ctrl+K or the workspace bar's search button opens the palette as a modal dialog (the browser keeps the focus in
    # it and gives it back on close); the box inside is the combobox.
    assert ('<button type="button" class="ws-search" id="tool-search-open" aria-haspopup="dialog" aria-keyshortcuts="Control+K" data-tip="查找功能">') in HTML
    assert '<dialog class="palette-dialog" id="palette-dialog" aria-label="查找功能或操作">' in HTML
    assert ('<input id="tool-search" type="search" placeholder="搜索八字、择时、报告等 29 项能力" autocomplete="off" role="combobox" '
            'aria-autocomplete="list" aria-expanded="false" aria-controls="tool-palette" aria-label="查找功能或操作" />') in HTML
    assert '<ul id="tool-palette" class="tool-palette" role="listbox" aria-label="匹配的功能与操作" hidden></ul>' in HTML
    assert "if (!paletteDialog.open) {input.value = ''; paletteDialog.showModal();}" in APP
    assert "$('#tool-search-open').addEventListener('click', openPalette);" in APP
    # The chosen option is announced through aria-activedescendant while the focus stays in the box.
    assert "input.setAttribute('aria-activedescendant', option.id)" in APP and "option.setAttribute('role', 'option')" in APP
    assert "$('#tool-palette').addEventListener('pointerdown', event => event.preventDefault());" in APP
    # A press on the backdrop or the close button closes it; closing clears the search.
    assert "paletteDialog.addEventListener('click', event => {if (event.target === paletteDialog) paletteDialog.close();});" in APP
    assert "paletteDialog.addEventListener('close', () => {if (!paletteDialog.open) {$('#tool-search').value = ''; hidePalette();}});" in APP


def test_keys_choose_and_run_and_typing_methods_are_respected():
    assert "if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {" in APP
    assert "} else if (event.key === 'Enter' && paletteItems.length) {" in APP
    # An IME composition's Enter confirms the characters, not a palette choice.
    assert 'if (event.isComposing) return;' in APP
    # Escape closes the palette at once, also with text in the box.
    assert "if (event.key === 'Escape') {event.preventDefault(); event.currentTarget.value = ''; hidePalette(); paletteDialog.close(); return;}" in APP
    # Running a choice clears the search and closes the dialog first, so the focus is back before the choice moves it.
    assert "$('#tool-search').value = ''; hidePalette(); paletteDialog.close();\n  item.run();" in APP
    # Ctrl+K opens the palette from anywhere but a text area; pressed again it selects the typed text.
    assert "    openPalette();\n" in APP and "input.focus(); input.select();" in APP


def test_actions_press_existing_buttons_and_hide_when_unavailable():
    body = APP[APP.index('const PALETTE_ACTIONS = ['):APP.index('const PALETTE_LIMIT')]
    for target in ("$('#run-btn').click()", "$('#download-json').click()", "$('#share-card').click()", "$('#print-view').click()",
                   "$('#theme-toggle').click()", "$('#shortcuts-open').click()", "$('#crosscheck-open').click()",
                   "$('#tool-all').click()", "$(introShown() ? '#intro-hide' : '#intro-show').click()", "focusBirthField('birth_datetime')"):
        assert target in body, target
    assert "ok: () => !$('#download-json').disabled" in body and "ok: () => $('#ui-language').value !== lang" in body
    # The words an action answers to are input vocabulary, kept out of the translation table.
    keys = APP.index('// # i18n: input vocabulary, not interface text\nconst PALETTE_KEYS = {')
    assert keys < APP.index('// # i18n: end of input vocabulary') < APP.index('const PALETTE_ACTIONS = [')


def test_palette_styles_and_shortcut_list():
    assert '.palette-dialog{width:min(640px,calc(100vw - 24px));' in CSS and '.tool-palette{flex:1 1 auto;min-height:0;' in CSS
    assert '.palette-opt.is-active{background:var(--accent-soft);color:var(--text)}' in CSS
    assert '  .palette-opt.is-active{outline:2px solid Highlight;outline-offset:-2px}' in CSS
    assert ("['功能查找', [[['Ctrl', 'K'], '框里不输入时列出本次打开过的功能'], [['↑', '↓'], '在匹配的功能和操作之间移动'], "
            "[['Enter'], '打开功能或执行操作'], [['Esc'], '关闭查找']]]") in APP
    # The palette's foot names its keys and opens the full list, which first closes the palette.
    assert '<button id="shortcuts-open" type="button" class="tool-keyboard-hint" aria-haspopup="dialog" aria-keyshortcuts="Shift+Slash">' in HTML
    assert 'if (paletteDialog.open) paletteDialog.close();' in APP


def test_an_empty_box_lists_the_tools_opened_this_visit():
    # Each opened tool goes to the front of an in-memory list; nothing is written to storage.
    assert 'let recentTools = [];' in APP and 'const RECENT_LIMIT = 6;' in APP
    assert 'recentTools = [tab, ...recentTools.filter(other => other !== tab)].slice(0, RECENT_LIMIT + 1);' in APP
    assert not any(word in APP[APP.index('let recentTools'):APP.index('function paletteLabel')] for word in ('localStorage', 'sessionStorage'))
    # The current tool is left out; with nothing else opened yet, the list says what to type.
    assert "paletteItems = recentTools.filter(tab => tab.dataset.tab !== active).slice(0, RECENT_LIMIT).map(tab => toolItem(tab, '最近打开'));" in APP
    assert "'输入功能名称或关键词，例如八字、择时、MCP'" in APP
    # Typing lists matches at once.
    assert "$('#tool-search').addEventListener('input', showPalette);" in APP
