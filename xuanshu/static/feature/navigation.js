'use strict';
// Tool navigation: the tool groups and their tools, the strip that stays under the header, the list of every tool,
// the command palette with its search keywords and recent tools, the workspace header and the introduction.
// Search alternative terminology without transmitting the user's query.
const toolKeywords = {
  chat:'对话 聊天 ai chat 问答 记忆 人生事件 life path 回溯 多语言 english',
  consult:'咨询 agent 事业 工作 感情 婚姻 关系 问答 career advice',
  bazi:'八字 四柱 生辰 干支 命盘',
  qimen:'奇门 遁甲 九宫 择时 事件',
  ziwei:'紫微 星曜 宫位 命盘',
  professional:'紫微 专业 iztro 大限 流年 流月 流日 流时',
  'qimen-audit':'奇门 核验 参考盘',
  transform:'四化 飞化 年干',
  annual:'流年 年运 年度',
  time:'太阳时 经度 时差',
  dayun:'八字 大运 起运',
  boundaries:'出生时间 时辰 边界',
  officers:'择日 建除 十二值日',
  'date-scan':'择日 择时 吉日 候选 搬家 开业 奇门 建除',
  timeline:'年份 运势 轨迹',
  decision:'方案 对比 权重 决策',
  calendar:'农历 日历 节气 日期',
  pair:'合盘 双人 伴侣 关系',
  group:'多人 家人 家庭 团队 朋友 关系 三合 生肖 family team group',
  quality:'质量 核查 误差',
  'rule-matrix':'规则 流派 差异 换日 子时 闰月 太阳时 夏令时 对照 敏感 rules school',
  reading:'传统 符号 分析',
  deep:'证据 来源 文献 规则',
  report:'报告 综述 markdown',
  integration:'mcp claude chatgpt codex plugin 接入 配置',
  json:'json 数据 导出 开发',
};
// A control's own words: its first text, without a badge beside it. shownLabel gives it in the language shown,
// sourceText as written in the page (the translator renders a copy of it in whatever language is chosen).
const firstText = el => [...el.childNodes].find(node => node.nodeType === Node.TEXT_NODE && node.data.trim());
function shownLabel(el) {
  const node = firstText(el);
  return node ? node.data.trim() : el.textContent.trim();
}
function sourceText(el) {
  const node = firstText(el);
  if (!node) return el.textContent.trim();
  return ((typeof uiOriginal !== 'undefined' && uiOriginal.get(node)) || node.data).trim();
}

