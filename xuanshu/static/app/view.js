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
  document.querySelectorAll('select').forEach(steadySelect);
  // Only a change of width can change which selects are sized by their row; a phone's keyboard changes the height.
  let steadyWidth = innerWidth;
  window.addEventListener('resize', () => {
    if (innerWidth === steadyWidth) return;
    steadyWidth = innerWidth;
    document.querySelectorAll('select').forEach(steadySelect);
  });
}
let scrollAreaFrame = 0;
const remarkScrollAreas = () => {cancelAnimationFrame(scrollAreaFrame); scrollAreaFrame = requestAnimationFrame(() => {fitStacks(); markScrollAreas();});};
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
// overtaken by a newer request to the same tool: a redraw while an automatic run is on its way brings back an enabled
// button, and a run pressed then must not be overwritten when the older reply lands after it.
function renderView() {
  clear();
  if (active === 'chat') return renderChat();
  if (active === 'consult') return renderConsultation();
  if (active === 'qimen') return renderQimen();
  if (active === 'professional') return renderProfessionalZiwei();
  if (active === 'qimen-audit') return renderQimenAudit();
  if (active === 'dayun') return renderDayun();
  if (active === 'boundaries') return renderBirthBoundaries();
  if (active === 'calendar') return renderCalendar();
  if (active === 'officers') return renderDayOfficers();
  if (active === 'date-scan') return renderDateScan();
  if (active === 'timeline') return renderTimeline();
  if (active === 'decision') return renderDecision();
  if (active === 'pair') return renderPair();
  if (active === 'group') return renderGroup();
  if (active === 'integration') return renderIntegration();
  if (active === 'time') return renderTimeAudit();
  if (active === 'annual') return renderAnnual();
  if (active === 'quality') return renderQualityAudit();
  if (active === 'report') return renderReport();
  if (active === 'deep') return renderDeep();
  if (active === 'pillar-search') return renderPillarSearch();
  if (active === 'import-check') return renderImportCheck();
  if (active === 'today') return renderToday();
  if (!current) {
    const empty = append(result, 'div', 'empty-state');
    taijiMark(empty, 'empty-orbit');
    append(empty, 'h3', null, '历法可核验，规则可追溯');
    append(empty, 'p', null, '确认出生资料后生成命盘，八字、紫微和四化会一起算好。');
    const go = append(empty, 'button', 'tiny-button', '用当前出生资料生成命盘'); go.type = 'button'; go.id = 'empty-generate';
    go.addEventListener('click', () => form.requestSubmit());
    return;
  }
  if (active === 'rule-matrix') return renderRuleMatrix();
  if (currentHourUnknown && (active === 'bazi' || active === 'ziwei')) renderHourUnknown(result);
  if (active === 'bazi') renderBazi(current.bazi);
  else if (active === 'ziwei') renderZiwei(current.ziwei);
  else if (active === 'transform') renderTransform(current.ziwei);
  else if (active === 'reading') renderReading(current.reading);
  else renderJson();
}
// The URL identifies only the selected tool; it never stores a birth date.
function tabFromHash() {
  const match = /^#tool=([a-z-]+)$/.exec(location.hash);
  return match ? tabs.find(tab => tab.dataset.tab === match[1]) : null;
}
tabs.forEach(tab => {tab.id = 'tab-' + tab.dataset.tab; tab.setAttribute('aria-controls', 'result');});
// The open tab's pill slides over from the tab that was open before, so the eye follows the switch. The first
// activation on load has nothing to slide from.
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
  slideTabPill(previous, tab);
  if (updateUrl && /^https?:$/.test(location.protocol)) {
    history.replaceState(null, '', '#tool=' + active);
  }
  updateToolNavigation();
  // On a phone the tabs are one sideways strip: bring the opened one into view, as a #tool= link or an in-page
  // "open …" button may pick a tab far outside it. Only the strip scrolls, never the page.
  const strip = $('#workspace-tabs');
  if (strip.scrollWidth > strip.clientWidth) {
    const left = tab.getBoundingClientRect().left - strip.getBoundingClientRect().left + strip.scrollLeft, right = left + tab.offsetWidth;
    if (left < strip.scrollLeft + 16 || right > strip.scrollLeft + strip.clientWidth - 24)
      strip.scrollTo({left: Math.max(0, left - (strip.clientWidth - tab.offsetWidth) / 2), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'});
  }
  // Restart the fade-in for the newly opened tool (style.css: #result.is-entering).
  result.classList.remove('is-entering'); void result.offsetWidth; result.classList.add('is-entering');
  render();
  // The Qimen page opens on the chart of this moment, which its picker offers first; other moments wait for the button.
  if (active === 'qimen' && qimenMoment.mode === 'now' && !qimenResult) {
    const run = $('#qimen-run');
    if (run && !run.disabled) {run.click(); if (run.disabled) ghostWhileBusy(run, 'board');}
  }
}
tabs.forEach(tab => tab.addEventListener('click', () => activateTab(tab)));
// A screen past the tool tabs, a round button brings them back, and the opened tool's tab takes the focus.
const toTop = $('#to-top');
let toTopFrame = 0;
function placeToTop() {
  toTopFrame = 0;
  toTop.classList.toggle('is-shown', $('#workspace-tabs').getBoundingClientRect().bottom < -innerHeight);
}
['scroll', 'resize'].forEach(type => window.addEventListener(type, () => {toTopFrame ||= requestAnimationFrame(placeToTop);}, {passive: true}));
toTop.addEventListener('click', () => {
  $('#workspace').scrollIntoView({block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'});
  const tab = tabs.find(other => other.classList.contains('active'));
  if (tab) tab.focus({preventScroll: true});
});
$('#workspace-tabs').addEventListener('keydown', event => {
  if (!['ArrowRight','ArrowLeft','Home','End'].includes(event.key) || !event.target.classList.contains('tab')) return;
  event.preventDefault();
  const available = tabs.filter(tab => !tab.hidden);
  const index = available.indexOf(event.target);
  if (index < 0 || !available.length) return;
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? available.length-1
    : (index + (event.key === 'ArrowRight' ? 1 : -1) + available.length) % available.length;
  activateTab(available[next]);
  available[next].focus();
});
document.addEventListener('keydown', event => {
  if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'k' && event.target.tagName !== 'TEXTAREA') {
    event.preventDefault();
    $('#tool-search').focus();
    $('#tool-search').select();
    // Pressed again while the box has the focus, the list still opens.
    showPalette();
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
  ['功能查找', [[['Ctrl', 'K'], '框里不输入时列出本次打开过的功能'], [['↑', '↓'], '在匹配的功能和操作之间移动'], [['Enter'], '打开功能或执行操作'], [['Esc'], '清空查找']]],
  ['功能标签', [[['←', '→'], '上一个 / 下一个功能'], [['Home', 'End'], '第一个 / 最后一个功能']]],
  ['日期框和日历', [[['Alt', '↓'], '打开日历（也可以按 F4）'], [['←', '→', '↑', '↓'], '逐日、逐周移动'],
    [['Home', 'End'], '本周第一天 / 最后一天'], [['Page Up', 'Page Down'], '上个月 / 下个月，加 Shift 换年'], [['Enter'], '选定这一天']]],
  ['历法日历', [[['←', '→', '↑', '↓'], '逐日、逐周移动'], [['Home', 'End'], '本周第一天 / 最后一天'], [['Page Up', 'Page Down'], '上个月 / 下个月']]],
  ['命盘', [[['←', '→', '↑', '↓'], '在紫微宫位或五行之间移动'], [['Enter'], '选中当前宫位或五行']]],
  ['AI 对话', [[['Enter'], '发送'], [['Shift', 'Enter'], '换行'], [['Esc'], '停止生成']]],
];
function openShortcuts() {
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
