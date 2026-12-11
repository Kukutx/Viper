'use strict';
// 报告: the printable report page.
const REPORT_BASE = ['时制与节令方法', '四柱与藏干统计', '紫微十二宫与四化', '出生数据与排盘边界审计'];
// One section of the Markdown, from its heading to the next.
function reportMarkdownSection(markdown, heading) {
  const lines = markdown.split('\n'), start = lines.indexOf('## ' + heading);
  if (start < 0) return '';
  const end = lines.findIndex((line, i) => i > start && line.startsWith('## '));
  return lines.slice(start, end < 0 ? undefined : end).join('\n').trim();
}
// A copy that the browser refuses selects the text of the part instead.
const reportCopy = (button, label, text, region, done) => copyWithFeedback(button, text, {done, select: region, label});
// With the hour unknown the report stands on the 12:00 placeholder, so the copies say so first.
const REPORT_HOUR_NOTE = '命盘时辰不详：本报告按 12:00 占位时辰计算，时柱、命宫、身宫与紫微十二宫都不可靠。';
const reportMarkdown = r => (r.xsHourUnknown ? '> ' + REPORT_HOUR_NOTE + '\n\n' : '') + r.markdown;
function renderReport() {
  title(result, '可追溯综合报告', '独立八字、紫微计算 → 可选年干四化和太阳时审计 → Markdown');
  if (!current) {append(result,'p','info-inline','请先生成出生盘，再生成综合报告。');return;}
  // The report is for the chart shown, like the other tools: its guards follow that chart, and a changed birth
  // form takes effect when the chart is cast again.
  const input = currentInput;
  // The settings are left out of print, which keeps only the report itself.
  const setup = append(result, 'div', 'rp-setup');
  append(setup, 'h4', 'subheading', '报告内容');
  const base = append(setup, 'div', 'rp-base');
  append(base, 'span', 'muted', '总是包含');
  REPORT_BASE.forEach(name => append(base, 'span', 'rp-chip', name));
  const modules = append(setup, 'div', 'rp-modules');
  // A card per optional part: a switch or field, what it adds, and why it cannot run when something is missing.
  const card = (id, what) => {
    const box = append(modules, 'div', 'rp-module'); box.id = id;
    const headLine = append(box, 'div', 'rp-module-head');
    append(box, 'p', 'rp-module-what', what).id = id + '-what';
    return {box, headLine, what: id + '-what'};
  };
  // Each switch or field is described by what its card adds and, when shown, what it still needs.
  const describe = (control, ...ids) => control.setAttribute('aria-describedby', ids.join(' '));
  const check = (headLine, id, name, on) => {
    const label = append(headLine, 'label', 'rp-switch');
    const box = append(label, 'input'); box.type = 'checkbox'; box.id = id; box.checked = on;
    append(label, 'b', null, name);
    return box;
  };
  const annual = card('report-module-annual', '把所选农历年的年干四化落到本命十二宫；留空不叠加。');
  append(annual.headLine, 'b', null, '农历年干四化叠加');
  const yearRow = append(annual.box, 'div', 'rp-module-fields inline-control');
  const year = createInput('农历年', 'number', reportDraft.lunar_year === null ? '' : String(reportDraft.lunar_year), yearRow);
  year.min = '1901'; year.max = '2099'; year.id = 'report-year'; year.placeholder = '留空不叠加'; describe(year, annual.what);
  const thisYear = append(yearRow, 'button', 'tiny-button', '今年'); thisYear.type = 'button'; thisYear.id = 'report-year-now';
  const timeCard = card('report-module-time', '同一出生资料按钟表时间、平太阳时、真太阳时各排一次，列出四柱和命宫的差别。');
  const audit = check(timeCard.headLine, 'report-audit', '三套时制审计', reportDraft.include_time_audit && input.longitude !== null);
  describe(audit, timeCard.what);
  // Without a longitude the box stays focusable, so the reason is read with it, but cannot be ticked.
  if (input.longitude === null) {
    audit.setAttribute('aria-disabled', 'true'); timeCard.box.classList.add('is-blocked');
    audit.addEventListener('click', e => e.preventDefault());
    append(timeCard.box, 'p', 'rp-module-need', '当前命盘没有经度，太阳时算不出来；在出生资料里选城市或填经度，重新生成命盘后再勾选。').id = 'report-module-time-need';
    describe(audit, timeCard.what, 'report-module-time-need');
  }
  const luckCard = card('report-module-dayun', '按年干阴阳与性别（或手动指定）定顺逆，报告列出起运年龄和前六步大运干支。');
  const dy = check(luckCard.headLine, 'report-dayun', '十年干支大运', reportDraft.include_dayun);
  const dyRow = append(luckCard.box, 'div', 'rp-module-fields inline-control');
  const dyLabel = append(dyRow, 'label', null, '大运方向');
  const dyselect = append(dyLabel, 'select'); dyselect.id = 'report-dayun-direction';
  [['', '自动'], ['forward', '顺排'], ['reverse', '逆排']].forEach(([v, t]) => {const op = append(dyselect, 'option', null, t); op.value = v;});
  dyselect.value = reportDraft.dayun_direction_override;
  const dyNeed = append(luckCard.box, 'p', 'rp-module-need', '当前命盘没有性别：自动方向排不出，请在这里选顺排、逆排，或填性别后重新生成命盘。'); dyNeed.id = 'report-module-dayun-need';
  describe(dy, luckCard.what, dyNeed.id); describe(dyselect, luckCard.what, dyNeed.id);
  const boundaryCard = card('report-module-boundary', '在出生时刻前后若干分钟内找出四柱、命宫等会变的切换点；留空不包含。');
  append(boundaryCard.headLine, 'b', null, '出生时刻临界地图');
  const bdRow = append(boundaryCard.box, 'div', 'rp-module-fields inline-control');
  const bd = createInput('前后分钟数（1–120）', 'number', String(reportDraft.birth_boundary_minutes), bdRow);
  bd.id = 'report-boundary-radius'; bd.min = '1'; bd.max = '120'; bd.placeholder = '留空不包含'; describe(bd, boundaryCard.what);
  const deepCard = card('report-module-deep', '加入八字与紫微的可追溯观察和交叉核查；每条观察依据的字段、规则编号和适用边界在 JSON 数据页里。');
  const evidenceBox = check(deepCard.headLine, 'report-deep', '证据溯源与跨体系复核', reportDraft.include_deep_evidence);
  describe(evidenceBox, deepCard.what);
  const actions = append(setup, 'div', 'rp-run inline-control');
  const go = append(actions, 'button', null, '生成综合报告'); go.type = 'button'; go.id = 'report-run';
  const plan = append(actions, 'span', 'rp-plan'); plan.id = 'report-plan';
  const error = append(setup, 'p', 'inline-msg'); error.setAttribute('role', 'alert');
  // The cards light up as they are switched on, and the step count follows: two charts and the quality audit,
  // then one step per optional part.
  const refresh = () => {
    const needsDirection = dy.checked && input.gender === 'unspecified' && !dyselect.value;
    dyNeed.hidden = !needsDirection;
    luckCard.box.classList.toggle('is-blocked', needsDirection);
    // A part that cannot run is not counted as a step.
    const on = {annual: year.value.trim() !== '', time: audit.checked, dayun: dy.checked && !needsDirection, boundary: bd.value.trim() !== '', deep: evidenceBox.checked};
    [[annual, on.annual], [timeCard, on.time], [luckCard, on.dayun], [boundaryCard, on.boundary], [deepCard, on.deep]].forEach(([c, v]) => c.box.classList.toggle('is-on', v));
    plan.replaceChildren(); texts(plan, '将运行', ' ', 3 + Object.values(on).filter(Boolean).length, ' ', '个计算步骤');
    // Choices are kept as they are made, so another redraw does not undo them.
    // A box that cannot be ticked for this chart keeps the earlier choice for the next chart.
    Object.assign(reportDraft, {lunar_year: year.value.trim() === '' ? null : Number(year.value),
      include_time_audit: input.longitude === null ? reportDraft.include_time_audit : audit.checked, include_dayun: dy.checked,
      include_deep_evidence: evidenceBox.checked, dayun_direction_override: dyselect.value, birth_boundary_minutes: bd.value.trim()});
  };
  [year, bd].forEach(x => x.addEventListener('input', refresh));
  [audit, dy, evidenceBox, dyselect].forEach(x => x.addEventListener('change', refresh));
  thisYear.addEventListener('click', () => {year.value = String(defaultLunarYear()); refresh();});
  refresh();
  go.addEventListener('click',async()=>{
    if (audit.checked && input.longitude===null){error.textContent='时制审计必须填写出生地经度。';return;}
    const value=year.value.trim();
    const lunar_year=value===''?null:Number(value);
    const boundary_minutes=bd.value.trim()===''?null:Number(bd.value);
    if(boundary_minutes!==null && (!Number.isInteger(boundary_minutes)||boundary_minutes<1||boundary_minutes>120)){
      error.textContent='临界地图分钟数必须为1–120整数';return;
    }
    if(dy.checked && input.gender==='unspecified' && !dyselect.value){error.textContent='大运方向需要指定性别或手动顺逆';return;}
    go.disabled=true;error.textContent='';
    const hourUnknown = currentHourUnknown;
    try {const data=await postForChart('/api/report',{birth:input,lunar_year,
      include_time_audit:audit.checked,include_dayun:dy.checked,include_deep_evidence:evidenceBox.checked,
      dayun_direction_override:dyselect.value||null,birth_boundary_minutes:boundary_minutes});
      // A report for a chart that has since been re-cast is dropped rather than shown under the new one.
      if (data === STALE) return;
      reportResult = data; reportResult.xsHourUnknown = hourUnknown; reportResult.xsBirth = input; render();
      const top = $('#report-doc'); if (top) top.focus();}
    catch(e){error.textContent='生成失败：'+e.message;}
    finally{go.disabled=false;}
  });
  append(setup, 'p', 'field-help', '该报告由确定性规则工具编排生成，展示各步骤来源，不调用外部大语言模型，也不保存到服务器。');
  if (reportResult) renderReportDocument(reportResult);
}
// The report itself: its head, the steps the server ran, the numbered sections, the terms it uses and its contents.
function renderReportDocument(r) {
  const doc = append(result, 'article', 'rp-doc'); doc.id = 'report-doc'; doc.tabIndex = -1;
  doc.setAttribute('aria-labelledby', 'report-doc-title');
  const head = append(doc, 'header', 'rp-head');
  append(head, 'h3', null, '传统历法与命盘 · 可核验计算报告').id = 'report-doc-title';
  const pillars = append(head, 'div', 'rp-pillars');
  ['年柱', '月柱', '日柱', '时柱'].forEach((name, i) => {
    const cell = append(pillars, 'div', 'rp-pillar' + (i === 2 ? ' is-master' : ''));
    append(cell, 'small', null, name);
    const gz = append(cell, 'b'); gz.dataset.noI18n = '';
    if (i === 3 && r.xsHourUnknown) {append(gz, 'span', 'muted', '?'); append(gz, 'span', 'muted', '?'); tip(cell, calT('时辰不详')); return;}
    append(gz, 'span', stemClass(r.overview.pillars[i][0]), r.overview.pillars[i][0]); append(gz, 'span', branchClass(r.overview.pillars[i][1]), r.overview.pillars[i][1]);
  });
  const facts = append(head, 'div', 'rp-head-facts');
  const fact = (label, value, glyph) => {const p = append(facts, 'p'); append(p, 'span', 'muted', label); const b = append(p, 'b'); if (glyph) {b.dataset.noI18n = ''; append(b, 'span', glyph, value);} else b.textContent = value;};
  fact('日主', r.overview.day_master, stemClass(r.overview.day_master));
  fact('命宫', r.xsHourUnknown ? '?' : r.overview.ming_palace, r.xsHourUnknown ? 'muted' : branchClass(r.overview.ming_palace));
  fact('身宫', r.xsHourUnknown ? '?' : r.overview.shen_palace, r.xsHourUnknown ? 'muted' : branchClass(r.overview.shen_palace));
  const birth = r.xsBirth || {};
  meta(head, [(birth.birth_datetime || '').replace('T', ' ') + ' · ' + (birth.timezone || ''), r.system + ' ' + r.version, `${r.tool_trace.length} 次计算步骤`]);
  if (r.xsHourUnknown) append(head, 'p', 'rp-hour-note', REPORT_HOUR_NOTE).id = 'report-hour-note';
  // The steps the server ran, in order, each named by its tool.
  const trace = append(doc, 'ol', 'rp-trace'); trace.id = 'report-trace'; trace.setAttribute('aria-label', '计算步骤');
  r.tool_trace.forEach(step => {
    const li = append(trace, 'li', 'rp-step' + (step.status === 'computed' ? ' is-done' : ''));
    append(li, 'span', 'rp-step-n', String(step.step));
    const name = append(li, 'code', null, step.tool); tip(name, step.engine);
    if (step.status !== 'computed') append(li, 'small', null, step.status);
  });
  const layout = append(doc, 'div', 'rp-layout');
  const toc = append(layout, 'nav', 'rp-toc'); toc.id = 'report-toc'; toc.setAttribute('aria-label', '报告目录');
  append(toc, 'b', null, '目录');
  const tocList = append(toc, 'ol');
  const body = append(layout, 'div', 'rp-body');
  r.sections.forEach((section, i) => {
    const link = append(append(tocList, 'li'), 'a', null, section.title); link.href = '#report-sec-' + i;
    const panel = append(body, 'section', 'rp-section'); panel.id = 'report-sec-' + i; panel.tabIndex = -1;
    panel.setAttribute('aria-labelledby', 'report-sec-' + i + '-title');
    const headRow = append(panel, 'div', 'rp-section-head');
    const heading = append(headRow, 'h4', 'rp-section-title');
    append(heading, 'span', 'rp-section-n', String(i + 1)); append(heading, 'span', null, section.title).id = 'report-sec-' + i + '-title';
    const copy = append(headRow, 'button', 'tiny-button rp-copy'); copy.type = 'button'; copy.id = 'report-copy-' + i;
    const copyLabel = append(copy, 'span', null, '复制本节'); copyLabel.dataset.idle = '复制本节';
    copy.append(' '); append(copy, 'span', 'visually-hidden', section.title);
    copy.addEventListener('click', () => reportCopy(copy, copyLabel, reportMarkdownSection(r.markdown, section.title), panel, '已复制'));
    const ul = append(panel, 'ul', 'rp-facts');
    section.facts.forEach(f => append(ul, 'li', null, f));
    // Module names read as code; anything else in the sources (a published note, a document) as text.
    const source = append(panel, 'p', 'rp-source');
    append(source, 'span', 'muted', '来源');
    section.provenance.split(' / ').forEach(part => {const text = part.trim(); append(source, /^[\w]+(\.[\w]+)+$/.test(text) ? 'code' : 'span', 'rp-source-part', text);});
  });
  // The terms the report uses: what each is and how XuanShu computes it, after the numbered sections.
  if ((r.glossary || []).length) {
    const n = r.sections.length + 1;
    const link = append(append(tocList, 'li'), 'a', null, '术语解释'); link.href = '#report-glossary';
    const panel = append(body, 'section', 'rp-section rp-glossary'); panel.id = 'report-glossary'; panel.tabIndex = -1;
    panel.setAttribute('aria-labelledby', 'report-glossary-title');
    const headRow = append(panel, 'div', 'rp-section-head');
    const heading = append(headRow, 'h4', 'rp-section-title');
    append(heading, 'span', 'rp-section-n', String(n)); append(heading, 'span', null, '术语解释').id = 'report-glossary-title';
    const copy = append(headRow, 'button', 'tiny-button rp-copy'); copy.type = 'button'; copy.id = 'report-copy-glossary';
    const copyLabel = append(copy, 'span', null, '复制本节'); copyLabel.dataset.idle = '复制本节';
    copy.append(' '); append(copy, 'span', 'visually-hidden', '术语解释');
    copy.addEventListener('click', () => reportCopy(copy, copyLabel, reportMarkdownSection(r.markdown, '术语解释'), panel, '已复制'));
    append(panel, 'p', 'field-help', '只说明报告里出现的术语是什么、玄枢怎么算，不写断语；详细规则见各自的规则文档。');
    const terms = append(panel, 'dl', 'rp-terms'); terms.id = 'report-terms';
    // Headwords carry their own English and Japanese names: a bare term such as 流年 or 起运 is translated for
    // other places on the page. The Chinese term stays beside a translated headword.
    const lang = document.documentElement.lang;
    r.glossary.forEach(x => {
      const row = append(terms, 'div', 'rp-term');
      const dt = append(row, 'dt');
      const named = (lang === 'en' && x.term_en) || (lang === 'ja' && x.term_ja);
      append(dt, 'b', null, named || calT(x.term)).dataset.noI18n = '';
      if (named && named !== x.term) {const zh = append(dt, 'span', 'rp-term-zh', x.term); zh.dataset.noI18n = ''; zh.lang = 'zh-CN';}
      append(dt, 'span', 'rp-term-system', x.system);
      if (x.aliases.length) texts(append(dt, 'small', 'muted'), '又称', ' ', x.aliases.join('、'));
      const dd = append(row, 'dd');
      append(dd, 'p', null, x.definition);
      const how = append(dd, 'p', 'rp-term-how');
      append(how, 'span', 'rp-term-label', '玄枢怎么算'); how.append(' ');
      append(how, 'span', null, x.in_xuanshu); how.append(' ');
      const doc = append(how, 'code', 'rp-term-doc', x.rule_doc.replace('docs/rules/', '')); tip(doc, x.rule_doc);
    });
    const source = append(panel, 'p', 'rp-source');
    append(source, 'span', 'muted', '来源'); append(source, 'span', 'rp-source-part', 'docs/rules/glossary.md');
  }
  // Moving through the contents keeps the keyboard with the section it opens.
  toc.addEventListener('click', e => {
    const link = e.target.closest('a'); if (!link) return;
    e.preventDefault();
    const target = $(link.getAttribute('href'));
    target.scrollIntoView({block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'});
    target.focus({preventScroll: true});
  });
  const tools = append(result, 'div', 'rp-actions');
  const download=withIcon(append(tools,'button','tiny-button','下载 Markdown 报告'),'download');download.type='button';download.id='report-download';
  download.addEventListener('click',()=>downloadBlob(new Blob([reportMarkdown(r)],{type:'text/markdown;charset=utf-8'}),'xuanshu-report.md'));
  const copyAll = append(tools, 'button', 'tiny-button'); copyAll.type = 'button'; copyAll.id = 'report-copy';
  const copyAllLabel = append(copyAll, 'span', null, '复制全文 Markdown'); copyAllLabel.dataset.idle = '复制全文 Markdown';
  copyAll.addEventListener('click', () => reportCopy(copyAll, copyAllLabel, reportMarkdown(r), doc, '已复制全文'));
  const printIt = append(tools, 'button', 'tiny-button', '打印 / 存为 PDF'); printIt.type = 'button'; printIt.id = 'report-print';
  printIt.addEventListener('click', () => window.print());
  r.limitations.forEach(x=>note(result,x));
}
// When their columns do not fit, the decade, year, month and hour tables stack each row (.dy-stack.is-stacked in the
// stylesheet): the relations and the stars take lines of their own under the pillar instead of columns a few characters
// wide that stretch a row to hundreds of pixels and scroll sideways. The 神煞 rules, today's pillars and the year's four
// transformations stack the same way. The roles keep the rows a table to screen readers
// once they no longer display as table rows; a label a stacked cell needs, its column head being out of sight, is hidden
// from them as the head says it already.
function stackTable(table) {
  table.classList.add('dy-stack'); table.setAttribute('role', 'table');
  table.querySelectorAll('thead,tbody').forEach(group => group.setAttribute('role', 'rowgroup'));
  table.querySelectorAll('tr').forEach(row => row.setAttribute('role', 'row'));
  table.querySelectorAll('th').forEach(cell => cell.setAttribute('role', cell.scope === 'col' ? 'columnheader' : 'rowheader'));
  table.querySelectorAll('td').forEach(cell => cell.setAttribute('role', 'cell'));
}
// Whether the columns fit is the table's own question, not the screen's: the side panel, the language and the content
// all change it (with the panel back on a small laptop the column is narrower than on a large phone, and English needs
// more room than Chinese). So each is laid out as a table and measured, and stacked when it overflows its wrapper, when
// its stars column (or the cell marked dy-fit-cell) is left under 7.5em (or its data-fit-em), where the text wraps a
// few characters to a line and stretches every row; within one task, so nothing is painted in between. A short label
// spelled out in letters (a dy-short cell: Direct Resource (Zheng Yin) for 正印) keeps a width of its own in the CSS,
// so the stars wrap instead of it, and a table that then overflows is stacked.
function fitStacks() {
  document.querySelectorAll('table.dy-stack').forEach(table => {
    table.classList.remove('is-stacked');
    const cell = table.querySelector('tbody td.dy-star-cell, tbody td.dy-fit-cell');
    const narrow = cell && cell.getBoundingClientRect().width < parseFloat(table.dataset.fitEm || '7.5') * parseFloat(getComputedStyle(cell).fontSize);
    table.classList.toggle('is-stacked', narrow || table.offsetWidth > table.parentElement.clientWidth + 1);
  });
}
function stackLabel(cell, text) {
  const label = append(cell, 'span', 'dy-stack-label', text + ' '); label.setAttribute('aria-hidden', 'true');
  return cell;
}
function stackStars(tr, text) {
  stackLabel(append(tr, 'td', 'dy-star-cell'), '神煞').append(text);
}
registerFeature('report', {
  pages: {report: renderReport},
  // A luck direction picked by hand is a choice about one person.
  reset(previous) {reportResult = null; if (previous && !samePerson(previous, currentInput)) reportDraft.dayun_direction_override = '';},
  exports: {report: ['综合报告', () => reportResult]},
});