// ---- groups and the tool strip ----
// Six groups; the strip under them holds the tools of the selected one, which is always the open tool's group.
// Choosing a group opens the tool last used in it (the first one before that), so a selected tool is always on show.
const toolGroups = [...document.querySelectorAll('.tool-group')];
const groupTabs = key => tabs.filter(tab => tab.dataset.group === key);
const lastInGroup = new Map();
function updateToolNavigation() {
  const tab = tabs.find(other => other.dataset.tab === active), key = tab ? tab.dataset.group : null;
  const group = toolGroups.find(other => other.dataset.group === key);
  if (tab) lastInGroup.set(key, tab);
  toolGroups.forEach(other => other.setAttribute('aria-pressed', String(other === group)));
  tabs.forEach(other => {other.hidden = other.dataset.group !== key;});
  // The strip is named by its group; its menu button, shown on a phone and once the strip has stuck, names it too.
  if (group) $('#workspace-tabs').setAttribute('aria-labelledby', group.id);
  $('#tool-all-label').textContent = group ? sourceText(group) : '全部功能';
  // The workspace header names the open tool, under its group.
  if (tab) {
    $('#ws-title').textContent = sourceText(tab);
    $('#ws-group').textContent = group ? sourceText(group) : '';
  }
  markStripOverflow();
  markStuck();
}
toolGroups.forEach(group => group.addEventListener('click', () => {
  const tab = lastInGroup.get(group.dataset.group) || groupTabs(group.dataset.group)[0];
  if (tab && tab.dataset.tab !== active) activateTab(tab);
}));
// The arrow keys, Home and End move along the groups; Enter or Space opens one.
$('#tool-groups').addEventListener('keydown', event => {
  if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key) || !event.target.classList.contains('tool-group')) return;
  event.preventDefault();
  const at = toolGroups.indexOf(event.target), n = toolGroups.length;
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? n - 1 : (at + (event.key === 'ArrowRight' ? 1 : -1) + n) % n;
  toolGroups[next].focus();
});
// The navigation sticks with its groups tucked under the page header, so the strip of tools stays in view while the
// workspace scrolls. Once stuck, the strip leads with a button naming the group, which lists every tool (on a phone
// that button is always there).
const toolNav = $('.tool-nav'), toolStrip = $('#tool-strip');
// How far the strip starts below the top of the navigation: its top rule and the group bar (none where it is hidden).
const groupsHeight = () => Math.round(toolStrip.getBoundingClientRect().top - toolNav.getBoundingClientRect().top);
let stuckFrame = 0;
function markStuck() {
  stuckFrame = 0;
  const header = $('.header').getBoundingClientRect().bottom;
  toolNav.classList.toggle('is-stuck', Math.round(toolNav.getBoundingClientRect().top) <= Math.round(header - groupsHeight()));
}
['scroll', 'resize'].forEach(type => window.addEventListener(type, () => {stuckFrame ||= requestAnimationFrame(markStuck);}, {passive: true}));
// Sticky offsets and scroll padding follow the measured heights of the groups (style.css --groups-h) and the strip
// (--strip-h), so the stuck strip meets the header edge to edge and a heading scrolled to, or a field reached with
// Tab, is never left under them.
if (typeof ResizeObserver === 'function') {
  const root = document.documentElement;
  new ResizeObserver(() => {
    root.style.setProperty('--groups-h', groupsHeight() + 'px');
    root.style.setProperty('--strip-h', Math.ceil(toolStrip.getBoundingClientRect().height) + 'px');
  }).observe(toolNav);
}
// A group whose tools do not fit the bar scrolls sideways, fading at the edge that has more to show, and the bar then
// leads with the list of every tool too, so a pointer reaches all of them without scrolling. The button goes first
// and comes back only if the row still overflows without it.
const tabStrip = $('#workspace-tabs');
function markStripEdges() {
  tabStrip.classList.toggle('at-start', tabStrip.scrollLeft <= 1);
  tabStrip.classList.toggle('at-end', tabStrip.scrollLeft + tabStrip.clientWidth >= tabStrip.scrollWidth - 1);
}
// The six groups keep to one row; where they do not fit (a narrow column, a longer language) the navigation turns
// compact: the groups give way to the strip's group button, which lists every tool, as on a phone.
function markGroupsFit() {
  toolNav.classList.remove('is-compact');
  const bar = $('#tool-groups');
  toolNav.classList.toggle('is-compact', bar.scrollWidth > bar.clientWidth + 1);
}
// The workspace bar keeps to one line where it can: when its search and actions would wrap under the tool's name, the
// search button drops its words (it keeps its name for screen readers and its hint).
function markHeadFit() {
  const head = $('.ws-head'), wrapped = () => $('.ws-tools').offsetTop > $('.ws-heading').offsetTop + 8;
  head.classList.remove('is-tight');
  head.classList.toggle('is-tight', wrapped());
}
function markStripOverflow() {
  markGroupsFit();
  markHeadFit();
  toolStrip.classList.remove('is-crowded');
  const over = tabStrip.scrollWidth > tabStrip.clientWidth + 1;
  toolStrip.classList.toggle('is-crowded', over);
  tabStrip.classList.toggle('is-overflowing', over);
  markStripEdges();
}
tabStrip.addEventListener('scroll', markStripEdges, {passive: true});
window.addEventListener('resize', () => requestAnimationFrame(markStripOverflow));
// Translated names are longer or shorter.
document.addEventListener('xuanshu-language', () => requestAnimationFrame(markStripOverflow));
if (document.fonts && document.fonts.ready) document.fonts.ready.then(markStripOverflow);

