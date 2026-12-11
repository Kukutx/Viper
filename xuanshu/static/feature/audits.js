'use strict';
// 核验: annual view, birth-time window, true solar time, chart quality and the deep review.
let annualFocus = null;  // the control to focus again once the year asked for has drawn
// A badge on this page reads by its full name: the glyph alone says 忌 or 年禄 to a screen reader.
// Where the name is written out beside the badge, the glyph is only drawn.
function quietBadge(parent, type, year) {
  const badge = huaBadge(parent, type, year ? 'year' : undefined);
  tip(badge, (year ? '该年' : '生年') + type); badge.setAttribute('aria-hidden', 'true');
  return badge;
}
function annualBadge(parent, type, year) {
  const badge = quietBadge(parent, type, year);
  append(parent, 'span', 'visually-hidden', badge.getAttribute('data-tip'));
  return badge;
}
function renderAnnual() {
  title(result, '指定农历年干四化', '与本命四化分开显示 · 仅为星曜位置叠加');
  if (!current) {append(result, 'p', 'info-inline', '请先生成出生盘。'); return;}
  ensureTodayLunarYear();
  const row = append(result, 'div', 'inline-control ay-control');
  const prev = withIcon(append(row, 'button', 'tiny-button', '前一年'), 'chevron-left', true); prev.type = 'button'; prev.id = 'annual-prev';
  const year = createInput('目标农历纪年（1901–2099）', 'number', String(annualDraft ?? defaultLunarYear()), row);
  year.min = '1901'; year.max = '2099'; year.id = 'annual-year'; keepTyped(year);
  const next = withIcon(append(row, 'button', 'tiny-button', '后一年'), 'chevron-right'); next.type = 'button'; next.id = 'annual-next';
  const button = append(row, 'button', null, '查询年干四化'); button.type = 'button'; button.id = 'annual-run';
  const nowYear = todayLunarYear;
  let now = null;
  if (nowYear !== null && annualResult && annualResult.lunar_year !== nowYear) {
    now = append(row, 'button', 'tiny-button', '回到今年'); now.type = 'button'; now.id = 'annual-now';
  }
  const error = append(result, 'p', 'inline-msg'); error.setAttribute('role', 'alert');
  const typed = () => {const y = numericEntry(year); return Number.isInteger(y) && y >= 1901 && y <= 2099 ? y : null;};
  // A year typed outside 1901–2099 is refused by the arrows too, rather than stepping from the year shown.
  const step = delta => year.value.trim() !== '' && typed() === null ? null : base() + delta;
  const base = () => typed() ?? (annualResult ? annualResult.lunar_year : defaultLunarYear());
  const edges = () => {prev.disabled = base() <= 1901; next.disabled = base() >= 2099;};
  edges(); year.addEventListener('input', edges);
  const run = async (y, focusId) => {
    if (y === null) {error.textContent = '农历纪年须是 1901–2099 之间的整数。'; return;}
    annualDraft = y; year.value = String(y); delete typedValues[year.id]; error.textContent = '';
    [prev, next, button, now].forEach(b => {if (b) b.disabled = true;});
    try {
      // The chart shown, not the form: the board below is drawn from it.
      const data = await postForChart('/api/annual', {birth: currentInput, lunar_year: y});
      // A reply that lands after the reader moved on to another page or control draws quietly and takes no focus.
      if (data !== STALE) {
        annualResult = data;
        if (active === 'annual') {
          const at = document.activeElement;
          annualFocus = focusId && (!at || at === document.body || result.contains(at)) ? focusId : null;
          render(); announce(data.lunar_year + ' ' + data.year_pillar);
        }
      }
    }
    catch (e) {if (error.isConnected) error.textContent = '查询失败：' + e.message; else if (active === 'annual') render();}
    finally {if (prev.isConnected) {button.disabled = false; if (now) now.disabled = false; edges();}}
  };
  // Opened again while a run is out: the controls stay as the run left them.
  const busy = chartSlotStatus('/api/annual', button, error, '正在查询…', '查询失败：');
  if (busy) [prev, next, now].forEach(b => {if (b) b.disabled = true;});
  // The automatic run on opening presses this button from script, and leaves the keyboard where it was.
  button.addEventListener('click', e => run(typed(), e.isTrusted ? 'annual-run' : null));
  year.addEventListener('keydown', e => {if (e.key === 'Enter') {e.preventDefault(); run(typed(), 'annual-year');}});
  prev.addEventListener('click', () => run(step(-1), 'annual-prev'));
  next.addEventListener('click', () => run(step(1), 'annual-next'));
  if (now) now.addEventListener('click', () => run(nowYear, 'annual-year'));
  if (annualFocus) {
    const target = $('#' + annualFocus); annualFocus = null;
    (target && !target.disabled ? target : year).focus();
  }
  if (!annualResult) {append(result, 'p', 'info-inline', '选择目标农历年，查看其干四化在本命盘星曜中的位置。'); if (busy) loadingGhost(result, 'cards', 'table'); return;}
  const a = annualResult, z = current.ziwei;
  // Near the lunar new year an unknown hour can change the birth-year stem, so the birth-year four are left out.
  const natalOpen = currentHourUnknown && lunarYearOpen(current.bazi, z);
  const head = append(result, 'div', 'ay-head');
  const gz = append(head, 'b', 'ay-gz'); gz.dataset.noI18n = '';
  append(gz, 'span', stemClass(a.year_pillar[0]), a.year_pillar[0]); append(gz, 'span', branchClass(a.year_pillar[1]), a.year_pillar[1]);
  const facts = append(head, 'dl', 'ay-facts');
  const fact = (label, ...parts) => {const box = append(facts, 'div'); append(box, 'dt', null, label); return texts(append(box, 'dd'), ...parts);};
  const yearFact = fact('农历纪年', a.lunar_year);
  if (a.lunar_year === nowYear) {yearFact.append(' '); append(yearFact, 'small', 'ay-now', '今年'); yearFact.setAttribute('aria-current', 'date');}
  const span = a.gregorian_span;
  if (span.end) fact('公历起止', span.start, ' – ', span.end); else fact('公历起始', span.start);
  const branch = fact('年支', a.year_pillar[1]); branch.dataset.noI18n = '';
  fact('年支所在本命宫', a.year_branch_palace);
  append(head, 'span', 'ay-school', a.school);
  const cards = append(result, 'div', 'transform-grid ay-cards');
  a.transformations.forEach(t => {
    const box = append(cards, 'div', 'transform-card ay-card hua-card-' + (HUA_CLASS[t.type] || 'lu'));
    const type = append(box, 'div', 'transform-type'); quietBadge(type, t.type, true); type.append(' ' + t.type);
    append(box, 'div', 'transform-star', t.star);
    append(box, 'div', 'transform-palace', t.natal_palace + ' · ' + t.natal_branch);
    if (t.natal_type && !natalOpen) {
      const same = append(box, 'div', 'ay-natal');
      quietBadge(same, t.natal_type, false); same.append(' '); texts(same, '本命', ' ', t.natal_type);
    }
  });
  // The natal board in miniature: main stars plus any star carrying a transformation, birth-year badges filled and
  // this year's outlined, so the two sets read apart by shape and text.
  const yearHua = new Map(), natalHua = new Map();
  a.transformations.forEach(t => yearHua.set(t.star, t.type));
  if (!natalOpen) a.natal_transformations.forEach(t => natalHua.set(t.star, t.type));
  append(result, 'h4', 'subheading', '本命十二宫上的四化');
  const board = append(result, 'ul', 'ay-board'); board.id = 'annual-board';
  board.setAttribute('role', 'list');  // list-style:none drops the list role in Safari
  board.setAttribute('aria-label', '本命十二宫上的生年四化与该年四化');
  z.palaces.forEach((p, index) => {
    const hits = a.transformations.filter(t => t.natal_palace === p.name);
    const cell = append(board, 'li', 'ay-cell' + (hits.length ? ' has-year' : '') + (p.name === a.year_branch_palace ? ' is-branch' : ''));
    cell.style.gridRow = String(ZIWEI_CELLS[index][0]); cell.style.gridColumn = String(ZIWEI_CELLS[index][1]);
    const top = append(cell, 'div', 'ay-cell-head');
    append(top, 'b', null, p.name.replace('宫', ''));
    // A palace's stem follows the birth-year stem alone, so only an unsettled birth year hides it.
    if (!natalOpen) {const at = append(top, 'small', null, p.stem + p.branch); at.dataset.noI18n = '';}
    const stars = append(cell, 'div', 'ay-stars');
    const shown = [...p.main_stars, ...p.auxiliary_stars.filter(star => yearHua.has(star) || natalHua.has(star))];
    if (!shown.length) append(stars, 'span', 'ay-empty', '—');
    shown.forEach(star => {
      const holder = append(stars, 'span', 'ay-star' + (yearHua.has(star) ? ' is-year' : ''), star);
      if (natalHua.has(star)) annualBadge(holder, natalHua.get(star), false);
      if (yearHua.has(star)) annualBadge(holder, yearHua.get(star), true);
    });
    const marks = [p.is_ming && '命', p.is_shen && '身', p.name === a.year_branch_palace && '年支'].filter(Boolean);
    if (marks.length) {const foot = append(cell, 'div', 'ay-marks'); marks.forEach(m => append(foot, 'span', 'palace-mark' + (m === '年支' ? ' layer-mark' : ''), m));}
  });
  const center = append(board, 'li', 'ay-center'); center.setAttribute('aria-hidden', 'true');
  const big = append(center, 'b', 'ay-gz'); big.dataset.noI18n = '';
  append(big, 'span', stemClass(a.year_pillar[0]), a.year_pillar[0]); append(big, 'span', branchClass(a.year_pillar[1]), a.year_pillar[1]);
  append(center, 'small', null, String(a.lunar_year));
  const sum = append(center, 'div', 'ay-center-hua');
  a.transformations.forEach(t => {const item = append(sum, 'span'); quietBadge(item, t.type, true); append(item, 'span', null, t.star);});
  const legend = append(result, 'p', 'field-help ay-legend');
  if (!natalOpen) {const item = append(legend, 'span'); quietBadge(item, '化禄', false); item.append(' '); append(item, 'span', null, '生年四化');}
  const item = append(legend, 'span'); quietBadge(item, '化禄', true); item.append(' '); append(item, 'span', null, '该年四化');
  append(legend, 'span', null, '加框的宫位有该年四化；「年支」是该年地支所在的本命宫。');
  // The same facts as a table, which is also what a screen reader and a printed page lean on.
  const wrap = append(result, 'div', 'table-wrap');
  const table = append(wrap, 'table', 'data-table ay-table'); table.id = 'annual-table';
  append(table, 'caption', 'visually-hidden', '该年四化逐项对照');
  const th = append(append(table, 'thead'), 'tr');
  ['四化', '星曜', '落本命宫', '该宫主星', ...(natalOpen ? [] : ['本命此星'])].forEach(t => {append(th, 'th', null, t).scope = 'col';});
  const tbody = append(table, 'tbody');
  a.transformations.forEach(t => {
    const tr = append(tbody, 'tr');
    const first = append(tr, 'th'); first.scope = 'row'; quietBadge(first, t.type, true); first.append(' '); append(first, 'span', null, t.type);
    append(tr, 'td', 'ay-row-star', t.star);
    stackLabel(append(tr, 'td'), '落本命宫').append(t.natal_palace + ' · ' + t.natal_branch);
    const palace = z.palaces.find(p => p.name === t.natal_palace);
    const mains = stackLabel(append(tr, 'td', 'dy-fit-cell ay-row-mains'), '该宫主星');
    if (palace && palace.main_stars.length) enumList(mains, palace.main_stars); else mains.append('无主星');
    if (!natalOpen) stackLabel(append(tr, 'td', 'ay-row-natal'), '本命此星').append(t.natal_type || '—');
  });
  // Under 6em the main stars wrap a name to a line.
  table.dataset.fitEm = '6';
  stackTable(table);
  const actions = append(result, 'div', 'ay-actions');
  const layer = append(actions, 'button', 'tiny-button', '在紫微盘打开该年流年层'); layer.type = 'button'; layer.id = 'annual-open-year';
  layer.addEventListener('click', () => {
    ziweiLayer = {mode: 'year', decade: null, year: a.lunar_year, date: null};
    activateTab(tabs.find(t => t.dataset.tab === 'ziwei'));
    // The keyboard lands on the palace of the year's branch, the year's own 命宫 on that layer.
    const node = $('#palace-' + z.palaces.findIndex(p => p.name === a.year_branch_palace));
    if (node) node.focus();
    announce('紫微盘已切到 ' + a.lunar_year + ' 年流年层');
  });
  // The year-by-year matrix starts here with the number of years chosen there, cut down so it does not pass 2099,
  // and shows all twelve palaces rather than a palace filter left from before.
  const fits = n => a.lunar_year + n - 1 <= 2099;
  if (fits(3)) {
    const ten = append(actions, 'button', 'tiny-button', '从这一年起看连续年份'); ten.type = 'button'; ten.id = 'annual-timeline';
    ten.addEventListener('click', () => {
      const want = Number(typedValues['timeline-years'] ?? timelineDraft.years) || 10;
      const years = [30, 20, 10, 5, 3].find(n => n <= want && fits(n)) || 3;
      timelineDraft = {start_lunar_year: a.lunar_year, years, focus_palace: ''}; timelineResult = null;
      ['timeline-start', 'timeline-years', 'timeline-focus'].forEach(id => delete typedValues[id]);
      autoOpened.add('timeline');  // run once below, whether or not the page has opened on this chart before
      const tab = tabs.find(t => t.dataset.tab === 'timeline');
      activateTab(tab); tab.focus();
      const go = $('#timeline-run'); if (go) go.click();
    });
  }
  if (natalOpen) append(result, 'p', 'field-help', '命盘时辰不详，出生当天又在农历年的交界：生年天干可能随时辰不同，生年四化暂不列出。');
  if (currentHourUnknown) append(result, 'p', 'field-help', '时辰不详：宫位按 12:00 占位时辰排出，四化星落在哪一宫会随时辰变化。');
  a.limitations.forEach(t => note(result, t));
}
// Sampling around the birth time of the current chart. It is drawn like the boundary map (a line, the changes, a card
// per structure); the exact moment of each change is the boundary map's job, one click away.
function renderBirthWindowSection(){
  const section = append(result, 'section', 'bw-section'); section.id = 'birth-window';
  section.setAttribute('aria-labelledby', 'birth-window-title');
  append(section, 'h3', 'subheading', '出生时间误差采样').id = 'birth-window-title';
  append(section, 'p', 'info-inline', '以出生时间为中心，在前后误差内每隔几分钟排一次盘，列出出现过的不同四柱、命宫、身宫和五行局。两个采样点之间的切换可能漏掉，精确时刻见「生时边界地图」。');
  const row = append(section, 'div', 'inline-control');
  const radius = createInput('前后误差（分钟）', 'number', String(windowDraft.radius), row); radius.id = 'window-radius'; radius.min = '5'; radius.max = '120'; radius.step = '1';
  const spacing = createInput('采样间隔（分钟）', 'number', String(windowDraft.spacing), row); spacing.id = 'window-spacing'; spacing.min = '5'; spacing.max = '60'; spacing.step = '1';
  keepTyped(radius, spacing);
  const go = append(row, 'button', null, '采样计算'); go.type = 'button'; go.id = 'window-run';
  const msg = append(section, 'p', 'inline-msg'); msg.id = 'window-msg'; msg.setAttribute('role', 'alert');
  go.addEventListener('click', async () => {
    const r = Number(radius.value), s = Number(spacing.value);
    [radius, spacing].forEach(el => el.removeAttribute('aria-invalid'));
    const bad = !Number.isInteger(r) || r < 5 || r > 120 ? radius : !Number.isInteger(s) || s < 5 || s > 60 ? spacing : null;
    if (bad) {bad.setAttribute('aria-invalid', 'true'); msg.textContent = calT(bad === radius ? '前后误差需为 5–120 的整数分钟。' : '采样间隔需为 5–60 的整数分钟。'); bad.focus(); return;}
    windowDraft = {radius: r, spacing: s}; go.disabled = true; msg.textContent = '';
    try {
      const data = await postForChart('/api/birth-window', {birth: chartBirth(), uncertainty_minutes: r, sample_every_minutes: s});
      if (data !== STALE) {windowResult = data; render(); const out = $('#window-summary'); if (out) out.focus();}
    } catch (e) {msg.textContent = calT('采样失败：') + e.message;}
    finally {go.disabled = false;}
  });
  if (currentHourUnknown) append(section, 'p', 'field-help', '时辰不详：这里的出生时间 12:00 只是占位，采样结果不代表真实出生时刻前后的变化。');
  if (!windowResult) return;
  const w = windowResult, R = w.uncertainty_minutes, samples = w.samples;
  const birthSample = samples.find(x => x.offset_minutes === 0) || samples[Math.floor(samples.length / 2)];
  const base = w.variants[birthSample.variant_index - 1], day0 = w.center_local.slice(0, 10);
  const clock = iso => (iso.slice(0, 10) !== day0 ? iso.slice(5, 10).replace('-', '/') + ' ' : '') + iso.slice(11, 16);
  const summary = append(section, 'p', 'bw-summary'); summary.id = 'window-summary'; summary.tabIndex = -1;
  texts(summary, '前后 ', R, ' 分钟内间隔 ', w.sample_every_minutes, ' 分钟采样（另含出生时刻与两端），共 ', w.sample_count, ' 个点：');
  if (w.variant_count === 1) texts(summary, '四柱、命宫、身宫和五行局都不变。');
  else texts(summary, '出现 ', w.variant_count, ' 种结构。');
  // Runs of neighbouring samples with the same structure; between two runs the change happened somewhere in the gap.
  const runs = [];
  samples.forEach(x => {const last = runs[runs.length - 1]; if (last && last.v === x.variant_index) last.to = x; else runs.push({v: x.variant_index, from: x, to: x});});
  const at = off => (off + R) / (2 * R) * 100;
  const line = append(section, 'div', 'bt-line bw-line'); line.id = 'window-line';
  const track = append(line, 'div', 'bt-track'); track.setAttribute('aria-hidden', 'true');
  const bands = append(track, 'div', 'bt-bands');
  runs.forEach((run, i) => {
    const left = at(run.from.offset_minutes), width = Math.max(at(run.to.offset_minutes) - left, 1.5);
    const band = append(bands, 'span', 'bt-seg' + (run.v % 2 ? '' : ' is-alt') + (run.v === birthSample.variant_index ? ' is-birth' : '') + (width < 5 ? ' is-narrow' : ''));
    band.style.left = Math.min(left, 100 - width) + '%'; band.style.width = width + '%';
    append(band, 'span', 'bt-seg-num', String(run.v));
    if (i) {
      const gap = append(bands, 'span', 'bw-gap'), from = at(runs[i - 1].to.offset_minutes);
      gap.style.left = from + '%'; gap.style.width = (left - from) + '%';
    }
  });
  // Dots stay inside the track at both ends.
  samples.forEach(x => {append(track, 'span', 'bw-dot').style.left = `calc(2px + (100% - 4px) * ${at(x.offset_minutes) / 100})`;});
  const changes = runs.slice(1).map((run, i) => ({before: runs[i], after: run}));
  // An 18px badge needs this much of the track before the next one, as on the boundary map.
  const badgeGap = 2000 / Math.max(track.getBoundingClientRect().width, 200), rows = [];
  changes.forEach((c, i) => {
    const left = (at(c.before.to.offset_minutes) + at(c.after.from.offset_minutes)) / 2, tick = append(track, 'span', 'bt-tick bw-tick'); tick.style.left = left + '%';
    let row = rows.findIndex(last => left - last >= badgeGap); if (row < 0) row = rows.length; rows[row] = left;
    append(tick, 'span', 'bt-tick-num' + (row ? ' is-up' + Math.min(row, 2) : ''), String(i + 1));
    if (row) line.classList.add('has-up' + Math.min(row, 2));
  });
  append(track, 'span', 'bt-pin').style.left = at(birthSample.offset_minutes) + '%';
  const axis = append(line, 'div', 'bt-axis');
  append(axis, 'span', null, clock(samples[0].local_time));
  texts(append(axis, 'span', 'bt-axis-birth'), '出生时间', ' ' + clock(birthSample.local_time)).style.left = at(birthSample.offset_minutes) + '%';
  append(axis, 'span', null, clock(samples[samples.length - 1].local_time));
  // What differs between the structures on either side of each gap.
  const diff = (a, b) => {
    const out = PILLAR_KEYS.filter(k => a.pillars[k] !== b.pillars[k]).map(k => [nameMap[k], a.pillars[k], b.pillars[k]]);
    [['命宫', 'ming_palace'], ['身宫', 'shen_palace'], ['五行局', 'five_elements_bureau']].forEach(([label, key]) => {if (a[key] !== b[key]) out.push([label, a[key], b[key]]);});
    return out;
  };
  if (changes.length) {
    append(section, 'h4', 'subheading', '采样之间的切换');
    const list = append(section, 'ol', 'bt-switches'); list.id = 'window-changes';
    changes.forEach((c, i) => {
      const item = append(list, 'li', 'bt-switch');
      append(item, 'span', 'bt-tick-num', String(i + 1));
      const body = append(item, 'div');
      const head = append(body, 'p', 'bt-switch-head');
      append(head, 'b', null, clock(c.before.to.local_time) + ' – ' + clock(c.after.from.local_time));
      append(head, 'span', 'bt-type', '切换在这两个采样点之间');
      const chips = append(body, 'p', 'bt-changes');
      diff(w.variants[c.before.v - 1], w.variants[c.after.v - 1]).forEach(([label, from, to]) => texts(append(chips, 'span', 'bt-change'), label, ' ', from + ' → ' + to));
    });
  }
  append(section, 'h4', 'subheading', '出现过的结构');
  const cards = append(section, 'div', 'bt-cards'); cards.id = 'window-cards';
  w.variants.forEach((v, i) => {
    const isBirth = v === base;
    const card = append(cards, 'section', 'bt-card' + (isBirth ? ' is-birth' : '')); card.id = 'window-variant-' + (i + 1);
    const head = append(card, 'div', 'bt-card-head');
    append(head, 'b', 'bt-card-num', String(i + 1));
    append(head, 'span', 'bt-card-range', v.first_sample_local === v.last_sample_local ? clock(v.first_sample_local) : clock(v.first_sample_local) + ' – ' + clock(v.last_sample_local));
    texts(append(head, 'small', 'muted'), v.sample_count === 1 ? '1 个采样点' : v.sample_count + ' 个采样点');
    if (isBirth) append(head, 'span', 'bt-badge', '含出生时间');
    const pillars = append(card, 'div', 'bt-pillars');
    PILLAR_KEYS.forEach(k => {
      const gz = v.pillars[k], moved = !isBirth && gz !== base.pillars[k];
      const cell = append(pillars, 'span', 'bt-pillar' + (moved ? ' is-changed' : ''));
      append(cell, 'small', null, nameMap[k]);
      const text = append(cell, 'b', 'bt-gz'); text.dataset.noI18n = '';
      append(text, 'span', stemClass(gz[0]), gz[0]); append(text, 'span', branchClass(gz[1]), gz[1]);
      if (moved) append(cell, 'span', 'visually-hidden', '与出生时间不同');
    });
    const ziwei = append(card, 'p', 'bt-ziwei');
    [['ming_palace', '命宫'], ['shen_palace', '身宫'], ['five_elements_bureau', null]].forEach(([key, label]) => {
      const moved = !isBirth && v[key] !== base[key];
      const span = label ? texts(append(ziwei, 'span', 'bt-field' + (moved ? ' is-changed' : '')), label, ' ', v[key]) : texts(append(ziwei, 'span', 'bt-field' + (moved ? ' is-changed' : '')), v[key]);
      if (moved) append(span, 'span', 'visually-hidden', '与出生时间不同');
    });
  });
  // The exact moments: the boundary map with the same error, already run.
  const exact = append(section, 'p', 'field-help bw-exact');
  texts(exact, '采样只能说明切换发生在哪两个点之间。', ' ');
  const open = append(exact, 'button', 'tiny-button', '在生时边界地图上找精确时刻'); open.type = 'button'; open.id = 'window-boundaries';
  open.addEventListener('click', () => {
    boundaryDraft = {uncertainty_minutes: R}; boundaryResult = null; delete typedValues['boundary-radius'];
    autoOpened.add('boundaries');  // run once below, whether or not the page has opened on this chart before
    activateTab(tabs.find(t => t.dataset.tab === 'boundaries'));
    result.focus({preventScroll: true});
    announce(calT('已打开生时边界地图，正在定位'));
    const run = $('#boundary-run'); if (run) run.click();
  });
  w.limitations.forEach(t => note(section, t));
}
// Where each time system's reading falls among the two-hour periods. The hour branch changes at every odd hour
// (23:00, 01:00 …). With the day changing at midnight (the default rule), the day pillar and with it the hour stem
// also change at 00:00, inside 子时; with the day changing at 23:00 the two coincide. A reading a few minutes from
// either changes the chart with a small error in the birth time.
const SHICHEN_NAMES = ['子时', '丑时', '寅时', '卯时', '辰时', '巳时', '午时', '未时', '申时', '酉时', '戌时', '亥时'];
function timeScale(parent, audit, names, lateZi) {
  const clock = audit.choices.find(t => t.mode === 'clock') || audit.choices[0];
  const dayStart = Date.parse(clock.effective_reading.slice(0, 10) + 'T00:00:00Z');
  const minuteOf = t => (Date.parse(t.effective_reading.slice(0, 19) + 'Z') - dayStart) / 60000;
  const periodStart = m => Math.floor((m - 60) / 120) * 120 + 60;
  const periodAt = m => SHICHEN_NAMES[Math.floor(((Math.floor(m / 60) + 1) % 24 + 24) % 24 / 2)];
  const isZi = s => ((s % 1440) + 1440) % 1440 === 1380;
  // Readings are cut to the minute, as on the cards above, so 10:59:31 reads 10:59 and not 11:00.
  const hhmm = m => {const d = ((Math.floor(m) % 1440) + 1440) % 1440; return String(Math.floor(d / 60)).padStart(2, '0') + ':' + String(d % 60).padStart(2, '0');};
  const marks = audit.choices.map((t, i) => {
    const m = minuteOf(t), start = periodStart(m);
    const edges = [start, start + 120].concat(!lateZi && isZi(start) ? [start + 60] : []);
    const boundary = edges.reduce((a, b) => Math.abs(b - m) < Math.abs(a - m) ? b : a);
    return {t, i, m, start, near: Math.abs(boundary - m), boundary, midnight: boundary !== start && boundary !== start + 120};
  });
  // One period of margin on either side, so the nearest boundary is always on the scale.
  const lo = Math.min(...marks.map(x => x.start)) - 120, hi = Math.max(...marks.map(x => x.start)) + 240, at = m => (m - lo) / (hi - lo) * 100;
  const box = append(parent, 'section', 'ts-scale'); box.id = 'time-scale'; box.setAttribute('aria-labelledby', 'time-scale-title');
  append(box, 'h4', 'subheading', '三种时制落在哪个时辰').id = 'time-scale-title';
  const line = append(box, 'div', 'bt-line ts-line');
  const track = append(line, 'div', 'bt-track'); track.setAttribute('aria-hidden', 'true');
  const bands = append(track, 'div', 'bt-bands');
  const usedMark = marks.find(x => x.t.mode === audit.original_time_mode) || marks[0];
  for (let s = lo, k = 0; s < hi; s += 120, k++) {
    // Under the midnight rule 子时 is two bands: late 子 before 00:00 and early 子 after it belong to different days.
    const parts = !lateZi && isZi(s) ? [[s, 60, '晚子'], [s + 60, 60, '早子']] : [[s, 120, periodAt(s)]];
    parts.forEach(([from, length, name]) => {
      const birth = usedMark.m >= from && usedMark.m < from + length;
      const band = append(bands, 'span', 'bt-seg' + (k % 2 ? ' is-alt' : '') + (birth ? ' is-birth' : '') + (length < 120 ? ' ts-half' : '') + (length / (hi - lo) < 0.07 ? ' is-narrow' : ''));
      band.style.left = at(from) + '%'; band.style.width = (length / (hi - lo) * 100) + '%';
      append(band, 'span', 'bt-seg-num', name);
    });
  }
  // A badge that would overlap the one before it moves up a row, as on the boundary map.
  const badgeGap = 2000 / Math.max(track.getBoundingClientRect().width, 200), rows = [];
  [...marks].sort((a, b) => a.m - b.m).forEach(x => {
    const left = at(x.m), tick = append(track, 'span', 'bt-tick ts-tick'); tick.style.left = left + '%';
    let row = rows.findIndex(last => left - last >= badgeGap); if (row < 0) row = rows.length; rows[row] = left;
    append(tick, 'span', 'bt-tick-num' + (row ? ' is-up' + Math.min(row, 2) : ''), String(x.i + 1));
    if (row) line.classList.add('has-up' + Math.min(row, 2));
  });
  const axis = append(line, 'div', 'bt-axis');
  append(axis, 'span', null, hhmm(lo)); append(axis, 'span', null, hhmm(hi));
  // The same facts in words: which period each reading is in and how far the nearest change of period is.
  const list = append(box, 'ol', 'bt-switches ts-list'); list.id = 'time-scale-list';
  marks.forEach(x => {
    const item = append(list, 'li', 'bt-switch' + (x.near < 15 ? ' is-near' : '')); item.id = 'time-scale-' + x.t.mode;
    append(item, 'span', 'bt-tick-num', String(x.i + 1));
    const body = append(item, 'p', 'bt-switch-head');
    append(body, 'b', null, names[x.t.mode]);
    append(body, 'span', 'ts-time', hhmm(x.m));
    append(body, 'span', 'bt-type', periodAt(x.start));
    const gap = append(body, 'span', 'ts-gap');
    durationText(texts(gap, x.midnight ? '最近日界 ' : '最近交界 ', hhmm(x.boundary), ' · '), x.near);
    if (x.t.mode === audit.original_time_mode) append(body, 'span', 'bt-badge', '当前排盘所用');
  });
  const used = marks.find(x => x.t.mode === audit.original_time_mode);
  if (used && used.near < 15) append(box, 'p', 'ts-warn', used.midnight
    ? '当前排盘所用的时间离 00:00 日界不到 15 分钟：按 00:00 换日，出生时间稍有误差，日柱和时干就会改变。'
    : '当前排盘所用的时间离时辰交界不到 15 分钟：出生时间稍有误差，时柱就会换成相邻的时辰。');
  if (currentHourUnknown) append(box, 'p', 'field-help', '时辰不详：钟表时间 12:00 只是占位，这里的时辰和交界不代表真实出生时刻。');
}
// The three clocks side by side. Without a longitude in the birth data, one can be picked here for this page only:
// it never changes the birth data, so the chart and its exports stay as generated.
let timeLongitude = '', timeRun = null;
function renderTimeAudit() {
  title(result,'出生时间与经度审计','比较三种时制 / 相同天文瞬间');
  const inp=chartBirth(), formLongitude = inp.longitude;
  append(result,'p','info-inline','填写出生地经度后，计算钟表时间、地方平太阳时、真太阳时的四柱与命身宫差异。');
  const row=append(result,'div','inline-control');
  let box = null;
  if (formLongitude === null) {
    const label = append(row, 'label', null, '出生城市（仅用于本页）');
    const city = append(label, 'select'); city.id = 'time-city';
    append(city, 'option', null, '选择城市').value = '';
    // Only cities on the birth time zone's clock, so the clock time keeps its meaning.
    (typeof CITY_PRESETS === 'object' ? CITY_PRESETS : []).forEach(([region, list]) => {
      const group = append(city, 'optgroup'); group.label = region;
      list.filter(c => c[1] === inp.timezone).forEach(([name, , longitude]) => {append(group, 'option', null, name).value = String(longitude);});
      if (!group.children.length) group.remove();
    });
    box = createInput('经度（东经为正）', 'number', timeLongitude, row); box.id = 'time-longitude';
    box.min = '-180'; box.max = '180'; box.step = 'any';
    city.value = [...city.options].some(o => o.value && o.value === timeLongitude) ? timeLongitude : '';
    city.addEventListener('change', () => {box.value = city.value; timeLongitude = city.value; box.removeAttribute('aria-invalid');});
    box.addEventListener('input', () => {timeLongitude = box.value.trim(); box.removeAttribute('aria-invalid'); city.value = [...city.options].some(o => o.value && o.value === timeLongitude) ? timeLongitude : '';});
  }
  const run=append(row,'button',null,'计算时制对照');run.id='time-run';run.type='button';
  const error=append(result,'p','inline-msg'); error.setAttribute('aria-live', 'polite');
  run.addEventListener('click',async()=>{
    const typed = box ? box.value.trim() : '', longitude = formLongitude !== null ? formLongitude : Number(typed);
    if (formLongitude === null && (typed === '' || !Number.isFinite(longitude) || longitude < -180 || longitude > 180)) {
      box.setAttribute('aria-invalid', 'true'); error.textContent = '请选择出生城市或填写经度（-180 到 180）。'; return;
    }
    run.disabled=true; error.textContent='';
    try{
      const birth = {...chartBirth(), longitude};
      const data = await postForChart('/api/time-audit',{birth});
      if (data !== STALE) {timeResult = data; timeRun = {birth, ownLongitude: formLongitude === null}; render();}
    }
    catch(e){if (error.isConnected) error.textContent='计算失败：'+e.message; else if (active === 'time') render();}
    finally{run.disabled=false;}
  });
  const busy = chartSlotStatus('/api/time-audit', run, error, '正在计算…', '计算失败：');
  if (formLongitude === null) append(result, 'p', 'field-help', '出生资料里没有经度：这里选的城市或经度只用于本页对照，不改出生资料，也不保存。');
  if(timeResult) {
    const used = timeRun ? timeRun.birth : {...inp, longitude: timeResult.longitude};
    const where = append(result, 'div', 'meta-tags');
    texts(append(where, 'span'), '出生地经度', ' ' + Math.abs(timeResult.longitude) + '°' + (timeResult.longitude >= 0 ? 'E' : 'W'));
    if (timeRun && timeRun.ownLongitude) append(where, 'span', null, '仅用于本页');
    texts(append(where, 'span'), '时区', ' ' + used.timezone);
    const clock = timeResult.choices.find(t => t.mode === 'clock') || timeResult.choices[0];
    const names = TIME_MODE_NAMES;
    const grid = append(result, 'div', 'tb-grid'); grid.id = 'time-cards';
    timeResult.choices.forEach(t => {
      const card = append(grid, 'section', 'tb-card' + (t.mode === timeResult.original_time_mode ? ' is-used' : '')); card.id = 'time-' + t.mode;
      const head = append(card, 'div', 'tb-head');
      append(head, 'h4', null, names[t.mode]);
      if (t.mode === timeResult.original_time_mode) append(head, 'span', 'bt-badge', '当前排盘所用');
      const at = append(card, 'p', 'tb-time');
      append(at, 'b', null, t.effective_reading.slice(11, 19));
      if (t.effective_reading.slice(0, 10) !== clock.effective_reading.slice(0, 10)) append(at, 'small', 'tb-date', t.effective_reading.slice(0, 10));
      const shift = append(card, 'p', 'tb-shift');
      if (t.mode === 'clock') append(shift, 'span', null, '出生地法定钟表时间');
      else {
        if (Math.round(t.shift_minutes * 60) === 0) append(shift, 'span', null, '与钟表时间相同');
        else durationText(texts(shift, t.shift_minutes < 0 ? '比钟表慢' : '比钟表快', ' '), t.shift_minutes);
        // A mean solar shift is the longitude against the zone meridian; the apparent one adds the equation of time.
        const parts = append(card, 'p', 'tb-parts');
        // During daylight saving the clock runs an hour ahead of the zone's standard meridian, shown on its own.
        const signed = n => Math.abs(n) < 0.05 ? '0.0' : (n > 0 ? '+' : '−') + Math.abs(n).toFixed(1);
        const dst = timeResult.dst_minutes || 0;
        const meridian = timeResult.longitude_vs_standard_meridian_minutes ?? t.shift_minutes - (t.equation_of_time_minutes || 0) + dst;
        texts(parts, '经度差', ' ' + signed(meridian), ' 分');
        if (dst) texts(parts, ' · ', '夏令时', ' ' + signed(-dst), ' 分');
        if (t.mode === 'apparent_solar') texts(parts, ' · ', '均时差', ' ' + signed(t.equation_of_time_minutes), ' 分');
      }
      // A changed value is marked in words for screen readers, not only by its colour.
      const changedMark = (el, changed) => {if (changed) append(el, 'span', 'visually-hidden', '与钟表时间不同'); return el;};
      const pillars = append(card, 'div', 'bt-pillars');
      PILLAR_KEYS.forEach(k => {
        const gz = t.pillars[k], changed = t !== clock && gz !== clock.pillars[k];
        const cell = append(pillars, 'span', 'bt-pillar' + (changed ? ' is-changed' : ''));
        append(cell, 'small', null, nameMap[k]);
        const text = append(cell, 'b', 'bt-gz'); text.dataset.noI18n = '';
        append(text, 'span', stemClass(gz[0]), gz[0]); append(text, 'span', branchClass(gz[1]), gz[1]);
        changedMark(cell, changed);
      });
      const ziwei = append(card, 'p', 'bt-ziwei');
      [['命宫', 'ming_palace'], ['身宫', 'shen_palace']].forEach(([name, key]) => {
        const changed = t !== clock && t[key] !== clock[key];
        changedMark(texts(append(ziwei, 'span', 'bt-field' + (changed ? ' is-changed' : '')), name, ' ', t[key]), changed);
      });
      const lunarChanged = t !== clock && lunarDateText(t.lunar_date) !== lunarDateText(clock.lunar_date);
      const lunar = append(card, 'p', 'bt-lunar' + (lunarChanged ? ' is-changed' : ''));
      texts(lunar, '农历', ' '); append(lunar, 'span', null, lunarDateText(t.lunar_date)).dataset.noI18n = '';
      changedMark(lunar, lunarChanged);
    });
    const differ = timeResult.choices.filter(t => t !== clock && (PILLAR_KEYS.some(k => t.pillars[k] !== clock.pillars[k])
      || t.ming_palace !== clock.ming_palace || t.shen_palace !== clock.shen_palace || lunarDateText(t.lunar_date) !== lunarDateText(clock.lunar_date)));
    append(result, 'p', 'field-help', !differ.length ? '三种时制下四柱、命宫、身宫与农历日期都相同。'
      : timeResult.original_time_mode === 'clock' ? '标色的项目和钟表时间不同；换用太阳时会改变这些结果。'
      : '标色的项目和钟表时间不同；当前命盘已按加框的太阳时排盘，改按钟表时间会得到不同结果。');
    timeScale(result, timeResult, names, !!used.late_zi_day_rollover);
    // The three cards already compare the time systems; the other rules are compared on their own page.
    const others = append(result, 'p', 'field-help tb-others');
    texts(others, '23:00 换日、闰月分界等其他规则的影响见「规则差异对照」。', ' ');
    const open = append(others, 'button', 'tiny-button', '打开规则差异对照'); open.type = 'button'; open.id = 'time-open-rules';
    open.addEventListener('click', () => cwOpenPage('rule-matrix', '规则差异对照'));
    timeResult.warnings.forEach(t=>note(result,t,true));
  } else {append(result,'p','info-inline','不会自动保存出生资料或经度；审计结果包含具体时差与命盘差异。'); if (busy) loadingGhost(result, 'table');}
  renderBirthWindowSection();
}
function renderQualityAudit() {
  title(result, '出生记录与排盘质量审计', '节令 / 时辰 / 公历日界 / 远期历法不确定性');
  append(result, 'p', 'info-inline', '本工具只标记数据与计算边界，不替代权威历书或完整紫微流派审查。');
  const control = append(result, 'div', 'inline-control');
  const minutes = createInput('边界敏感窗口（分钟）', 'number', '15', control);
  minutes.min = '1'; minutes.max = '1440'; minutes.id = 'quality-minutes'; minutes.value = String(qualityMinutesDraft); keepTyped(minutes);
  const run = append(control, 'button', null, '核验输入与边界'); run.type = 'button'; run.id = 'quality-run';
  const msg = append(result, 'p', 'inline-msg');
  run.addEventListener('click', async () => {
    run.disabled = true; msg.textContent = '';
    try {
      const value = Number(minutes.value);
      qualityMinutesDraft = value;
      const input = chartBirth();
      const data = await postForChart('/api/quality-audit', {birth:input, boundary_window_minutes:value});
      if (data !== STALE) {qualityResult = data; qualityRun = {input, window: value}; render();}
    } catch(e) {if (msg.isConnected) msg.textContent = '核验失败：' + e.message; else if (active === 'quality') render();}
    finally {run.disabled = false;}
  });
  const busy = chartSlotStatus('/api/quality-audit', run, msg, '正在核验…', '核验失败：');
  if (!qualityResult) {append(result, 'p', 'info-inline', '选择核验后列出实测四柱、日期、节令距离和需要复核的输入假设。'); if (busy) loadingGhost(result, 'cards', 'table'); return;}
  const q = qualityResult, snap = q.calculation_snapshot, used = qualityRun || {input: chartBirth(), window: qualityMinutesDraft};
  const near = used.window, reviews = q.flags.filter(f => f.severity === 'review').length;
  const status = append(result, 'div', 'qa-status ' + (q.review_needed ? 'is-review' : 'is-clear')); status.id = 'quality-status';
  append(status, 'strong', null, q.review_needed ? '存在需人工核对的边界' : '未发现当前规则已知边界问题');
  if (reviews) texts(append(status, 'span'), reviews, ' 项需核对');
  meta(result, ['有效时间 ' + snap.effective_traditional_time.replace('T', ' '), '年/月/日/时 ' + Object.values(snap.bazi_pillars).join('/')]);
  // Where the birth sits between the two jie that bound its month pillar, as on 今日历法.
  const term = append(result, 'section', 'today-term qa-term'); term.id = 'quality-term';
  const side = (cls, jie, label, minutes) => {
    const box = append(term, 'div', cls + (minutes <= near ? ' is-near' : ''));
    append(box, 'strong', null, jie.name);
    durationText(texts(append(box, 'small'), label, ' '), minutes);
    texts(append(box, 'small'), '交节', ' ' + clockOf(jie.instant));
    if (minutes <= near) append(box, 'small', 'qa-near', '在敏感窗口内');
  };
  const since = snap.minutes_since_previous_jie, until = snap.minutes_until_next_jie;
  side('today-term-now', snap.previous_jie, '交节已过', since);
  const track = append(term, 'div', 'today-term-track');
  track.setAttribute('role', 'progressbar'); track.setAttribute('aria-valuemin', '0'); track.setAttribute('aria-valuemax', '100');
  track.setAttribute('aria-valuenow', String(Math.round(since / (since + until) * 100)));
  track.setAttribute('aria-label', snap.previous_jie.name + ' → ' + snap.next_jie.name);
  append(track, 'span', 'today-term-fill').style.width = (since / (since + until) * 100).toFixed(2) + '%';
  side('today-term-next', snap.next_jie, '距交节还有', until);
  // The hour and day boundaries are read on the clock the chart uses (钟表时间, or solar time when chosen).
  const reading = snap.effective_traditional_time, at = Number(reading.slice(11, 13)) * 60 + Number(reading.slice(14, 16)) + Number(reading.slice(17, 19)) / 60;
  const apart = t => Math.min(Math.abs(at - t), 1440 - Math.abs(at - t));
  const nearest = [...Array(12)].map((_, i) => 60 + 120 * i).reduce((best, t) => apart(t) < apart(best) ? t : best);
  const gaps = append(result, 'div', 'qa-gaps');
  const gap = (id, label, minutes, ...what) => {
    const card = append(gaps, 'div', 'qa-gap' + (minutes <= near ? ' is-near' : '')); card.id = id;
    append(card, 'span', 'qa-gap-label', label);
    durationText(append(card, 'b', 'qa-gap-value'), minutes);
    texts(append(card, 'small'), ...what);
    if (minutes <= near) append(card, 'small', 'qa-near', '在敏感窗口内');
  };
  gap('quality-hour', '距时辰交界', snap.minutes_to_nearest_hour_boundary, '有效时刻', ' ' + reading.slice(11, 16), ' · ', '最近的交界', ' ' + String(nearest / 60 % 24).padStart(2, '0') + ':00');
  gap('quality-day', '距换日交界', snap.minutes_to_day_boundary, used.input.late_zi_day_rollover ? '按 23:00 换日' : '按 00:00 换日');
  texts(append(result, 'p', 'field-help qa-window'), '敏感窗口', ' ±' + near, ' 分钟');
  if(snap.china_reference_lunar_date && snap.china_reference_gregorian_date !== snap.lunar_lookup_gregorian_date){
    const chinese=snap.china_reference_lunar_date;
    append(result,'div','feature-note',
      '时区日界对照：出生地有效日期 '+snap.lunar_lookup_gregorian_date+
      '；同一瞬间北京日期 '+snap.china_reference_gregorian_date+
      '（农历 '+chinese.year+'年'+chinese.month+'月'+chinese.day+'日）。这不自动改变原命盘。');
  }
  append(result, 'h4', 'subheading', '核对项');
  const list = append(result, 'div', 'qa-flags'); list.id = 'quality-flags';
  if(!q.flags.length) append(list,'p','info-inline','没有触发本工具已知边界标记；不代表专业命盘获得认证。');
  q.flags.forEach(f => {
    const entry = append(list, 'section', 'qa-flag is-' + f.severity);
    const head = append(entry, 'div', 'qa-flag-head');
    append(head, 'span', 'qa-chip', f.severity === 'review' ? '需要复核' : '背景信息');
    append(head, 'code', 'qa-code', f.code);
    append(entry, 'p', null, f.detail);
    if(f.reference && !externalLink(entry,null,'打开参考来源',f.reference)) append(entry,'code',null,f.reference);
  });
  q.limitations.forEach(x=>note(result,x));
}
function renderDeep() {
  title(result, '深度证据 · 跨体系结构审计', '确切计算字段 · 公开规则链接 · 内部反证检查');
  append(result,'p','info-inline','本页面不调用大模型预测，只展示八字、部分紫微的可计算结构与规则差异。方法参考链接不能代表对这张盘的外部验算。');
  if(!current){append(result,'p','info-inline','请先生成出生盘。');return;}
  const bar=append(result,'div','inline-control');
  const palaceLabel=append(bar,'label',null,'关注宫位');
  const palace=append(palaceLabel,'select');palace.id='deep-palace';
  PALACE_NAMES.forEach(name=>{
    const opt=append(palace,'option',null,name);opt.value=name;
  });palace.value=deepDraft.focus_palace;
  const year=createInput('可选农历年份','number',deepDraft.lunar_year,bar);year.id='deep-year';year.min='1901';year.max='2099';
  const question=createInput('研究问题（可选，最多 200 字）','text',deepDraft.question,bar);question.id='deep-question';question.maxLength=200;
  keepTyped(palace,year,question);
  const run=append(bar,'button',null,'执行证据分析');run.type='button';run.id='deep-run';
  const msg=append(result,'p','inline-msg');
  run.addEventListener('click',async()=>{
    const y=year.value.trim();
    if(y && (!/^[0-9]{4}$/.test(y)||Number(y)<1901||Number(y)>2099)){msg.textContent='农历年份必须是 1901–2099';return;}
    deepDraft={focus_palace:palace.value,lunar_year:y,question:question.value.trim()};
    run.disabled=true;msg.textContent='';
    try{
      const data=await postForChart('/api/deep-review',{birth:chartBirth(),focus_palace:deepDraft.focus_palace,
        lunar_year:y?Number(y):null, question:deepDraft.question||null,include_quality:true});
      if(data!==STALE){deepResult=data;render();}
    }catch(e){if(msg.isConnected)msg.textContent='分析失败：'+e.message;else if(active==='deep')render();}
    finally{run.disabled=false;}
  });
  const busy=chartSlotStatus('/api/deep-review',run,msg,'正在计算…','分析失败：');
  if(!deepResult){if(busy)loadingGhost(result,'cards');return;}
  meta(result,[`关注 ${deepResult.focus_palace}`,`${deepResult.findings.length} 组可追溯观察`,`${deepResult.checks.filter(c=>c.passed).length}/${deepResult.checks.length} 条内部一致性检查`]);
  // Findings by group, with a row of links to each group; every card states the observation first, then its limit,
  // and keeps the exact fields, values and hashes it rests on one click away.
  const groups = [...new Set(deepResult.findings.map(f => f.group))];
  const toc = append(result, 'nav', 'ev-toc'); toc.setAttribute('aria-label', '证据分组');
  groups.forEach((group, i) => {
    const link = append(toc, 'a', 'ev-toc-link'); link.href = '#deep-group-' + i;
    append(link, 'b', null, group); append(link, 'span', 'visually-hidden', '：'); append(link, 'small', null, String(deepResult.findings.filter(f => f.group === group).length));
    // The link keeps #tool=deep in the address, so it scrolls itself and moves focus to the group for keyboard users.
    link.addEventListener('click', event => {
      event.preventDefault(); const target = $('#deep-group-' + i); if (!target) return;
      target.scrollIntoView({behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start'});
      target.focus({preventScroll: true});
    });
  });
  const evidenceOf = (f, path) => (f.evidence.find(x => x.path === path) || {}).value;
  // With the hour unknown, the pillars the hour could change are the 12:00 placeholder's, so they are not shown as known.
  const open = current && current.bazi ? unsettledPillars(current.bazi) : new Set();
  const pillarsOf = value => {
    const row = elt('div', 'ev-pillars');
    PILLAR_KEYS.forEach(k => {
      const cell = append(row, 'span', 'ev-pillar' + (open.has(k) ? ' is-open' : '')); append(cell, 'small', null, nameMap[k]);
      if (open.has(k)) {append(cell, 'b', 'ev-gz', '?'); append(cell, 'small', 'muted', '随时辰而定'); return;}
      const gz = append(cell, 'b', 'ev-gz'); gz.dataset.noI18n = '';
      append(gz, 'span', stemClass(value[k][0]), value[k][0]); append(gz, 'span', branchClass(value[k][1]), value[k][1]);
    });
    return row;
  };
  // Structured views for the findings whose evidence is a table; the rest show the observation sentence.
  const views = {
    'bazi-pillars': f => {
      const value = evidenceOf(f, 'bazi.pillars'), mode = evidenceOf(f, 'bazi.time_basis');
      if (!value) return null;
      const box = elt('div', 'ev-hua'); box.append(pillarsOf(value));
      if (mode) texts(append(box, 'p', 'ev-basis'), '计算时制', ' ', TIME_MODE_NAMES[mode] || mode);
      return box;
    },
    'bazi-hidden': f => {
      const hidden = evidenceOf(f, 'bazi.pillars'), base = deepResult.findings.find(x => x.id === 'bazi-pillars');
      const texts4 = base && evidenceOf(base, 'bazi.pillars');
      if (!hidden) return null;
      const table = elt('table', 'ev-hidden');
      PILLAR_KEYS.forEach(k => {
        const tr = append(table, 'tr', open.has(k) ? 'is-open' : null);
        const th = append(tr, 'th'); th.scope = 'row'; append(th, 'span', null, nameMap[k]);
        if (open.has(k)) {append(append(tr, 'td'), 'span', 'muted', '随时辰而定'); return;}
        if (texts4) {const branch = append(th, 'b', branchClass(texts4[k][1]), texts4[k][1]); branch.dataset.noI18n = '';}
        const stems = append(append(tr, 'td'), 'div', 'ev-chips');
        // Ten gods are counted from the day stem, so with the day pillar open they are left out.
        (hidden[k] || []).forEach(h => {const chip = append(stems, 'span', 'ev-chip'); append(chip, 'b', elementClass(h.element), h.stem); if (!open.has('day')) append(chip, 'span', null, h.ten_god);});
      });
      if (!open.has('day')) return table;
      const box = elt('div', 'ev-hua'); box.append(table); append(box, 'p', 'ev-basis', '日柱随时辰而定，日主未定，不标十神。');
      return box;
    },
    'bazi-relations': f => {
      const pairs = evidenceOf(f, 'bazi.branch_relations');
      if (!Array.isArray(pairs) || !pairs.length) return null;
      const box = elt('div', 'ev-hua');
      const settled = pairs.filter(r => !open.has(r.a) && !open.has(r.b));
      if (settled.length < pairs.length) append(box, 'p', 'ev-basis', '时辰不详：不列牵涉可能随时辰变化的柱的关系。');
      settled.forEach(r => {
        const row = append(box, 'p', 'ev-hua-row');
        texts(append(row, 'span', 'ev-hua-label'), nameMap[r.a] || r.a, ' · ', nameMap[r.b] || r.b);
        const branches = append(row, 'b', null, r.branches); branches.dataset.noI18n = '';
        r.labels.forEach(label => append(row, 'span', 'ev-chip', label));
      });
      return box;
    },
    'ziwei-four': f => {
      const natal = evidenceOf(f, 'ziwei.birth_year_transformations');
      if (!natal) return null;
      const box = elt('div', 'ev-hua');
      const line = (label, items) => {
        const row = append(box, 'p', 'ev-hua-row'); append(row, 'span', 'ev-hua-label', label);
        items.forEach(t => {
          const chip = append(row, 'span', 'reading-chip reading-hua-' + HUA_CLASS[t.type]); append(chip, 'b', null, t.star); append(chip, 'span', null, t.type); append(chip, 'small', null, t.palace_name);
          if (t.self) append(chip, 'small', 'ev-self', '自化');
        });
      };
      if (currentHourUnknown) append(box, 'p', 'ev-basis', '时辰不详：宫位按 12:00 占位时辰排出，落宫会随时辰变化。');
      line('生年四化', natal);
      const flying = f.evidence.find(x => /palace_flying_transformations$/.test(x.path));
      if (flying && Array.isArray(flying.value)) line('焦点宫宫干飞化', flying.value.map(t => ({type: t.type, star: t.star, palace_name: t.target_palace, self: t.self_transform})));
      return box;
    },
  };
  groups.forEach((group, i) => {
    const section = append(result, 'section', 'ev-group'); section.id = 'deep-group-' + i; section.tabIndex = -1;
    append(section, 'h4', 'subheading', group);
    const grid = append(section, 'div', 'ev-grid');
    deepResult.findings.filter(f => f.group === group).forEach(f => {
      const card = append(grid, 'article', 'ev-card'); card.id = 'deep-' + f.id;
      append(card, 'h5', 'ev-title', f.title);
      const view = views[f.id] && views[f.id](f);
      if (view) card.append(view);
      if (!view) append(card, 'p', 'ev-observation', f.observation);
      append(card, 'p', 'ev-limit', '适用边界：' + f.limit);
      const more = append(card, 'details', 'ev-more');
      append(more, 'summary', null, '计算字段与规则');
      const fields = append(more, 'dl', 'ev-fields');
      f.evidence.forEach(x => {
        const term = append(fields, 'dt'); append(term, 'code', null, x.path);
        const value = append(fields, 'dd');
        const raw = typeof x.value === 'string' ? x.value : JSON.stringify(x.value);
        append(value, 'code', 'ev-value', raw);
        append(value, 'small', 'ev-hash', 'sha256 ' + x.sha256);
      });
      texts(append(more, 'p', 'ev-rules'), '规则 ID：', f.rule_ids.join('、'));
    });
  });
  append(result,'h4','subheading','内部一致性核查（不等于外部准确率认证）');
  const checks = append(result, 'ul', 'ev-checks'); checks.id = 'deep-checks';
  deepResult.checks.forEach(c => {const item = append(checks, 'li', c.passed ? 'is-pass' : 'is-fail'); append(item, 'b', null, c.passed ? '✓' : '⚠'); append(item, 'span', null, c.meaning);});
  append(result,'h4','subheading','参考来源与适用范围');
  const refs = append(append(result, 'div', 'table-wrap'), 'table', 'data-table ev-refs');
  const refHead = append(append(refs, 'thead'), 'tr'); ['规则', '来源', '适用范围'].forEach(x => append(refHead, 'th', null, x));
  const refBody = append(refs, 'tbody');
  deepResult.references.forEach(ref=>{
    const tr = append(refBody, 'tr');
    append(tr, 'td', null, ref.title);
    // On phones the rows stack, so each stacked cell carries its column name (hidden on wide screens).
    const source = append(tr, 'td'); append(source, 'small', 'ev-cell-label', '来源');
    if(!externalLink(source,null,'查看公开方法文档',ref.reference)) append(source,'code',null,ref.reference);
    const scope = append(tr, 'td'); append(scope, 'small', 'ev-cell-label', '适用范围'); append(scope, 'span', null, ref.scope);
  });
  const save=withIcon(append(result,'button','tiny-button','导出带证据的 Markdown'),'download');save.type='button';save.id='deep-download';
  save.addEventListener('click',()=>downloadText(deepResult.markdown,'xuanshu-evidence.md','text/markdown;charset=utf-8'));
  deepResult.limitations.forEach(text=>note(result,text));
}

// The report's parts: the four always computed, then the optional ones as cards, each saying what it needs.
registerFeature('annual', {
  pages: {annual: renderAnnual},
  reset() {annualResult = null;},
  exports: {annual: ['年干四化', () => annualResult]},
  autoOpen: {annual: {button: 'annual-run', shown: () => annualResult, possible: () => annualDraft !== null || !todayLunarPending, ghost: ['cards', 'table']}},
});
registerFeature('time', {
  pages: {time: renderTimeAudit},
  reset() {timeResult = null; timeRun = null; timeLongitude = ''; windowResult = null;},
  // A longitude picked on the time audit page is for that page only, so its result stays out of the export.
  exports: {time_audit: ['太阳时审计', () => timeRun && timeRun.ownLongitude ? null : timeResult], birth_window: ['出生时间窗口', () => windowResult]},
  autoOpen: {time: {button: 'time-run', shown: () => timeResult, possible: () => chartBirth().longitude !== null, ghost: ['table']}},
});
registerFeature('quality', {
  pages: {quality: renderQualityAudit},
  reset() {qualityResult = null;},
  exports: {quality_audit: ['排盘质量审计', () => qualityResult]},
  autoOpen: {quality: {button: 'quality-run', shown: () => qualityResult, ghost: ['cards', 'table']}},
});
registerFeature('deep', {
  pages: {deep: renderDeep},
  reset() {deepResult = null;},
  autoOpen: {deep: {button: 'deep-run', shown: () => deepResult, ghost: ['cards']}},
});
