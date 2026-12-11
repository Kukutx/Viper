'use strict';
// 反查: four pillars to birth intervals, the import check and the lunar-date inverse.
const MONTH_JIE = ['立春', '惊蛰', '清明', '立夏', '芒种', '小暑', '立秋', '白露', '寒露', '立冬', '大雪', '小寒'];
const HOUR_SPANS = ['23–01', '01–03', '03–05', '05–07', '07–09', '09–11', '11–13', '13–15', '15–17', '17–19', '19–21', '21–23'];
const monthPillars = year => [...'寅卯辰巳午未申酉戌亥子丑'].map((b, k) => STEM_ORDER[(2 + 2 * (STEM_ORDER.indexOf(year[0]) % 5) + k) % 10] + b);
const hourPillars = day => [...BRANCH_ORDER].map((b, k) => STEM_ORDER[(2 * (STEM_ORDER.indexOf(day[0]) % 5) + k) % 10] + b);
// The sixty pairs in their six decades (甲子旬 …), so a long list is easier to scan.
function jiaziOptions(select) {
  for (let x = 0; x < 60; x += 10) {
    const group = append(select, 'optgroup'); group.label = JIAZI[x] + '旬';
    JIAZI.slice(x, x + 10).forEach(text => {const op = append(group, 'option', null, text); op.value = text;});
  }
}
function pillarGlyph(parent, text) {
  const glyph = append(parent, 'b', 'ps-glyph'); glyph.dataset.noI18n = '';
  append(glyph, 'span', stemClass(text[0]), text[0]); append(glyph, 'span', branchClass(text[1]), text[1]);
  return glyph;
}
// Whole years of age on a date, for a birth at the start of a match (null when the match is still to come).
function ageOn(birth, today) {
  if (birth > today) return null;
  const [by, bm, bd] = birth.split('-').map(Number), [ty, tm, td] = today.split('-').map(Number);
  return ty - by - (tm < bm || (tm === bm && td < bd) ? 1 : 0);
}
// A match is cast under the time zone and time basis the search used, even if the form was changed since.
function restoreSearchBasis(r) {
  const zone = $('#timezone'), mode = $('#time_mode'), longitude = r.rules.longitude_east_degrees;
  const changed = zone.value !== r.timezone || mode.value !== r.rules.time_mode || (longitude != null && Number($('#longitude').value) !== longitude);
  if (!changed) return;
  ensureZone(zone, r.timezone);
  zone.value = r.timezone; mode.value = r.rules.time_mode;
  if (longitude != null) $('#longitude').value = String(longitude);
  $('#birth_city').value = '';
  updateGeoControls();
}
const pillarSlot = requestSlot();
function renderPillarSearch() {
  title(result, '四柱反查出生时间', '给出四柱，列出 1901–2099 年间所有对得上的出生时段');
  append(result, 'p', 'info-inline', '时区、时制和经度沿用出生资料；边界用和排盘相同的计算逐秒校准。');
  // Pillars filled in from the chart follow a newly cast chart until they are changed by hand.
  const p = current ? current.bazi.pillars : null;
  const chartKey = p ? [p.year.text, p.month.text, p.day.text, currentHourUnknown ? '' : p.hour.text].join(' ') : '';
  if (!pillarDraft || (pillarDraft.fromChart !== undefined && pillarDraft.fromChart !== chartKey)) {
    pillarDraft = {year: p ? p.year.text : JIAZI[0], month: p ? p.month.text : JIAZI[2], day: p ? p.day.text : JIAZI[0],
      hour: p && !currentHourUnknown ? p.hour.text : '', start_year: 1901, end_year: 2099, late_zi_day_rollover: readInput().late_zi_day_rollover,
      fromChart: chartKey};
  }
  const builder = append(result, 'div', 'ps-builder');
  const pickers = {}, previews = {};
  const column = (key, label) => {
    const col = append(builder, 'div', 'ps-col');
    const select = append(append(col, 'label', 'ps-label', label), 'select'); select.id = 'pillar-' + key;
    pickers[key] = select;
    previews[key] = append(col, 'div', 'ps-preview');
    select.setAttribute('aria-describedby', 'pillar-' + key + '-hint');
    return select;
  };
  jiaziOptions(column('year', '年柱'));
  column('month', '月柱');
  jiaziOptions(column('day', '日柱'));
  column('hour', '时柱（可不选）');
  // The month list follows the year stem and the hour list the day stem; a branch already chosen is kept.
  const fill = (select, pillars, keep, blank) => {
    const branch = keep ? keep[1] : null;
    select.replaceChildren();
    if (blank) {const op = append(select, 'option', null, '不限'); op.value = '';}
    pillars.forEach(text => {const op = append(select, 'option', null, text); op.value = text;});
    select.value = keep === '' && blank ? '' : (pillars.find(p => p[1] === branch) || pillars[0]);
  };
  // The large glyph repeats the picked value, so only the line saying where the pillar changes is read out.
  const preview = key => {
    const box = previews[key], value = pickers[key].value;
    box.replaceChildren();
    let hint;
    if (!value) hint = append(box, 'span', 'ps-any', '不限');
    else {
      pillarGlyph(box, value).setAttribute('aria-hidden', 'true');
      if (key === 'month') {
        const k = '寅卯辰巳午未申酉戌亥子丑'.indexOf(value[1]);
        hint = append(box, 'small', null, termText(MONTH_JIE[k], true) + ' – ' + termText(MONTH_JIE[(k + 1) % 12], true));
        hint.dataset.noI18n = '';
      }
      // Under the 00:00 day change the 子 hour of a day is its first and its last hour, not one span from the evening before.
      if (key === 'hour') hint = append(box, 'small', null, value[1] === '子' && !(pickers.late && pickers.late.checked) ? '00–01 · 23–24' : HOUR_SPANS[BRANCH_ORDER.indexOf(value[1])]);
      if (key === 'year') hint = append(box, 'small', null, '立春换年');
      if (key === 'day') hint = append(box, 'small', null, pickers.late && pickers.late.checked ? '23:00 换日' : '00:00 换日');
    }
    hint.id = 'pillar-' + key + '-hint';
  };
  pickers.year.value = pillarDraft.year; pickers.day.value = pillarDraft.day;
  fill(pickers.month, monthPillars(pillarDraft.year), pillarDraft.month, false);
  fill(pickers.hour, hourPillars(pillarDraft.day), pillarDraft.hour, true);
  pickers.year.addEventListener('change', () => {fill(pickers.month, monthPillars(pickers.year.value), pickers.month.value, false); preview('year'); preview('month');});
  pickers.day.addEventListener('change', () => {fill(pickers.hour, hourPillars(pickers.day.value), pickers.hour.value, true); preview('day'); preview('hour');});
  pickers.month.addEventListener('change', () => preview('month'));
  pickers.hour.addEventListener('change', () => preview('hour'));
  // Choices not yet searched survive a re-render (a language switch, another tab and back).
  const keep = () => {
    pillarDraft = {year: pickers.year.value, month: pickers.month.value, day: pickers.day.value, hour: pickers.hour.value,
      start_year: Number(from.value) || pillarDraft.start_year, end_year: Number(to.value) || pillarDraft.end_year, late_zi_day_rollover: late.checked};
  };
  append(result, 'p', 'field-help', '月柱天干由年干定（五虎遁），时柱天干由日干定（五鼠遁），所以月柱、时柱只列能对上的十二个。');
  const options = append(result, 'div', 'inline-control');
  const from = createInput('起始年', 'number', String(pillarDraft.start_year), options); from.id = 'pillar-from'; from.min = '1901'; from.max = '2099';
  const to = createInput('结束年', 'number', String(pillarDraft.end_year), options); to.id = 'pillar-to'; to.min = '1901'; to.max = '2099';
  const lateLine = append(options, 'label', 'check-line');
  const late = append(lateLine, 'input'); late.type = 'checkbox'; late.id = 'pillar-late-zi'; late.checked = pillarDraft.late_zi_day_rollover;
  lateLine.append(' 23:00 换日（早晚子时）');
  pickers.late = late;
  late.addEventListener('change', () => {preview('day'); preview('hour');});
  ['year', 'month', 'day', 'hour'].forEach(preview);
  [pickers.year, pickers.month, pickers.day, pickers.hour, late].forEach(el => el.addEventListener('change', keep));
  [from, to].forEach(el => el.addEventListener('input', keep));
  const actions = append(result, 'div', 'inline-control');
  if (current) {
    const mine = append(actions, 'button', 'tiny-button', '填入当前命盘的四柱'); mine.type = 'button'; mine.id = 'pillar-mine';
    mine.addEventListener('click', () => {pillarDraft = null; pillarResult = null; render();});
  }
  const run = append(actions, 'button', null, '反查'); run.type = 'button'; run.id = 'pillar-search-run';
  const message = append(result, 'p', 'inline-msg');
  run.addEventListener('click', async () => {
    pillarDraft = {year: pickers.year.value, month: pickers.month.value, day: pickers.day.value, hour: pickers.hour.value,
      start_year: Number(from.value), end_year: Number(to.value), late_zi_day_rollover: late.checked};
    const input = readInput();
    const body = {year: pillarDraft.year, month: pillarDraft.month, day: pillarDraft.day, hour: pillarDraft.hour || null,
      timezone: input.timezone, time_mode: input.time_mode, longitude: input.longitude,
      late_zi_day_rollover: pillarDraft.late_zi_day_rollover, start_year: pillarDraft.start_year, end_year: pillarDraft.end_year};
    runSlot(pillarSlot, JSON.stringify(body), signal => postJSON('/api/pillars-to-dates', body, signal), data => {
      pillarResult = data;
      if (active === 'pillar-search') {render(); announce('四柱反查完成：' + pillarResult.count + ' 个时段');}
    }, {button: run, message, busy: '正在逐年反查…', failed: '反查失败：'});
  });
  slotStatus(pillarSlot, run, message, '正在逐年反查…', '反查失败：');
  if (!pillarResult) {emptyPreview(result, run, ['对得上的年份分布', '每个时段的起止、时长与农历', '用这个时间排盘'], ['table'], pillarSlot.pending !== null); return;}
  const r = pillarResult;
  r.impossible_combination.forEach(x => append(result, 'p', 'inline-msg', x));
  meta(result, [`${r.pillars.year} ${r.pillars.month} ${r.pillars.day} ${r.pillars.hour || ''}`.trim(), `${r.count} 个时段`,
    `${r.range.start_year}–${r.range.end_year}`, `换日 ${r.rules.day_boundary}`, r.timezone]);
  if (!r.count && !r.impossible_combination.length) append(result, 'p', 'info-inline', '这段年份里没有对得上的时间。可以放宽年份，或切换换日规则再试。');
  if (r.count) {
    const today = localToday(), span = Math.max(1, r.range.end_year - r.range.start_year + 1);
    const at = date => {const [y, m, d] = date.split('-').map(Number); return Math.min(1, (y - r.range.start_year + ((m - 1) * 30.6 + d) / 366) / span);};
    // The searched years as one axis: the year pillar comes round every sixty years, so matches gather in a few years.
    const axis = append(result, 'div', 'ps-axis'); axis.id = 'pillar-axis';
    axis.setAttribute('role', 'group'); axis.setAttribute('aria-label', '对得上的年份');
    const track = append(axis, 'div', 'ps-track');
    const thisYear = Number(today.slice(0, 4));
    if (thisYear >= r.range.start_year && thisYear <= r.range.end_year) {
      const now = append(track, 'span', 'ps-now'); now.style.left = 100 * at(today) + '%';
      now.setAttribute('aria-hidden', 'true');
      append(now, 'small', null, '今天');
    }
    const years = new Map();
    r.matches.forEach((m, i) => {const y = m.start.slice(0, 4); if (!years.has(y)) years.set(y, []); years.get(y).push(i);});
    years.forEach((list, y) => {
      // A mark at either end of the range is pinned inside the axis instead of centred on its year.
      const left = 100 * at(r.matches[list[0]].start.slice(0, 10));
      const mark = append(track, 'a', 'ps-mark' + (left < 6 ? ' is-first' : left > 94 ? ' is-last' : '')); mark.href = '#pillar-match-' + list[0];
      mark.style.left = left + '%';
      texts(mark, y); if (list.length > 1) append(mark, 'small', null, '×' + list.length);
      mark.dataset.noI18n = '';
      mark.setAttribute('aria-label', y + ' · ' + (list.length === 1 ? calT('1 个时段') : list.length + ' ' + calT('个时段')));
    });
    const ends = append(axis, 'div', 'ps-ends');
    append(ends, 'span', null, String(r.range.start_year)); append(ends, 'span', null, String(r.range.end_year));
    append(result, 'p', 'field-help', '每个时段含起点、不含止点；止点那一刻已换成别的柱。');
    const list = append(result, 'ol', 'ps-cards'); list.id = 'pillar-matches';
    r.matches.forEach((m, i) => {
      const card = append(list, 'li', 'ps-card'); card.id = 'pillar-match-' + i; card.tabIndex = -1;
      const head = append(card, 'div', 'ps-card-head');
      texts(append(head, 'span', 'ps-index'), i + 1);
      const day = m.start.slice(0, 10), endDay = m.end_exclusive.slice(0, 10);
      append(head, 'b', 'ps-date', day).id = 'pillar-date-' + i;
      append(head, 'span', 'ps-weekday', WEEKDAYS.full[weekdayIndex(day)]);
      const age = ageOn(day, today);
      if (age === null) append(head, 'span', 'ps-age is-future', '未来日期');
      else texts(append(head, 'span', 'ps-age'), age, ' ', '周岁');
      // Start and end each keep their own UTC offset when a daylight-saving switch falls between them, and the
      // line breaks at the dash rather than running out of the card when the end is on another date.
      const when = append(card, 'p', 'ps-when'); when.id = 'pillar-when-' + i;
      const span = append(when, 'span', 'ps-span');
      const startZone = m.start.slice(19), endZone = m.end_exclusive.slice(19);
      append(span, 'span', 'ps-from', m.start.slice(11, 19));
      if (startZone !== endZone) {span.append(' '); append(span, 'small', 'ps-zone', 'UTC' + startZone);}
      span.append(' – ');
      append(span, 'span', 'ps-to', endDay === day ? m.end_exclusive.slice(11, 19) : m.end_exclusive.slice(0, 19).replace('T', ' '));
      span.append(' '); append(span, 'small', 'ps-zone', 'UTC' + endZone);
      when.dataset.noI18n = '';
      const facts = append(card, 'div', 'ps-facts');
      const fact = (label, ...parts) => texts(append(append(facts, 'p'), 'span', 'muted', label).parentElement, ' ', ...parts);
      durationText(fact('时长'), m.duration_minutes);
      const lunar = append(fact('农历'), 'span', null, yearPillarOf(m.lunar_date.year) + ' · ' + lunarDateText(m.lunar_date));
      lunar.dataset.noI18n = '';
      if (m.effective_start) fact(r.rules.time_mode === 'apparent_solar' ? '真太阳时' : '平太阳时', m.effective_start.slice(0, 19).replace('T', ' '));
      if (!m.suggested_local) {append(card, 'p', 'field-help', '整段落在夏令时重复或跳过的钟点，请手动填写'); return;}
      const use = append(card, 'button', 'tiny-button', '用这个时间排盘'); use.type = 'button'; use.id = 'pillar-use-' + i;
      use.setAttribute('aria-describedby', 'pillar-date-' + i + ' pillar-when-' + i);
      use.addEventListener('click', () => {
        // The search's own time zone and time basis go back with the time, in case the form changed since.
        $('#birth_datetime').value = m.suggested_local; $('#late_zi_day_rollover').checked = r.rules.day_boundary === '23:00';
        restoreSearchBasis(r);
        $('#hour_unknown').checked = !r.pillars.hour; updateHourUnknown(); updateStaleBirthNotice();
        activateTab(tabs.find(t => t.dataset.tab === 'bazi'));
        form.requestSubmit();
      });
    });
    axis.addEventListener('click', e => {
      const mark = e.target.closest('.ps-mark'); if (!mark) return;
      e.preventDefault(); const card = $(mark.getAttribute('href')); card.scrollIntoView({block: 'nearest'}); card.focus({preventScroll: true});
    });
    if (r.truncated) note(result, '结果较多，只列出前 40 个时段。', true);
  }
  r.limitations.forEach(x => note(result, x));
}

