'use strict';
// Page rendering: render(), scroll areas, select sizing, renderView, tab switching, keyboard and shortcuts.
const PAGE_INDEX_MIN = 3;
function pageIndex() {
  const intro = result.querySelector(':scope > .result-intro');
  // A section's heading counts too, as one level down (a sub-part's heading inside a section does not).
  const heads = [...result.querySelectorAll(':scope > h4.subheading, :scope > section > h4.subheading')].filter(head => head.textContent.trim());
  if (!intro || heads.length < PAGE_INDEX_MIN || result.querySelector('.ag-nav, .ev-toc') || result.scrollHeight < innerHeight * 1.6) return;
  const nav = elt('nav', 'page-index'); nav.id = 'page-index'; nav.setAttribute('aria-label', '本页目录');
  heads.forEach((head, i) => {
    head.id ||= 'section-' + active + '-' + i;
    head.tabIndex = -1;
    // An id lets render() put the focus back on the button after a redraw.
    const jump = append(nav, 'button', 'page-index-link', head.textContent); jump.type = 'button'; jump.id = head.id + '-jump'; jump.setAttribute('aria-controls', head.id);
    jump.addEventListener('click', () => {
      head.scrollIntoView({block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'});
      head.focus({preventScroll: true});
    });
  });
  intro.after(nav);
}
// Rebuilding the result area must not lose the user's place: keyboard focus,
// caret position and which collapsible sections were open survive a re-render.
function render() {
  const focused = result.contains(document.activeElement) ? document.activeElement : null;
  const focusId = focused && focused.id;
  const caret = focusId && typeof focused.selectionStart === 'number' ? [focused.selectionStart, focused.selectionEnd] : null;
  const detailKey = d => d.id || (d.querySelector('summary') || {}).textContent || '';
  const openState = new Map([...result.querySelectorAll('details')].map(d => [detailKey(d), d.open]));
  renderView();
  fitStacks();
  pageIndex();
  // A page drawn without a contents bar leaves nothing of the last one's height in the scroll padding (core/dom.js).
  if (!document.getElementById('page-index')) setPageIndexHeight(0);
  result.querySelectorAll('details').forEach(d => {const key = detailKey(d); if (openState.has(key)) d.open = openState.get(key);});
  if (focusId && !result.contains(document.activeElement)) {
    let again = document.getElementById(focusId);
    if (again && again.disabled && again.dataset.focusFallback) again = document.getElementById(again.dataset.focusFallback);
    if (again && !again.disabled) {
      again.focus({preventScroll: true});
      if (caret && again.setSelectionRange) try {again.setSelectionRange(caret[0], caret[1]);} catch (_) { /* not a text field */ }
    }
  }
  autoOpen();
  // Again once the translator has put the interface language in: translated text can change what fits.
  requestAnimationFrame(() => {fitStacks(); markScrollAreas();});
}
// Boxes that scroll inside the page (a luck strip, the palace board on a phone, a wide table, a code block) take the
// keyboard focus while they overflow, so arrow keys scroll them without a mouse; a sideways one fades at the edge
// that has more to show. Nothing changes for a box that fits.
const SCROLL_AREAS = '.luck-strip,.ziwei-wrap,.fh-wrap,.yt-wrap,.dy-axis-wrap,.dm-wrap,.table-wrap,.json-code,.luck-timeline-wrap,.pf-board-wrap,.share-text,.pf-command code';
function scrollEdges(el) {
  el.classList.toggle('at-start', el.scrollLeft <= 1);
  el.classList.toggle('at-end', el.scrollLeft + el.clientWidth >= el.scrollWidth - 1);
}
function markScrollAreas() {
  document.querySelectorAll(SCROLL_AREAS).forEach(el => {
    // A text box scrolls by itself and keeps its own role and name.
    if (el.matches('textarea,input,select')) return;
    const sideways = el.scrollWidth > el.clientWidth + 1, scrolls = sideways || el.scrollHeight > el.clientHeight + 1;
    // A strip of buttons scrolls as the focus moves along it, so it needs no tab stop of its own.
    const wanted = scrolls && !el.querySelector('a[href],button,input,select,textarea,summary,[tabindex]:not([tabindex="-1"])');
    if (wanted && !('xsScroll' in el.dataset) && !el.hasAttribute('tabindex')) {
      el.tabIndex = 0; el.dataset.xsScroll = '';
      if (!el.hasAttribute('role')) {el.setAttribute('role', 'region'); el.dataset.xsRole = '';}
      if (!el.hasAttribute('aria-label') && !el.hasAttribute('aria-labelledby')) el.dataset.xsLabel = '';
    } else if (!wanted && 'xsScroll' in el.dataset) {
      ['tabindex', 'data-xs-scroll'].forEach(a => el.removeAttribute(a));
      if ('xsRole' in el.dataset) ['role', 'data-xs-role'].forEach(a => el.removeAttribute(a));
      if ('xsLabel' in el.dataset) ['aria-label', 'data-xs-label', 'data-i18n-aria-label'].forEach(a => el.removeAttribute(a));
    }
    if ('xsLabel' in el.dataset) {
      // The translator leaves <pre> and code alone, so their name is translated here, and again after a language switch.
      const source = sideways ? '可左右滚动的内容' : '可滚动的内容';
      const name = el.closest('pre,code,[data-no-i18n]') ? calT(source) : source;
      if (el.getAttribute('aria-label') !== name && el.getAttribute('data-i18n-aria-label') !== name) el.setAttribute('aria-label', name);
    }
    el.classList.toggle('xs-hscroll', sideways);
    if (sideways) {
      if (!el.xsEdges) {el.xsEdges = true; el.addEventListener('scroll', () => scrollEdges(el), {passive: true});}
      scrollEdges(el);
    }
  });
}
// Where the browser draws a select in the page's own style (appearance: base-select, Chromium 135+), the select is
// as wide as the option chosen, so picking a longer one pushes the controls beside it along. A select sized by its
// text keeps the width of its widest option instead, as the classic select does; one sized by its row (a full-width
// form field) is left alone, and none grows wider than the row it sits in.
const BASE_SELECT = typeof CSS !== 'undefined' && CSS.supports('appearance', 'base-select');
// Measured only while it is drawn: a folded section's content keeps a box but is not laid out.
const drawn = el => el.isConnected && (el.checkVisibility ? el.checkVisibility() : el.offsetParent !== null);
const steadyQueue = new Set();
const steadyKnown = new Map();
let steadyFrame = 0, steadyRuler = null;
// Selects are measured together just before the next paint, once translation has replaced their text.
function steadySelect(sel) {
  if (!BASE_SELECT) return;
  steadyQueue.add(sel);
  if (!steadyFrame) steadyFrame = requestAnimationFrame(measureSelects);
}
function measureSelects() {
  steadyFrame = 0;
  const ruler = (steadyRuler ||= document.createElement('canvas').getContext('2d'));
  const jobs = [], known = [];
  // Reads first: the text of every option is measured in the select's font, without laying the page out.
  steadyQueue.forEach(sel => {
    if (sel.multiple || sel.size > 1 || sel.options.length < 2 || !drawn(sel)) return;
    const style = getComputedStyle(sel);
    const labels = [...sel.options].map(option => option.label);
    // The appearance is part of the key: a contrast theme brings back the browser's own drop-down, sized its own way.
    const key = [sel.id, sel.className, style.font, style.appearance, innerWidth, ...labels].join('\n');
    if (sel.xsSteadyKey === key) return;
    if (steadyKnown.has(key)) {known.push([sel, key]); return;}
    ruler.font = style.font || `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    let wide = 0, narrow = 0, most = -1, least = Infinity;
    labels.forEach((label, i) => {
      const width = ruler.measureText(label).width;
      if (width > most) {most = width; wide = i;}
      if (width < least) {least = width; narrow = i;}
    });
    jobs.push({sel, key, wide, narrow, chosen: sel.selectedIndex, same: most - least < 1});
  });
  steadyQueue.clear();
  const settle = (sel, key, minWidth) => {
    sel.style.minWidth = minWidth;
    if (minWidth) sel.dataset.xsSteady = '1'; else delete sel.dataset.xsSteady;
    sel.xsSteadyKey = key;
    if (steadyKnown.size > 300) steadyKnown.clear();
    steadyKnown.set(key, minWidth);
  };
  known.forEach(([sel, key]) => settle(sel, key, steadyKnown.get(key)));
  jobs.filter(job => job.same).forEach(job => settle(job.sel, job.key, ''));
  const measured = jobs.filter(job => !job.same);
  if (!measured.length) return;
  // Then the browser's own box for the shortest and the longest option, two layouts for all of them together. A select
  // whose box does not change between the two is sized by its row, or by a minimum width that fits every option.
  measured.forEach(job => {job.sel.style.minWidth = ''; job.sel.selectedIndex = job.narrow;});
  measured.forEach(job => {job.short = job.sel.getBoundingClientRect().width;});
  measured.forEach(job => {job.sel.selectedIndex = job.wide;});
  measured.forEach(job => {
    job.long = job.sel.getBoundingClientRect().width;
    // A percentage cannot cap it, since the label around a select is as wide as the select: the row's width does.
    const row = job.sel.parentElement && job.sel.parentElement.closest('div,form,fieldset,details,section,li,td');
    job.room = row ? row.clientWidth : Infinity;
  });
  measured.forEach(job => {
    job.sel.selectedIndex = job.chosen;
    settle(job.sel, job.key, job.long - job.short < 1 ? '' : Math.ceil(Math.min(job.long, job.room)) + 'px');
  });
}
if (BASE_SELECT) {
  // New selects, new options and translated option text are measured before the next paint.
  new MutationObserver(records => {
    records.forEach(record => {
      // A section opening: its selects are measured before the paint that shows them, not after its toggle event.
      if (record.type === 'attributes') {if (record.target.open) record.target.querySelectorAll('select').forEach(steadySelect); return;}
      const node = record.target.nodeType === 1 ? record.target : record.target.parentElement;
      const sel = node && node.closest('select');
      if (sel) steadySelect(sel);
      record.addedNodes.forEach(added => {
        if (added.nodeType !== 1) return;
        if (added.matches('select')) steadySelect(added);
        added.querySelectorAll('select').forEach(steadySelect);
      });
    });
  }).observe(document.body, {childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['open']});
  // A contrast theme switched on or off changes how a select is drawn, so every select is measured again.
  if (window.matchMedia) matchMedia('(forced-colors: active)').addEventListener('change', () => document.querySelectorAll('select').forEach(steadySelect));
  // A select that was hidden (a folded section, another tab) is measured when it is shown or first used.
  document.addEventListener('toggle', e => {if (e.target instanceof Element) e.target.querySelectorAll('select').forEach(steadySelect);}, true);
  // Measured at once on first use, before its list opens, so the list never sees the option change under it.
  ['pointerdown', 'focusin'].forEach(type => document.addEventListener(type, e => {
    if (!(e.target instanceof HTMLSelectElement)) return;
    steadySelect(e.target);
    cancelAnimationFrame(steadyFrame);
    measureSelects();
  }, true));
  // The selects already on the page are measured once start-up has finished; one used before then is measured on use.
  whenIdle(() => document.querySelectorAll('select').forEach(steadySelect));
  // Only a change of width can change which selects are sized by their row; a phone's keyboard changes the height.
  let steadyWidth = innerWidth;
  window.addEventListener('resize', () => {
    if (innerWidth === steadyWidth) return;
    steadyWidth = innerWidth;
    document.querySelectorAll('select').forEach(steadySelect);
  });
}
let scrollAreaFrame = 0;
const remarkScrollAreas = () => {cancelAnimationFrame(scrollAreaFrame); scrollAreaFrame = requestAnimationFrame(() => {fitStacks(); markScrollAreas(); markStripOverflow();});};
window.addEventListener('resize', remarkScrollAreas);
// Translated text is longer or shorter, so what overflows changes with the language even without a redraw.
document.addEventListener('xuanshu-language', remarkScrollAreas);
// So does the browser's text size, which a reader can change while the page is open: a hidden 1rem-wide probe
// resizes with it.
if (typeof ResizeObserver === 'function') {
  const probe = append(document.body, 'span', 'rem-probe');
  probe.setAttribute('aria-hidden', 'true');
  new ResizeObserver(remarkScrollAreas).observe(probe);
}
// A reply that comes back after another chart was cast belongs to the old chart, so it is dropped (STALE). So is one
// overtaken by a newer request to the same tool (another year stepped to while the last one loads). A page drawn again
// while its request is out keeps its button disabled until the reply lands (chartSlotStatus in core/fetch.js).
// The conversation is drawn by chat.js, which loads before the registry.
registerFeature('chat', {pages: {chat: () => renderChat()}});
// The open tab as the tool that registered it draws it (core/features.js); a tab that needs a chart waits for one.
function renderView() {
  clear();
  const draw = featurePart('pages', active);
  if (draw) return draw();
  if (!current) {
    const empty = append(result, 'div', 'empty-state');
    taijiMark(empty, 'empty-orbit');
    append(empty, 'h3', null, '历法可核验，规则可追溯');
    append(empty, 'p', null, '确认出生资料后生成命盘，八字、紫微和四化会一起算好。');
    const go = append(empty, 'button', 'tiny-button', '用当前出生资料生成命盘'); go.type = 'button'; go.id = 'empty-generate';
    go.addEventListener('click', () => form.requestSubmit());
    return;
  }
  (featurePart('chartPages', active) || featurePart('chartPages', 'json'))();
}
// The URL identifies only the selected tool; it never stores a birth date.
function tabFromHash() {
  const match = /^#tool=([a-z-]+)$/.exec(location.hash);
  return match ? tabs.find(tab => tab.dataset.tab === match[1]) : null;
}
tabs.forEach(tab => {tab.id = 'tab-' + tab.dataset.tab; tab.setAttribute('aria-controls', 'result');});
// The open tab's pill slides over from the tab that was open before, so the eye follows the switch. The first
// activation on load has nothing to slide from, nor has a switch from another group (its tab is no longer shown).
let tabsShown = false;
function slideTabPill(from, to) {
  const strip = $('#workspace-tabs');
  strip.querySelectorAll('.tab-pill').forEach(old => old.remove());
  tabs.forEach(other => other.classList.remove('pill-arriving'));
  if (!from || from === to || matchMedia('(prefers-reduced-motion: reduce)').matches || typeof to.animate !== 'function') return;
  const a = from.getBoundingClientRect(), b = to.getBoundingClientRect(), s = strip.getBoundingClientRect();
  if (!a.width || !b.width) return;
  const pill = append(strip, 'span', 'tab-pill'); pill.setAttribute('aria-hidden', 'true');
  pill.style.left = b.left - s.left - strip.clientLeft + strip.scrollLeft + 'px';
  pill.style.top = b.top - s.top - strip.clientTop + strip.scrollTop + 'px';
  pill.style.width = b.width + 'px'; pill.style.height = b.height + 'px';
  to.classList.add('pill-arriving');
  const slide = pill.animate([
    {transform: `translate(${a.left - b.left}px, ${a.top - b.top}px)`, width: a.width + 'px', height: a.height + 'px'},
    {transform: 'none', width: b.width + 'px', height: b.height + 'px'},
  ], {duration: 280, easing: 'cubic-bezier(.2, .7, .2, 1)'});
  const land = () => {pill.remove(); to.classList.remove('pill-arriving');};
  slide.onfinish = land; slide.oncancel = land;
}
function activateTab(tab, updateUrl = true) {
  if (!tab) return;
  const previous = tabsShown ? tabs.find(other => other.classList.contains('active')) : null;
  tabsShown = true;
  active = tab.dataset.tab;
  recentTools = [tab, ...recentTools.filter(other => other !== tab)].slice(0, RECENT_LIMIT + 1);
  result.setAttribute('aria-labelledby', tab.id);
  tabs.forEach(other => {
    const selected = other === tab;
    other.classList.toggle('active', selected);
    other.setAttribute('aria-selected', String(selected));
    other.tabIndex = selected ? 0 : -1;
  });
  // The strip shows the opened tool's group (feature/navigation.js), then the pill slides within it.
  updateToolNavigation();
  slideTabPill(previous, tab);
  if (updateUrl && /^https?:$/.test(location.protocol)) {
    history.replaceState(null, '', '#tool=' + active);
  }
  // Where the strip is one sideways row (a phone, a long group): bring the opened tab into view, as a #tool= link or
  // an in-page "open …" button may pick a tab far outside it. Only the strip scrolls, never the page.
  const strip = $('#workspace-tabs');
  if (strip.scrollWidth > strip.clientWidth) {
    const left = tab.getBoundingClientRect().left - strip.getBoundingClientRect().left + strip.scrollLeft, right = left + tab.offsetWidth;
    if (left < strip.scrollLeft + 16 || right > strip.scrollLeft + strip.clientWidth - 24)
      strip.scrollTo({left: Math.max(0, left - (strip.clientWidth - tab.offsetWidth) / 2), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'});
  }
  // Restart the fade-in for the newly opened tool (style.css: #result.is-entering). Between the two, without the
  // fade's offset, the result area is measured: switched deep in a long page, where the strip has stuck under the
  // header, the new tool starts from its own top, right under the strip, not somewhere down its page.
  result.classList.remove('is-entering');
  const under = result.getBoundingClientRect().top - toolStrip.getBoundingClientRect().bottom, top = scrollY + under;
  result.classList.add('is-entering');
  render();
  if (previous && under < 0) scrollTo(scrollX, top);
  // The Qimen page opens on the chart of this moment, which its picker offers first, cast again if the hour has moved
  // on since; other moments wait for the button.
  refreshQimenNow();
}
tabs.forEach(tab => tab.addEventListener('click', () => activateTab(tab)));
// A tool's run button (its id ends in -run) whose result lands below the fold: once the run is over (the button is
// enabled again and no placeholder is left), what follows the button's block is scrolled up to just under the tool
// strip (html's scroll-padding-top) and its heading marked for a moment (style.css .xs-landed). Nothing moves if the
// result already starts in view, the user scrolled meanwhile, another tool was opened or the run took longer than
// RUN_REVEAL_WAIT.
const RUN_REVEAL_WAIT = 20000;
let runReveal = null;
function revealRun() {
  const watch = runReveal;
  if (!watch) return;
  const button = document.getElementById(watch.id);
  if (!button || button.disabled || result.querySelector('.xs-ghosts, .xs-empty.is-busy, [aria-busy="true"]')) return;
  runReveal = null; watch.observer.disconnect(); clearTimeout(watch.timer);
  if (active !== watch.tool || Math.abs(scrollY - watch.y) > 40) return;
  let block = button;
  while (block.parentElement && block.parentElement !== result) block = block.parentElement;
  let start = block.nextElementSibling;
  while (start && !start.offsetHeight) start = start.nextElementSibling;
  if (!start || start.getBoundingClientRect().top < innerHeight - 96) return;
  start.scrollIntoView({block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'});
  // The mark goes on the result's own heading when it opens with one, else on the block.
  const lead = start.querySelector('h3, h4');
  const head = start.matches('h3, h4, .result-intro') ? start
    : lead && lead.getBoundingClientRect().top - start.getBoundingClientRect().top < 120 ? lead : start;
  head.classList.remove('xs-landed'); void head.offsetWidth; head.classList.add('xs-landed');
  setTimeout(() => head.classList.remove('xs-landed'), 1700);
}
result.addEventListener('click', event => {
  const button = event.isTrusted && event.target instanceof Element && event.target.closest('button[id$="-run"]');
  if (!button || !button.id) return;
  if (runReveal) {runReveal.observer.disconnect(); clearTimeout(runReveal.timer);}
  // The page's own handler has already run: the button is disabled while its request is out, or the page redrawn.
  let settle = 0;
  const observer = new MutationObserver(() => {clearTimeout(settle); settle = setTimeout(revealRun, 80);});
  runReveal = {id: button.id, tool: active, y: scrollY, observer,
    timer: setTimeout(() => {if (runReveal && runReveal.observer === observer) {observer.disconnect(); runReveal = null;}}, RUN_REVEAL_WAIT)};
  observer.observe(result, {childList: true, subtree: true, attributes: true, attributeFilter: ['disabled', 'aria-busy', 'class']});
  // A result drawn at once, during the click, brings no later change to wait for.
  settle = setTimeout(revealRun, 80);
});
// The tool strip stays under the header, so tools switch anywhere; a screen past the top of the workspace a round
// button brings the page back up to it, and the opened tool's tab takes the focus.
const toTop = $('#to-top');
let toTopFrame = 0;
function placeToTop() {
  toTopFrame = 0;
  toTop.classList.toggle('is-shown', $('#workspace').getBoundingClientRect().top < -innerHeight);
}
['scroll', 'resize'].forEach(type => window.addEventListener(type, () => {toTopFrame ||= requestAnimationFrame(placeToTop);}, {passive: true}));
toTop.addEventListener('click', () => {
  $('#workspace').scrollIntoView({block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'});
  const tab = tabs.find(other => other.classList.contains('active'));
  if (tab) tab.focus({preventScroll: true});
});
// ← / → open the previous or next tool; past either end of a group they go on into the neighbouring group, so the
// arrows still reach every tool. Home and End open the first and last tool of the group shown.
$('#workspace-tabs').addEventListener('keydown', event => {
  if (!['ArrowRight','ArrowLeft','Home','End'].includes(event.key) || !event.target.classList.contains('tab')) return;
  event.preventDefault();
  const shown = tabs.filter(tab => !tab.hidden), at = tabs.indexOf(event.target);
  if (at < 0 || !shown.length) return;
  const next = event.key === 'Home' ? shown[0] : event.key === 'End' ? shown[shown.length - 1]
    : tabs[(at + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length];
  activateTab(next);
  next.focus();
});
document.addEventListener('keydown', event => {
  if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'k' && event.target.tagName !== 'TEXTAREA') {
    event.preventDefault();
    // Pressed again while the palette is open, its text is selected for typing over.
    openPalette();
  }
  // ? lists every shortcut, except where it is typed (a text field) or another dialog is open.
  const typing = event.target instanceof Element && event.target.closest('input,textarea,select,[contenteditable]:not([contenteditable=false])');
  if (event.key === '?' && !event.ctrlKey && !event.metaKey && !event.altKey && !typing && !document.querySelector('dialog[open]')) {
    event.preventDefault();
    openShortcuts();
  }
});
// Every keyboard shortcut in one place, grouped by where it works. Keys are drawn as keycaps; on a Mac Ctrl is ⌘.
const ON_MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || '');
const SHORTCUTS = [
  ['任何地方', [[['Ctrl', 'K'], '查找功能或操作'], [['?'], '打开这份快捷键说明'], [['Esc'], '关闭对话框、日历或提示']]],
  ['功能查找', [[['Ctrl', 'K'], '框里不输入时列出本次打开过的功能'], [['↑', '↓'], '在匹配的功能和操作之间移动'], [['Enter'], '打开功能或执行操作'], [['Esc'], '关闭查找']]],
  ['功能标签', [[['←', '→'], '上一个 / 下一个功能（到一组的两端时进入相邻分组）'], [['Home', 'End'], '本组第一个 / 最后一个功能']]],
  ['日期框和日历', [[['Alt', '↓'], '打开日历（也可以按 F4）'], [['←', '→', '↑', '↓'], '逐日、逐周移动'],
    [['Home', 'End'], '本周第一天 / 最后一天'], [['Page Up', 'Page Down'], '上个月 / 下个月，加 Shift 换年'], [['Enter'], '选定这一天']]],
  ['历法日历', [[['←', '→', '↑', '↓'], '逐日、逐周移动'], [['Home', 'End'], '本周第一天 / 最后一天'], [['Page Up', 'Page Down'], '上个月 / 下个月']]],
  ['命盘', [[['←', '→', '↑', '↓'], '在紫微宫位或五行之间移动'], [['Enter'], '选中当前宫位或五行']]],
  ['AI 对话', [[['Enter'], '发送'], [['Shift', 'Enter'], '换行'], [['Esc'], '停止生成']]],
];
function openShortcuts() {
  // From the palette's own button: the palette steps aside first.
  if (paletteDialog.open) paletteDialog.close();
  let dialog = $('#shortcuts-dialog');
  if (!dialog) {
    dialog = elt('dialog', 'share-dialog shortcuts-dialog'); dialog.id = 'shortcuts-dialog';
    dialog.setAttribute('aria-labelledby', 'shortcuts-title');
    document.body.append(dialog);
  }
  dialog.replaceChildren();
  const head = append(dialog, 'div', 'share-head');
  append(head, 'h3', null, '键盘快捷键').id = 'shortcuts-title';
  const close = append(head, 'button', 'tiny-button', '关闭'); close.type = 'button'; close.id = 'shortcuts-close';
  close.addEventListener('click', () => dialog.close());
  const groups = append(dialog, 'div', 'sc-groups');
  SHORTCUTS.forEach(([name, rows]) => {
    const group = append(groups, 'section', 'sc-group');
    const title = append(group, 'h4', null, name);
    title.id = 'sc-' + SHORTCUTS.findIndex(g => g[0] === name);
    const list = append(group, 'dl', 'sc-list'); list.setAttribute('aria-labelledby', title.id);
    rows.forEach(([keys, what]) => {
      const row = append(list, 'div', 'sc-row');
      const combo = append(row, 'dt', 'sc-keys'); combo.dataset.noI18n = '';
      // Keys pressed together are joined by +; a set of arrows is one choice among them.
      const together = keys.length === 2 && ['Ctrl', 'Alt', 'Shift'].includes(keys[0]);
      keys.forEach((key, i) => {
        if (i) append(combo, 'span', 'sc-join', together ? '+' : ' ');
        append(combo, 'kbd', null, key === 'Ctrl' && ON_MAC ? '⌘' : key);
      });
      append(row, 'dd', null, what);
    });
  });
  append(dialog, 'p', 'field-help', '在文本框里输入时，这些按键照常输入文字；? 只在焦点不在输入框时打开本说明。');
  if (!dialog.open) dialog.showModal();
  close.focus();
}
$('#shortcuts-open').addEventListener('click', openShortcuts);
window.addEventListener('hashchange', () => {
  const tab = tabFromHash();
  if (tab && tab.dataset.tab !== active) activateTab(tab, false);
});
// Keep old results visible for reference, but mark them as stale and
// disable export when the user edits any birth parameter.