// ---- every tool at once ----
// A list of every tool by group (on a phone a sheet from the bottom), from the strip's group button.
const toolSheet = $('#tool-sheet');
function openToolSheet() {
  const body = $('#tool-sheet-body');
  body.replaceChildren();
  let here = null;
  toolGroups.forEach(group => {
    const section = append(body, 'section', 'sheet-group');
    const head = append(section, 'h3', null, sourceText(group)); head.id = 'sheet-' + group.dataset.group;
    const list = append(section, 'ul', 'sheet-list'); list.setAttribute('aria-labelledby', head.id);
    groupTabs(group.dataset.group).forEach(tab => {
      const button = append(append(list, 'li'), 'button', 'sheet-tool', sourceText(tab));
      button.type = 'button'; button.dataset.tool = tab.dataset.tab;
      const badge = tab.querySelector('.tab-badge');
      if (badge) {button.append(' '); append(button, 'span', 'tab-badge', sourceText(badge));}
      if (tab.dataset.tab === active) {button.setAttribute('aria-current', 'true'); here = button;}
      button.addEventListener('click', () => {toolSheet.close(); activateTab(tab); tab.focus();});
    });
  });
  if (!toolSheet.open) toolSheet.showModal();
  (here || body.querySelector('button')).focus();
}
$('#tool-all').addEventListener('click', openToolSheet);
$('#tool-sheet-close').addEventListener('click', () => toolSheet.close());
// A press on the backdrop closes the list.
toolSheet.addEventListener('click', event => {if (event.target === toolSheet) toolSheet.close();});

// ---- AI chat without a model ----
// While the chat service says no language model is configured, its tab says so; a status that could not be read
// (no connection, an access token still to enter) marks nothing.
function markChatTab() {
  const tab = tabs.find(other => other.dataset.tab === 'chat');
  const off = !!chatStatus && chatStatus.enabled === false && !chatStatus.unread;
  const badge = tab.querySelector('.tab-badge');
  if (off && !badge) {tab.append(' '); append(tab, 'span', 'tab-badge', '未启用');}
  else if (!off && badge) {badge.previousSibling.remove(); badge.remove();}
  markStripOverflow();
}

// ---- workspace header ----
// Where the bar is short (a phone) share, print and export fold into a menu behind the more button.
const wsMore = $('#ws-more'), wsActions = $('#ws-actions');
function setMoreOpen(open) {
  wsActions.classList.toggle('is-open', open);
  wsMore.setAttribute('aria-expanded', String(open));
}
wsMore.addEventListener('click', () => setMoreOpen(!wsActions.classList.contains('is-open')));
wsActions.addEventListener('click', event => {if (event.target.closest('button')) setMoreOpen(false);});
document.addEventListener('pointerdown', event => {
  if (wsActions.classList.contains('is-open') && !(event.target instanceof Element && event.target.closest('#ws-actions, #ws-more'))) setMoreOpen(false);
});
// Escape closes the menu from its button or from inside it, and the button has the focus.
[wsMore, wsActions].forEach(el => el.addEventListener('keydown', event => {if (event.key === 'Escape' && wsActions.classList.contains('is-open')) {setMoreOpen(false); wsMore.focus();}}));
// The birth chip names the chart the results belong to; it opens the birth form. The bar is measured again when the
// chip or the tool's name changes (a new chart, another tool, its name translated).
$('#birth-chip').addEventListener('click', () => focusBirthField('birth_datetime'));
{
  let frame = 0;
  const watch = new MutationObserver(() => {frame ||= requestAnimationFrame(() => {frame = 0; markHeadFit();});});
  ['#result-subtitle', '.ws-heading'].forEach(sel => watch.observe($(sel), {childList: true, characterData: true, subtree: true}));
}

// ---- the introduction ----
// A returning visitor can fold the introduction away; the fold is kept in this browser only after that click
// (theme.js applies it before the first paint) and is forgotten again when the introduction is shown.
const INTRO_KEY = 'xuanshu-intro';
function setIntroCollapsed(collapsed) {
  try {if (collapsed) localStorage.setItem(INTRO_KEY, 'collapsed'); else localStorage.removeItem(INTRO_KEY);}
  catch (_) { /* Storage unavailable: the introduction still folds for this visit. */ }
  if (collapsed) document.documentElement.dataset.intro = 'collapsed'; else delete document.documentElement.dataset.intro;
  $('#intro-show').setAttribute('aria-expanded', String(!collapsed));
}
$('#intro-hide').addEventListener('click', () => {setIntroCollapsed(true); $('#intro-show').focus();});
$('#intro-show').addEventListener('click', () => {setIntroCollapsed(false); $('#intro-hide').focus();});
$('#intro-show').setAttribute('aria-expanded', String(document.documentElement.dataset.intro !== 'collapsed'));
// Today's chip sits in the header; a phone's header has no room, so there it heads the introduction, which keeps it
// when folded.
const phoneScreen = window.matchMedia ? window.matchMedia('(max-width: 640px)') : null;
function placeTodayChip() {
  const chip = $('#today-chip'), home = phoneScreen && phoneScreen.matches ? $('.hero-main') : $('#header-today');
  if (chip.parentElement !== home) home.prepend(chip);
}
placeTodayChip();
if (phoneScreen) phoneScreen.addEventListener('change', placeTodayChip);

