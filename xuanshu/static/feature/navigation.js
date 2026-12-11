'use strict';
// Tool navigation: the tool list, search keywords, the command palette and recent tools.
const commonTabs = new Set(['chat','today','date-scan','consult','bazi','qimen','ziwei','transform','dayun','calendar','pair','group','decision','rule-matrix','report']);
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
let expandedTools = false;
function updateToolNavigation() {
  const term = $('#tool-search').value.trim().toLocaleLowerCase();
  let visible = 0;
  let matched = 0;
  tabs.forEach(tab => {
    const allowed = expandedTools || !!term || commonTabs.has(tab.dataset.tab);
    const content = (tab.textContent + ' ' + (toolKeywords[tab.dataset.tab] || '')).toLocaleLowerCase();
    const matches = !term || content.includes(term);
    if (term && matches) matched++;
    // Preserve the active view until the user intentionally selects another.
    tab.hidden = !(tab.dataset.tab === active || (allowed && matches));
    if (!tab.hidden) visible++;
  });
  // A group heading is shown only while at least one of its tools is.
  let heading = null;
  document.querySelectorAll('#workspace-tabs :is(.tab-group, .tab)').forEach(node => {
    if (node.classList.contains('tab-group')) {heading = node; heading.hidden = true;}
    else if (heading && !node.hidden) heading.hidden = false;
  });
  // Counts sit between their own text nodes so 当前 / 项 translate as whole entries.
  $('#tool-visible-count').replaceChildren(...(term
    ? (matched ? ['找到 ', String(matched), ' 项（当前页面保留）'] : ['没有匹配项，请尝试八字、择时、MCP 等关键词'])
    : ['当前 ', visible + '/' + tabs.length, ' 项']));
  $('#tool-toggle-all').textContent = expandedTools ? '收起高级功能' : `展开全部 ${tabs.length} 项`;
  $('#tool-toggle-all').setAttribute('aria-expanded', String(expandedTools));
}
$('#tool-toggle-all').addEventListener('click', () => {expandedTools = !expandedTools; updateToolNavigation();});
$('#tool-search').addEventListener('input', event => {updateToolNavigation(); if (event.currentTarget.value.trim()) showPalette(); else hidePalette();});
// The finder is also a command palette: what is typed lists the matching tools and page actions under the box;
// ↑ / ↓ choose one, Enter opens or runs it, Esc clears. Actions name the button they press, so nothing new happens.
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
  all: 'all expand more advanced 全部 高级',
  docs: 'api docs openapi rest 文档 接口',
  language: 'language lang 语言 界面',
};
// # i18n: end of input vocabulary
const PALETTE_ACTIONS = [
  {label: '生成命盘', keys: PALETTE_KEYS.run, run: () => $('#run-btn').click(), ok: () => !$('#run-btn').disabled},
  {label: '修改出生信息', keys: PALETTE_KEYS.birth, run: () => focusBirthField('birth_datetime')},
  {label: '导出 JSON ↓', keys: PALETTE_KEYS.json, run: () => $('#download-json').click(), ok: () => !$('#download-json').disabled},
  {label: '分享卡片', keys: PALETTE_KEYS.share, run: () => $('#share-card').click()},
  {label: '打印 / 存为 PDF', keys: PALETTE_KEYS.print, run: () => $('#print-view').click()},
  {label: '切换配色', keys: PALETTE_KEYS.theme, run: () => $('#theme-toggle').click()},
  {label: '键盘快捷键', keys: PALETTE_KEYS.shortcuts, run: () => $('#shortcuts-open').click()},
  {label: '历法与排盘逐日交叉核验', keys: PALETTE_KEYS.crosscheck, run: () => $('#crosscheck-open').click()},
  {label: () => expandedTools ? '收起高级功能' : `展开全部 ${tabs.length} 项`, keys: PALETTE_KEYS.all, run: () => $('#tool-toggle-all').click()},
  {label: 'API 文档 ↗', keys: PALETTE_KEYS.docs, run: () => window.open('/docs', '_blank', 'noopener')},
  ...['zh-CN', 'zh-TW', 'en', 'ja'].map(lang => ({lang, keys: PALETTE_KEYS.language + ' ' + lang,
    run: () => {const select = $('#ui-language'); select.value = lang; select.dispatchEvent(new Event('change'));},
    ok: () => $('#ui-language').value !== lang})),
];
const PALETTE_LIMIT = 14;
let paletteItems = [], paletteIndex = 0;
// Tools opened during this visit, newest first. Kept in memory only, so a reload starts with an empty list.
let recentTools = [];
const RECENT_LIMIT = 6;
// Each tool's group heading, shown beside it in the palette.
const toolGroup = new Map();
{let heading = null; document.querySelectorAll('#workspace-tabs :is(.tab-group, .tab)').forEach(node => {
  if (node.classList.contains('tab-group')) heading = node; else if (heading) toolGroup.set(node, heading);
});}
function paletteLabel(action) {
  if (action.lang) return ['界面语言', '：', (typeof UI_LANGS !== 'undefined' && UI_LANGS[action.lang]) || action.lang];
  return [typeof action.label === 'function' ? action.label() : action.label];
}
function showPalette() {
  const input = $('#tool-search'), list = $('#tool-palette'), term = input.value.trim().toLocaleLowerCase();
  const toolItem = (tab, kind) => ({kind, tool: true, label: [tab.textContent], note: toolGroup.get(tab)?.textContent || '', run: () => {activateTab(tab); tab.focus();}});
  if (!term) {
    // An empty box lists the tools opened before the current one, so going back is two keys away.
    const recent = recentTools.filter(tab => tab.dataset.tab !== active).slice(0, RECENT_LIMIT);
    if (!recent.length) {hidePalette(); return;}
    paletteItems = recent.map(tab => toolItem(tab, '最近打开'));
  } else {
    const tools = tabs.filter(tab => (tab.textContent + ' ' + (toolKeywords[tab.dataset.tab] || '')).toLocaleLowerCase().includes(term))
      .map(tab => toolItem(tab, '功能页'));
    const actions = PALETTE_ACTIONS.filter(a => (!a.ok || a.ok()) && (paletteLabel(a).map(calT).join('') + ' ' + paletteLabel(a).join('') + ' ' + a.keys).toLocaleLowerCase().includes(term))
      .map(a => ({kind: '快捷操作', tool: false, label: paletteLabel(a), note: '', run: a.run}));
    paletteItems = tools.concat(actions).slice(0, PALETTE_LIMIT);
  }
  paletteIndex = 0;
  list.replaceChildren();
  if (!paletteItems.length) {append(list, 'li', 'palette-empty', '没有匹配项，请尝试八字、择时、MCP 等关键词').setAttribute('role', 'presentation');}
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
  // The search is done: the strip shows its usual tools again, then the choice opens or runs.
  $('#tool-search').value = ''; hidePalette(); updateToolNavigation();
  item.run();
}
// A press on the list keeps the focus in the box, so the list stays open until the click lands.
$('#tool-palette').addEventListener('pointerdown', event => event.preventDefault());
$('#tool-search').addEventListener('blur', hidePalette);
$('#tool-search').addEventListener('focus', showPalette);
$('#tool-search').addEventListener('keydown', event => {
  if (event.isComposing) return;
  if (event.key === 'Escape') {event.currentTarget.value = ''; hidePalette(); updateToolNavigation(); return;}
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    if ($('#tool-palette').hidden) showPalette();
    if (!paletteItems.length) return;
    event.preventDefault();
    paletteIndex = (paletteIndex + (event.key === 'ArrowDown' ? 1 : -1) + paletteItems.length) % paletteItems.length;
    markPalette();
  } else if (event.key === 'Enter' && paletteItems.length) {
    event.preventDefault(); runPalette(paletteIndex);
  }
});