// Paste a chart from other software and compare it with XuanShu field by field.
let importDraft = '', importResult = null;
// What the last check was run on: the birth sent (applied back with a chosen hour) and whether the hour was a placeholder.
let importBirth = null, importHourUnknown = false, importHourPick = null, importRecheck = false, importFocusAfter = false;
const importSlot = requestSlot();
// The birth data was edited after the check: its results, and the rule or hour it offers, belong to the old data.
function importStale(fingerprint = JSON.stringify(readInput())) {return !!importResult && !!importBirth && fingerprint !== JSON.stringify(importBirth);}
function renderImportCheck() {
  title(result, '外部命盘导入核对', '粘贴其他软件排出的命盘，逐项比对，并找出对方用的规则');
  append(result, 'p', 'info-inline', '按出生资料里的信息排出玄枢的盘再比较。粘贴的内容只用于本次核对，服务器不保存。');
  append(result, 'p', 'field-help', '支持简体或繁体的命盘文字；没识别到的部分会略过。');
  const area = append(result, 'textarea', 'import-text'); area.id = 'import-text'; area.rows = 8; area.maxLength = 6000;
  area.setAttribute('data-no-i18n', '');  // the example shows the Chinese formats the parser reads
  area.placeholder = '例如：\n乾造 庚辰 甲申 丙午 庚寅\n命宫在午，身宫在官禄，木三局，命主破军，身主文昌\n官禄宫：廉贞利 天府庙\n太阳化禄 武曲化权 太阴化科 天同化忌';
  area.value = importDraft;
  area.addEventListener('input', () => {importDraft = area.value;});
  const actions = append(result, 'div', 'inline-control');
  const run = append(actions, 'button', null, '核对'); run.type = 'button'; run.id = 'import-check-run';
  const message = append(result, 'p', 'inline-msg');
  run.addEventListener('click', async () => {
    if (!area.value.trim()) {message.textContent = '先粘贴命盘文字。'; return;}
    const birth = readInput(), hourUnknown = $('#hour_unknown').checked, body = {birth, text: area.value};
    runSlot(importSlot, JSON.stringify(body), signal => postJSON('/api/chart-import-check', body, signal), data => {
      importResult = data; importBirth = birth; importHourUnknown = hourUnknown; importHourPick = null; render();
      announce(`核对完成：${importResult.summary.matched} 项一致，${importResult.summary.mismatched} 项不同`);
      // After a rule or an hour was applied the button pressed is gone; the new result takes the focus.
      if (importFocusAfter) {
        importFocusAfter = false;
        const target = document.getElementById('import-verdict') || document.querySelector('#import-hours .is-picked') || document.getElementById('import-check-run');
        if (target) target.focus();
      }
    }, {button: run, message, busy: '正在比对…', failed: '核对失败：'});
  });
  slotStatus(importSlot, run, message, '正在比对…', '核对失败：');
  // After a rule or an hour is applied, the check runs again on the new chart by itself.
  if (importRecheck && !importResult && importDraft.trim() && current && JSON.stringify(readInput()) === JSON.stringify(currentInput)) {
    importRecheck = false;
    setTimeout(() => {if (active === 'import-check' && !run.disabled) run.click();});
  }
  if (!importResult) {emptyPreview(result, run, ['逐项比对', '能让两边一致的规则', '对得上的出生时辰'], ['table'], importSlot.pending !== null); return;}
  const r = importResult;
  if (!r.recognized_count) {
    append(result, 'p', 'inline-msg', '没有识别到可以比对的字段。支持的写法：');
    const list = append(result, 'ul', 'plain-list'); r.accepted_formats.forEach(x => append(list, 'li', null, x));
    return;
  }
  meta(result, [`已识别字段 ${r.recognized_count}`, `一致 ${r.summary.matched}`, `不同 ${r.summary.mismatched}`]);
  const stale = append(result, 'p', 'info-inline', '出生资料在这次核对之后改过：下面的结果对应改动前的资料，请重新核对。');
  stale.id = 'import-stale'; stale.hidden = !importStale();
  if (r.reproducing_variants.length) {
    const box = append(result, 'div', 'import-verdict ok'); box.id = 'import-verdict'; box.tabIndex = -1;
    append(box, 'b', null, '改用下面的规则后，粘贴的命盘与玄枢完全一致：');
    if (r.fields.some(f => !f.match && f.key.startsWith('ziwei.brightness'))) append(box, 'small', 'muted', '星曜亮度的差异来自亮度表，不计入。');
    r.variants.filter(v => !v.mismatched).slice(0, 3).forEach((v, i) => {
      const line = append(box, 'div', 'import-variant');
      append(line, 'span', null, v.label);
      // A different reading of the birth time itself (daylight saving) is not applied automatically.
      const base = readInput();
      if (v.settings.birth_datetime !== base.birth_datetime || (v.settings.timezone || 'Asia/Shanghai') !== base.timezone) {
        append(line, 'small', 'muted', '需手动改时间'); return;
      }
      const apply = append(line, 'button', 'tiny-button', '套用到出生资料'); apply.type = 'button'; apply.id = 'import-apply-' + i;
      apply.addEventListener('click', () => {
        if (importStale()) {render(); return;}
        setInput(v.settings); importResult = null; importRecheck = true; importFocusAfter = true; form.requestSubmit(); setFeedback('已套用：' + v.label);
      });
    });
  } else if (!r.summary.mismatched) {
    const box = append(result, 'div', 'import-verdict ok', '识别到的字段全部一致。'); box.id = 'import-verdict'; box.tabIndex = -1;
  }
  if (r.hour_alternatives && r.hour_alternatives.length) renderImportHours(r);
  const table = append(append(result, 'div', 'table-wrap'), 'table', 'data-table import-table');
  const head = append(append(table, 'thead'), 'tr');
  ['项目', '粘贴的命盘', '玄枢', '结果'].forEach(x => append(head, 'th', null, x));
  const body = append(table, 'tbody');
  r.fields.forEach(f => {
    const tr = append(body, 'tr', f.match ? null : 'mismatch');
    append(tr, 'td', null, f.label); append(tr, 'td', null, f.theirs); append(tr, 'td', null, f.ours || '—');
    append(tr, 'td', 'import-result ' + (f.match ? 'same' : 'diff'), f.match ? '✓ 一致' : '✗ 不同');
  });
  if (r.possible_causes.length) {
    append(result, 'h4', 'subheading', '可能的原因');
    const list = append(result, 'ul', 'plain-list'); r.possible_causes.forEach(x => append(list, 'li', null, x));
  }
  const near = r.variants.filter(v => v.mismatched).slice(0, 4);
  if (near.length && !r.reproducing_variants.length) {
    append(result, 'h4', 'subheading', '换成其他规则后仍不一致的项目');
    const t2 = append(append(result, 'div', 'table-wrap'), 'table', 'data-table');
    const h2 = append(append(t2, 'thead'), 'tr'); ['规则', '仍不一致'].forEach(x => append(h2, 'th', null, x));
    const b2 = append(t2, 'tbody');
    near.forEach(v => {const tr = append(b2, 'tr'); append(tr, 'td', null, v.label); enumList(append(tr, 'td'), v.mismatched_fields);});
  }
  r.limitations.forEach(x => note(result, x));
}
// The same day recomputed once per double hour: a row of hours with how many recognized fields still differ.
const HOUR_SLOT_LABELS = ['早子', ...'丑寅卯辰巳午未申酉戌亥', '晚子'];  // the server's day-hour labels, in the order of LUNAR_HOURS
const hourSlotName = h => {const i = HOUR_SLOT_LABELS.indexOf(h.label); return i < 0 ? h.label : LUNAR_HOURS[i + 1][1].split(' ')[0];};
function renderImportHours(r) {
  const hours = r.hour_alternatives, best = Math.min(...hours.map(h => h.mismatched));
  const nameOf = hourSlotName;
  const mode = importBirth ? importBirth.time_mode : 'clock', solar = mode === 'mean_solar' || mode === 'apparent_solar';
  append(result, 'h4', 'subheading', '换个时辰对照');
  const help = append(result, 'p', 'field-help', '同一天、沿用当前规则，把出生时间换到每个时辰的中间各算一遍（出生时间所在的时辰用出生时间本身），看粘贴的命盘和哪个时辰对得上。格子里的数字是仍不一致的项数，星曜亮度不计。');
  if (solar) help.append(' ', '格子里写的是钟表时间，按所选太阳时换算后落在该时辰里。');
  const matching = hours.filter(h => !h.mismatched), closest = matching.length ? [] : hours.filter(h => h.mismatched === best);
  const verdict = append(result, 'p', 'ic-verdict' + (matching.length ? ' is-ok' : ''));
  if (matching.length) {texts(verdict, '对得上的时辰：'); enumList(verdict, matching.map(nameOf));}
  else {
    texts(verdict, '没有哪个时辰能让识别到的字段全部一致。', ' ', '最接近：');
    enumList(verdict, closest.map(nameOf)); texts(verdict, ' · ', String(best), ' 项不同');
  }
  if (r.missing_hours && r.missing_hours.length) {
    const gone = append(result, 'p', 'field-help ic-missing');
    texts(gone, '这天的夏令时切换跳过或重复了一段钟表时间，没有能唯一确定的出生时间落在这些时辰里，未列出：');
    enumList(gone, r.missing_hours.map(label => nameOf({label})));
  }
  if (!hours.some(h => h.label === importHourPick)) importHourPick = (matching[0] || closest[0]).label;
  const strip = append(result, 'div', 'ic-hours'); strip.id = 'import-hours';
  strip.setAttribute('role', 'group'); strip.setAttribute('aria-label', '各时辰的对照结果');
  const detail = elt('div', 'ic-detail'); detail.id = 'import-hour-detail';
  const baseDate = importBirth ? importBirth.birth_datetime.slice(0, 10) : '';
  const clockOf = h => (h.birth_datetime.slice(0, 10) === baseDate ? '' : h.birth_datetime.slice(5, 10).replace('-', '/') + ' ') + h.birth_datetime.slice(11, 16);
  const cells = hours.map((h, i) => {
    const near = closest.includes(h);
    const cell = append(strip, 'button', 'ic-hour' + (!h.mismatched ? ' is-match' : near ? ' is-best' : '') + (h.current ? ' is-current' : ''));
    cell.type = 'button'; cell.id = 'import-hour-' + i;
    append(cell, 'span', 'ic-name', nameOf(h));
    const gz = append(cell, 'b', 'ic-gz'); gz.dataset.noI18n = '';
    append(gz, 'span', stemClass(h.hour_pillar[0]), h.hour_pillar[0]); append(gz, 'span', branchClass(h.hour_pillar[1]), h.hour_pillar[1]);
    append(cell, 'small', 'ic-clock', clockOf(h));
    const count = append(cell, 'small', 'ic-count');
    if (h.mismatched) texts(count, String(h.mismatched), ' 项不同'); else count.textContent = '全部一致';
    if (near) append(cell, 'small', 'ic-tag ic-near', '最接近');
    if (h.current) append(cell, 'small', 'ic-tag', importHourUnknown ? '占位时间' : '当前时间');
    cell.addEventListener('click', () => {importHourPick = h.label; pick();});
    return cell;
  });
  function pick() {
    const h = hours.find(x => x.label === importHourPick);
    cells.forEach((cell, i) => {const on = hours[i] === h; cell.classList.toggle('is-picked', on); cell.setAttribute('aria-pressed', String(on));});
    detail.replaceChildren();
    const head = append(detail, 'p', 'ic-detail-head');
    append(head, 'b', null, nameOf(h));
    texts(append(head, 'span'), solar ? '钟表时间' : '出生时间', ' ', h.birth_datetime.replace('T', ' '));
    if (solar && h.effective_reading) texts(append(head, 'span'), mode === 'mean_solar' ? '平太阳时' : '真太阳时', ' ', h.effective_reading.slice(11, 16));
    const pillars = append(head, 'span'); texts(pillars, '时柱', ' ');
    const hp = append(pillars, 'b'); hp.dataset.noI18n = ''; hp.textContent = h.hour_pillar;
    texts(pillars, ' · ', '日柱', ' '); const dp = append(pillars, 'b'); dp.dataset.noI18n = ''; dp.textContent = h.day_pillar;
    if (h.mismatched) {const diff = append(detail, 'p', 'ic-detail-diff'); texts(diff, '仍不一致：'); enumList(diff, h.mismatched_fields);}
    else append(detail, 'p', 'ic-detail-ok', '识别到的字段全部一致（星曜亮度不计）。');
    if (h.current && !importHourUnknown) return;
    const use = append(detail, 'button', 'tiny-button', '用这个时间排盘'); use.type = 'button'; use.id = 'import-hour-use';
    use.addEventListener('click', () => {
      if (importStale()) {render(); return;}
      setInput({...importBirth, birth_datetime: h.birth_datetime});
      $('#hour_unknown').checked = false; updateHourUnknown(); updateBirthSummary(); updateStaleBirthNotice();
      importResult = null; importRecheck = true; importFocusAfter = true; form.requestSubmit();
      setFeedback('已改用对照里选的时辰排盘，并重新核对。');
    });
  }
  pick();
  // Filled before it is shown, so only later picks are read out, not the first one alongside the check result.
  result.append(detail); detail.setAttribute('aria-live', 'polite');
}
// Lunar to Gregorian: the date found is picked on the month calendar above.
function renderLunarInverseSection() {
  append(result, 'h4', 'subheading', '农历 → 公历反查（支持闰月）');
  // Until the person edits it, the default year is this lunar year as the calendar engine gives it.
  ensureTodayLunarYear();
  if (!lunarInverseDraft || (lunarInverseDraft.guessed && todayLunarYear !== null)) {
    lunarInverseDraft = {lunar_year: defaultLunarYear(), lunar_month: 1, lunar_day: 1, is_leap_month: false, guessed: todayLunarYear === null};
  }
  const row = append(result, 'div', 'inline-control lunar-inverse');
  const y = createInput('农历年份', 'number', String(lunarInverseDraft.lunar_year), row); y.min = '1901'; y.max = '2099'; y.id = 'lunar-inverse-year';
  const m = append(append(row, 'label', null, '农历月份'), 'select'); m.id = 'lunar-inverse-month';
  fillSelect(m, LUNAR_MONTHS.map((name, i) => [String(i + 1), name])); m.value = String(lunarInverseDraft.lunar_month);
  const d = append(append(row, 'label', null, '农历日期'), 'select'); d.id = 'lunar-inverse-day';
  fillSelect(d, LUNAR_DAYS.map((name, i) => [String(i + 1), name])); d.value = String(lunarInverseDraft.lunar_day);
  const check = append(row, 'label', 'check-line');
  const leap = append(check, 'input'); leap.type = 'checkbox'; leap.id = 'lunar-inverse-leap'; leap.checked = lunarInverseDraft.is_leap_month;
  check.append(' 闰月');
  const go = append(row, 'button', null, '换算公历'); go.type = 'button'; go.id = 'lunar-inverse-run';
  const error = append(result, 'p', 'inline-msg', lunarInverseError);
  // Kept as typed, so a month calendar that finishes loading meanwhile does not reset the fields.
  const keep = () => {lunarInverseDraft = {lunar_year: Number(y.value) || lunarInverseDraft.lunar_year, lunar_month: Number(m.value), lunar_day: Number(d.value), is_leap_month: leap.checked};};
  [y, m, d, leap].forEach(control => control.addEventListener(control === y ? 'input' : 'change', keep));
  go.addEventListener('click', async () => {
    keep(); lunarInverseDraft.lunar_year = Number(y.value);
    go.disabled = true; error.textContent = ''; lunarInverseError = '';
    try {lunarInverseResult = await postJSON('/api/lunar-to-gregorian', lunarInverseDraft); showCalendarDay(lunarInverseResult.gregorian_date);}
    catch (e) {lunarInverseResult = null; lunarInverseError = '换算失败：' + e.message; render();}
    finally {go.disabled = false;}
  });
  if (!lunarInverseResult) return;
  const found = lunarInverseResult.gregorian_date, lunar = lunarInverseResult.lunar_date;
  const box = append(result, 'div', 'feature-note lunar-inverse-result'); box.id = 'lunar-inverse-result';
  texts(box, '农历', ' ');
  append(box, 'span', null, yearPillarOf(lunar.year) + ' · ' + lunarDateText(lunar)).dataset.noI18n = '';
  box.append(' → ');
  texts(box, '公历', ' ' + found + ' ', WEEKDAYS.full[weekdayIndex(found)]);
  if (calendarSelected === found) {
    box.append(' ');
    const show = append(box, 'button', 'tiny-button', '在月历中查看'); show.type = 'button'; show.id = 'lunar-inverse-show';
    show.addEventListener('click', () => {const day = $('#calendar-day-' + found); if (day) {day.focus(); day.scrollIntoView({block: 'center'});}});
  }
}
registerFeature('pillar-search', {pages: {'pillar-search': renderPillarSearch}, exports: {pillar_search: ['四柱反查', () => pillarResult]}});
registerFeature('import-check', {
  pages: {'import-check': renderImportCheck},
  // A pasted-chart check belongs to the chart it ran on, unless this cast is the one its rule or hour asked for.
  reset() {if (!importRecheck) {importResult = null; importBirth = null; importHourPick = null; importFocusAfter = false; importSlot.reset();}},
  exports: {chart_import_check: ['命盘导入核对', () => importResult]},
});