// ---- command palette ----
// Ctrl+K or the header's search button opens a dialog: what is typed lists the matching tools and page actions;
// ↑ / ↓ choose one, Enter opens or runs it, Esc closes. Actions name the button they press, so nothing new happens.
// What each palette action answers to when typed, in any interface language; matched, never shown.
// # i18n: input vocabulary, not interface text
const PALETTE_KEYS = {
  run: 'run cast chart generate 排盘 重新',
  birth: 'birth edit date time 出生 生日 时间 资料',
  json: 'json export download 下载 数据',
  share: 'share card image png 图片',
  print: 'print pdf 打印',
  theme: 'theme color dark light 深色 浅色 主题 配色',
  shortcuts: 'shortcuts keyboard keys 快捷键 按键 ?',
  crosscheck: 'crosscheck verify check 核验 交叉',
  all: 'all tools list every menu 全部 功能 列表',
  intro: 'intro introduction hero about welcome 介绍 首页 说明',
  docs: 'api docs openapi rest 文档 接口',
  language: 'language lang 语言 界面',
};
// # i18n: end of input vocabulary
const introShown = () => document.documentElement.dataset.intro !== 'collapsed';
const PALETTE_ACTIONS = [
  {label: '生成命盘', keys: PALETTE_KEYS.run, run: () => $('#run-btn').click(), ok: () => !$('#run-btn').disabled},
  {label: '修改出生信息', keys: PALETTE_KEYS.birth, run: () => focusBirthField('birth_datetime')},
  {label: '导出 JSON', keys: PALETTE_KEYS.json, run: () => $('#download-json').click(), ok: () => !$('#download-json').disabled},
  {label: '分享卡片', keys: PALETTE_KEYS.share, run: () => $('#share-card').click()},
  {label: '打印 / 存为 PDF', keys: PALETTE_KEYS.print, run: () => $('#print-view').click()},
  {label: '切换配色', keys: PALETTE_KEYS.theme, run: () => $('#theme-toggle').click()},
  {label: '键盘快捷键', keys: PALETTE_KEYS.shortcuts, run: () => $('#shortcuts-open').click()},
  {label: '历法与排盘逐日交叉核验', keys: PALETTE_KEYS.crosscheck, run: () => $('#crosscheck-open').click()},
  {label: '全部功能', keys: PALETTE_KEYS.all, run: () => $('#tool-all').click()},
  {label: () => introShown() ? '收起介绍' : '显示介绍', keys: PALETTE_KEYS.intro, run: () => $(introShown() ? '#intro-hide' : '#intro-show').click()},
  {label: 'API 文档', keys: PALETTE_KEYS.docs, run: () => window.open('/docs', '_blank', 'noopener')},
  ...['zh-CN', 'zh-TW', 'en', 'ja'].map(lang => ({lang, keys: PALETTE_KEYS.language + ' ' + lang,
    run: () => {const select = $('#ui-language'); select.value = lang; select.dispatchEvent(new Event('change'));},
    ok: () => $('#ui-language').value !== lang})),
];
const PALETTE_LIMIT = 14;
let paletteItems = [], paletteIndex = 0;
// Tools opened during this visit, newest first. Kept in memory only, so a reload starts with an empty list.
let recentTools = [];
const RECENT_LIMIT = 6;
const paletteDialog = $('#palette-dialog');
function paletteLabel(action) {
  if (action.lang) return ['界面语言', '：', (typeof UI_LANGS !== 'undefined' && UI_LANGS[action.lang]) || action.lang];
  return [typeof action.label === 'function' ? action.label() : action.label];
}
// A tool matches by its name in the language shown, its source name and its keywords.
const toolMatches = (tab, term) => (shownLabel(tab) + ' ' + sourceText(tab) + ' ' + (toolKeywords[tab.dataset.tab] || '')).toLocaleLowerCase().includes(term);
function openPalette() {
  const input = $('#tool-search');
  if (!paletteDialog.open) {input.value = ''; paletteDialog.showModal();}
  input.focus(); input.select();
  showPalette();
}
function showPalette() {
  const input = $('#tool-search'), list = $('#tool-palette'), term = input.value.trim().toLocaleLowerCase();
  const toolItem = (tab, kind) => {
    const group = toolGroups.find(other => other.dataset.group === tab.dataset.group);
    return {kind, tool: true, label: [shownLabel(tab)], note: group ? shownLabel(group) : '', run: () => {activateTab(tab); tab.focus();}};
  };
  if (!term) {
    // An empty box lists the tools opened before the current one, so going back is two keys away.
    paletteItems = recentTools.filter(tab => tab.dataset.tab !== active).slice(0, RECENT_LIMIT).map(tab => toolItem(tab, '最近打开'));
  } else {
    const tools = tabs.filter(tab => toolMatches(tab, term)).map(tab => toolItem(tab, '功能页'));
    const actions = PALETTE_ACTIONS.filter(a => (!a.ok || a.ok()) && (paletteLabel(a).map(calT).join('') + ' ' + paletteLabel(a).join('') + ' ' + a.keys).toLocaleLowerCase().includes(term))
      .map(a => ({kind: '快捷操作', tool: false, label: paletteLabel(a), note: '', run: a.run}));
    paletteItems = tools.concat(actions).slice(0, PALETTE_LIMIT);
  }
  paletteIndex = 0;
  list.replaceChildren();
  if (!paletteItems.length) {
    append(list, 'li', 'palette-empty', term ? '没有匹配项，请尝试八字、择时、MCP 等关键词' : '输入功能名称或关键词，例如八字、择时、MCP').setAttribute('role', 'presentation');
  }
  paletteItems.forEach((item, i) => {
    const option = append(list, 'li', 'palette-opt'); option.id = 'palette-opt-' + i; option.setAttribute('role', 'option');
    append(option, 'span', 'palette-kind palette-kind-' + (item.tool ? 'tool' : 'action'), item.kind);
    texts(append(option, 'span', 'palette-label'), ...item.label);
    if (item.note) append(option, 'small', null, item.note);
    option.addEventListener('pointermove', () => {if (paletteIndex !== i) {paletteIndex = i; markPalette();}});
    option.addEventListener('click', () => runPalette(i));
  });
  list.hidden = false; input.setAttribute('aria-expanded', 'true');
  markPalette();
}
function markPalette() {
  const input = $('#tool-search');
  $('#tool-palette').querySelectorAll('.palette-opt').forEach((option, i) => {
    const on = i === paletteIndex;
    option.classList.toggle('is-active', on); option.setAttribute('aria-selected', String(on));
    if (on) {input.setAttribute('aria-activedescendant', option.id); option.scrollIntoView({block: 'nearest'});}
  });
  if (!paletteItems.length) input.removeAttribute('aria-activedescendant');
}
function hidePalette() {
  const input = $('#tool-search'), list = $('#tool-palette');
  list.hidden = true; list.replaceChildren(); paletteItems = [];
  input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant');
}
function runPalette(i) {
  const item = paletteItems[i];
  if (!item) return;
  // The search is done: the dialog closes (the focus goes back where it was), then the choice opens or runs.
  $('#tool-search').value = ''; hidePalette(); paletteDialog.close();
  item.run();
}
$('#tool-search-open').addEventListener('click', openPalette);
$('#palette-close').addEventListener('click', () => paletteDialog.close());
// The close event comes a moment later; by then the palette may be open again (Ctrl+K at once), and stays so.
paletteDialog.addEventListener('close', () => {if (!paletteDialog.open) {$('#tool-search').value = ''; hidePalette();}});
// A press on the backdrop closes the palette; a press on the list keeps the focus in the box.
paletteDialog.addEventListener('click', event => {if (event.target === paletteDialog) paletteDialog.close();});
$('#tool-palette').addEventListener('pointerdown', event => event.preventDefault());
$('#tool-search').addEventListener('input', showPalette);
$('#tool-search').addEventListener('keydown', event => {
  if (event.isComposing) return;
  // Escape closes the palette at once, also with text in the box (a search field would only clear it first).
  if (event.key === 'Escape') {event.preventDefault(); event.currentTarget.value = ''; hidePalette(); paletteDialog.close(); return;}
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    if (!paletteItems.length) return;
    event.preventDefault();
    paletteIndex = (paletteIndex + (event.key === 'ArrowDown' ? 1 : -1) + paletteItems.length) % paletteItems.length;
    markPalette();
  } else if (event.key === 'Enter' && paletteItems.length) {
    event.preventDefault(); runPalette(paletteIndex);
  }
});
