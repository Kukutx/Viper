'use strict';
// 大运: decades, flowing years, months, days and hours, and the modelled birth-boundary map.
function renderDayun() {
  title(result, '八字大运十年干支', '年干阴阳 + 性别或手动顺逆 · 十二节令 · 三日折一岁');
  append(result, 'p', 'info-inline', '只计算传统干支和名义起运年龄，公历时间为均值年近似，绝非对人生事件的预测。');
  if (!current) {append(result, 'p', 'info-inline', '请先生成出生盘。'); return;}
  // With a gender (or a direction picked) the periods of the chart shown are worked out on opening, and again
  // whenever another chart is cast; the button applies a changed count or direction.
  const request = () => ({birth: currentInput, periods: dayunDraft.periods, direction_override: dayunDraft.direction_override || null, hour_unknown: currentHourUnknown, include_years: true});
  const ready = currentInput.gender !== 'unspecified' || !!dayunDraft.direction_override;
  if (ready && dayunKey !== JSON.stringify(request()) && !dayunPending) {
    const body = request(), key = JSON.stringify(body), ticket = ++dayunTicket;
    dayunPending = true; dayunError = '';
    postJSON('/api/dayun', body).then(data => {if (ticket === dayunTicket) {dayunResult = data; dayunKey = key; dayunPick = null;}})
      .catch(err => {if (ticket === dayunTicket) {dayunResult = null; dayunError = '计算失败：' + err.message; dayunKey = key;}})
      .finally(() => {if (ticket !== dayunTicket) return; dayunPending = false; if (active === 'dayun') render();});
  }
  const row=append(result,'div','inline-control');
  const periods=createInput('显示运柱数量（1–12）','number',String(dayunDraft.periods),row);
  periods.id='dayun-periods';periods.min='1';periods.max='12';
  const label=append(row,'label',null,'顺逆方向（默认年干/性别）');
  const direction=append(label,'select');direction.id='dayun-direction';
  [['','按传统规则自动'],['forward','手动顺排'],['reverse','手动逆排']].forEach(([key,val])=>{const op=append(direction,'option',null,val);op.value=key;});
  direction.value=dayunDraft.direction_override;
  keepTyped(periods,direction);
  const run=append(row,'button',null,'计算大运');run.id='dayun-run';run.type='button';
  run.disabled = dayunPending;
  const error=append(result,'p','inline-msg', dayunError);
  run.addEventListener('click', ()=>{
    const count=Number(periods.value);if(!Number.isInteger(count)||count<1||count>12){error.textContent='显示数量必须是1–12的整数';return;}
    if(currentInput.gender==='unspecified' && !direction.value){error.textContent='性别未指定时需要手动选择顺逆。';return;}
    dayunDraft={periods:count,direction_override:direction.value};
    dayunKey=null; render();
  });
  if (!ready) {append(result, 'p', 'field-help', '命盘没有填性别：选好顺排或逆排后点「计算大运」。'); return;}
  if (dayunPending) append(result, 'p', 'field-help', '正在按当前命盘计算大运…');
  if(!dayunResult || dayunKey !== JSON.stringify(request())){if (dayunPending) loadingGhost(result, 'strip', 'table'); return;}
  const d=dayunResult, o=dayunOpenness(), parts=startAgeParts(d);
  meta(result,[`年柱 ${d.natal_year_pillar}`,`月柱 ${d.natal_month_pillar}`,dayunDraft.direction_override?(d.direction==='forward'?'手动顺排':'手动逆排'):`方向 ${d.direction==='forward'?'顺排':'逆排'}`,o.sequence?'起运随时辰而定':`起运约 ${parts.years}岁 ${parts.months}个月`]);
  // The decade this civil year belongs to, by the usual listing (the years under each decade, and the BaZi page's
  // luck strip, count it the same way): the year a decade begins in belongs to it whole.
  const now=localToday(), thisYear=Number(now.slice(0,4)), yearOf=s=>Number(s.slice(0,4));
  const live=d.periods.findIndex(x=>yearOf(x.approx_start_local)<=thisYear&&thisYear<yearOf(x.approx_end_local_exclusive));
  const pick = d.periods.find(x => x.sequence === dayunPick) || d.periods[Math.max(live, 0)];
  dayunStart(d, o, parts);
  // With the month pillar open the sequence itself is one of two, so only the table below is shown, said to be so.
  if (!o.sequence) {dayunAxis(d, live, pick, now); dayunDetail(d, pick, pick === d.periods[live], o, now);}
  append(result, 'h4', 'subheading', '全部大运');
  if (o.sequence) append(result, 'p', 'field-help', '这张表按 12:00 占位排出，只是其中一种可能。');
  if (o.day) append(result, 'p', 'field-help', '日柱随时辰而定，日主未定，十神和星运暂不标注。');
  const table=append(append(result,'div','table-wrap'),'table','data-table dayun-table'); table.id='dayun-table';
  append(table, 'caption', 'visually-hidden', '全部大运');
  const head=append(append(table,'thead'),'tr');['次序','十年干支',...(o.day?[]:['十神','星运']),'名义起始年龄','近似起始公历','与原局','神煞'].forEach(x=>{append(head,'th',null,x).scope='col';});
  const body=append(table,'tbody');
  d.periods.forEach((x,i)=>{
    const n=settledInteractions(x.natal_interactions, o);
    // The sequence heads its row; the decade today falls in is marked as now (is-now; is-current kept for older styles).
    const tr=append(body,'tr',i===live?'is-current is-now':null);const seq=append(tr,'th','dy-seq',String(x.sequence));seq.scope='row';
    if(i===live)tr.setAttribute('aria-current','date');
    const cell=append(tr,'td'),pillar=append(cell,'span','pillar-cell');append(pillar,'span',stemClass(x.pillar[0]),x.pillar[0]);append(pillar,'span',branchClass(x.pillar[1]),x.pillar[1]);
    if(i===live)append(cell,'span','dayun-now','约当前');
    if(!o.day){append(tr,'td','dy-short',n?n.ten_god_of_stem:'—');append(tr,'td','dy-short',n?n.growth_stage:'—');}
    stackLabel(append(tr,'td'),'起运').append(x.approx_start_age_years.toFixed(2));append(tr,'td','nowrap',x.approx_start_local.slice(0,10));
    const marks=append(tr,'td','dy-mark-cell');if(n){natalMarks(marks,n);tip(marks,natalText(n));}if(!marks.childNodes.length)marks.textContent='—';
    stackStars(tr,o.stars?'随时辰而定':(n&&n.shensha||[]).map(s=>s.name).join('、')||'—');});
  stackTable(table);
  d.limitations.forEach(x=>note(result,x));
}
// With the hour unknown, which pillars the noon placeholder leaves open (unsettledPillars) and what follows for the
// decades: a jie that day changes the month pillar (立春 the year pillar too) and with it the whole sequence; a day
// that can change takes the day master, and with it the ten gods, the growth stages and the day-based stars.
function dayunOpenness() {
  const open = currentHourUnknown ? unsettledPillars(current.bazi) : new Set();
  return {open, sequence: open.has('month') || open.has('year'), day: open.has('day'), stars: shenshaUnsettled(current.bazi)};
}
// A luck or year pillar's facts kept to what the hour does not change: relations with open pillars are left out.
function settledInteractions(n, o) {
  if (!n || !o.open.size) return n;
  return {...n, growth_stage: o.day ? null : n.growth_stage, void_of: n.void_of.filter(k => !o.open.has(k)),
    stem_relations: n.stem_relations.filter(r => !o.open.has(r.pillar)), branch_relations: n.branch_relations.filter(r => !o.open.has(r.pillar)),
    branch_groups: n.branch_groups.filter(g => !g.pillars.some(k => o.open.has(k))), shensha: o.stars ? [] : n.shensha};
}
// The starting age in years, months and whole days: 30 days carry into a month, as 12 months carry into a year.
function startAgeParts(d) {
  const raw = d.start_age_traditional_parts;
  let {years, months} = raw, days = Math.round(raw.days_nominal_30_day_month);
  if (days >= 30) {days = 0; months += 1;}
  if (months >= 12) {months = 0; years += 1;}
  return {years, months, days};
}
// How the starting age comes about: the birth and the month-boundary solar term it is counted to (back to the last
// one when the decades run in reverse, on to the next when forward), the days between, and three days to a year.
function dayunStart(d, o, parts) {
  const box = append(result, 'section', 'dy-start');
  append(box, 'h4', 'subheading', '起运怎么算');
  if (o.sequence) {
    const b = current.bazi, day = currentInput.birth_datetime.slice(0, 10);
    const jie = [b.jie_boundaries.previous, b.jie_boundaries.next].find(j => j.instant.slice(0, 10) === day);
    const warn = append(box, 'div', 'dy-warn'); warn.id = 'dayun-open'; warn.setAttribute('role', 'note');
    if (jie) {const line = append(warn, 'p'); texts(line, '出生当天交节', '：', jie.name, ' '); append(line, 'b', null, jie.instant.slice(11, 19));}
    append(warn, 'p', null, o.open.has('year')
      ? '时辰不详：生在交节之前或之后，年柱和月柱都不同，大运的顺逆、干支和起运岁数也都跟着变。下面的大运表按 12:00 占位排出，只是其中一种可能；补上出生时辰后才有起运推算和人生时间轴。'
      : '时辰不详：生在交节之前或之后，月柱不同，大运的干支和起运岁数也都跟着变。下面的大运表按 12:00 占位排出，只是其中一种可能；补上出生时辰后才有起运推算和人生时间轴。');
    return;
  }
  const reverse = d.direction !== 'forward';
  // To the second, with the zone offset each was given in (a daylight-saving year shows +09:00 in China).
  const node = (name, at) => {const n = elt('div', 'dy-node'); append(n, 'b', null, name); append(n, 'small', null, at.replace('T', ' ').replace(/\.\d+/, '')); return n;};
  const birth = node('出生', d.birth_datetime), jie = node(d.nearest_jie_used.name, d.nearest_jie_used.instant);
  if (currentHourUnknown) {const at = birth.querySelector('small'); at.textContent = ''; texts(at, d.birth_datetime.slice(0, 10), ' ', '时辰不详（按 12:00）');}
  const calc = append(box, 'div', 'dy-calc');
  const gap = elt('div', 'dy-gap');
  append(gap, 'span', null, reverse ? '逆排：往前数到上一个节' : '顺排：往后数到下一个节');
  countText(append(gap, 'b'), d.birth_to_jie_days.toFixed(2), ' 天');
  calc.append(...(reverse ? [jie, gap, birth] : [birth, gap, jie]));
  const f = append(box, 'p', 'dy-formula');
  countText(f, d.birth_to_jie_days.toFixed(2), ' 天'); f.append(' ÷ 3 = '); texts(f, d.start_age_years_nominal.toFixed(2), ' 年', ' ≈ ');
  const age = append(f, 'b');
  countText(age, parts.years, ' 岁'); age.append(' '); countText(age, parts.months, ' 个月'); age.append(' '); countText(age, parts.days, ' 天');
  f.append(' → '); texts(f, '起运约', ' '); append(f, 'span', 'nowrap', d.approx_first_start_local.slice(0, 16).replace('T', ' '));
  append(box, 'p', 'field-help', '三日折一岁：出生到节令每 3 天算 1 年，1 天算 4 个月，1 个时辰算 10 天；公历日期按每年 365.2425 天推算，是近似值。');
  if (currentHourUnknown) append(box, 'p', 'field-help', '时辰不详：按 12:00 占位计算；出生时间前后差 12 小时，起运最多差约 2 个月。');
}
// The life on one line: from birth to the end of the last decade shown, a band before the first decade begins and
// one per decade, with today marked. A decade opens its detail below.
function dayunAxis(d, live, pick, now) {
  const day = s => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
  const t0 = day(d.birth_datetime), t1 = day(d.periods[d.periods.length - 1].approx_end_local_exclusive);
  const at = s => ((day(s) - t0) / (t1 - t0) * 100).toFixed(3) + '%';
  const wrap = append(result, 'div', 'dy-axis-wrap');
  const axis = append(wrap, 'div', 'dy-axis'); axis.id = 'dayun-axis';
  axis.setAttribute('role', 'group'); axis.setAttribute('aria-label', '大运时间轴');
  if (now >= d.birth_datetime.slice(0, 10) && now < d.periods[d.periods.length - 1].approx_end_local_exclusive.slice(0, 10)) {
    // Drawn above and below the bands only, so the labels of the decade it falls in stay readable.
    const mark = append(axis, 'div', 'dy-today'); mark.style.left = at(now);
    texts(append(mark, 'small'), '今天');
  }
  // One column per span of days, from birth to each decade's start and on to the last decade's end, so the bands
  // stay in proportion to the years while each grows as tall as its labels need.
  const edges = [t0, ...d.periods.map(x => day(x.approx_start_local)), t1];
  axis.style.gridTemplateColumns = edges.slice(1).map((t, i) => 'minmax(0,' + Math.max(0, (t - edges[i]) / 864e5) + 'fr)').join(' ');
  append(axis, 'div', 'dy-band dy-before');
  append(axis, 'small', 'dy-before-label', '起运前');
  d.periods.forEach((x, i) => {
    const band = append(axis, 'button', 'dy-band dy-decade' + (x === pick ? ' is-picked' : '') + (i === live ? ' is-now' : ''));
    band.type = 'button'; band.id = 'dayun-band-' + x.sequence; band.setAttribute('aria-pressed', String(x === pick));
    band.style.setProperty('--band', 'var(--' + stemClass(x.pillar[0]).slice(3) + ')');  // the decade stem's phase along the top
    if (i === live) band.setAttribute('aria-current', 'date');
    const gz = append(band, 'b', 'dy-band-gz'); gz.dataset.noI18n = '';
    append(gz, 'span', stemClass(x.pillar[0]), x.pillar[0]); append(gz, 'span', branchClass(x.pillar[1]), x.pillar[1]);
    append(band, 'small', null, x.approx_start_local.slice(0, 4));
    texts(append(band, 'small', 'dy-band-age'), x.approx_start_age_years.toFixed(1), ' 岁');
    band.addEventListener('click', () => {
      dayunPick = x.sequence; render();
      const back = $('#dayun-band-' + x.sequence); if (back) back.focus();
      announce(x.pillar + ' 大运 · ' + x.approx_start_local.slice(0, 4) + '–' + x.approx_end_local_exclusive.slice(0, 4));
    });
  });
  // On a narrow screen the axis scrolls sideways: a newly picked decade is brought into view, and a redraw with the
  // same one keeps where the reader scrolled to.
  const key = dayunKey + '#' + pick.sequence, shown = $('#dayun-band-' + pick.sequence);
  if (shown && wrap.scrollWidth > wrap.clientWidth) {
    wrap.scrollLeft = dayunAxisScroll && dayunAxisScroll.key === key ? dayunAxisScroll.left : shown.offsetLeft + shown.offsetWidth / 2 - wrap.clientWidth / 2;
  }
  wrap.addEventListener('scroll', () => {dayunAxisScroll = {key, left: wrap.scrollLeft};}, {passive: true});
}
// One decade in full: its stem and the stems hidden in its branch with their ten gods, the growth stages, the
// relations it forms with the natal pillars, its stars with the rule they come from, and its years one by one.
function dayunDetail(d, x, isNow, o, now) {
  const n = settledInteractions(x.natal_interactions, o), b = current.bazi;
  const box = append(result, 'section', 'dy-detail'); box.id = 'dayun-detail';
  box.setAttribute('aria-labelledby', 'dayun-detail-title');
  const heading = append(box, 'h4', 'visually-hidden'); heading.id = 'dayun-detail-title';
  texts(heading, '所选大运', ' ', x.pillar);
  const head = append(box, 'div', 'dy-detail-head');
  const gz = append(head, 'b', 'dy-detail-gz'); gz.dataset.noI18n = '';
  append(gz, 'span', stemClass(x.pillar[0]), x.pillar[0]); append(gz, 'span', branchClass(x.pillar[1]), x.pillar[1]);
  const facts = append(head, 'dl', 'dy-facts');
  const fact = (label, ...parts) => {const item = append(facts, 'div'); append(item, 'dt', null, label); return texts(append(item, 'dd'), ...parts);};
  const order = fact('次序', x.sequence);
  if (isNow) append(order, 'small', 'dayun-now', '约当前');
  fact('名义年龄', x.approx_start_age_years.toFixed(1), ' – ', x.approx_end_age_years.toFixed(1), ' 岁');
  fact('近似公历', x.approx_start_local.slice(0, 10), ' – ', x.approx_end_local_exclusive.slice(0, 10));
  // This civil year is listed under the decade it begins in; before the change date it is still the previous one.
  const change = x.approx_start_local.slice(0, 10);
  if (isNow && now < change) texts(append(box, 'p', 'field-help dy-change'), '交运约在', ' ', change, '：', '按常见排法，交运当年整年记在这步大运下；在这之前的几个月实际仍在上一步大运。');
  if (!n) return;
  if (!o.day) fact('十神', n.ten_god_of_stem);
  const hidden = fact('藏干');
  n.hidden_stems.forEach((h, i) => {
    if (i) hidden.append(' ');
    const item = append(hidden, 'span', 'dy-hidden');
    append(item, 'b', stemClass(h.stem), h.stem).dataset.noI18n = ''; if (!o.day) append(item, 'small', null, h.ten_god);
  });
  if (!o.day) fact('星运', n.growth_stage);
  fact('自坐', n.self_stage); fact('纳音', n.na_yin);
  const chips = append(box, 'div', 'dy-chips');
  const chip = (kind, ...parts) => texts(append(chips, 'span', 'dy-chip link-' + kind), ...parts);
  n.stem_relations.forEach(r => chip(r.labels.includes('相冲') ? 'clash' : 'combine', nameMap[r.pillar], ' ', r.stem, '：', r.labels.map(l => l === '相冲' ? x.pillar[0] + r.stem + l : l).join('·')));
  n.branch_relations.forEach(r => chip(LINK_CLASS[r.labels[0]] || 'same', nameMap[r.pillar], ' ', r.branch, '：', x.pillar[1] + r.branch, ' ', r.labels.join('·')));
  n.branch_groups.forEach(g => chip('combine', g.branches, ' ', g.kind === '三合' ? '三合局' : '三会方', '（', g.element, '）'));
  n.void_of.forEach(v => chip('void', v === 'day' ? '落日空' : '落年空'));
  if (!chips.childNodes.length) append(chips, 'span', 'muted', '与原局没有冲合刑害');
  if (o.stars) {const stars = append(box, 'p', 'dy-stars'); append(stars, 'span', 'muted', '神煞'); append(stars, 'span', null, '随时辰而定');}
  else if ((n.shensha || []).length) {
    const rules = new Map((d.shensha_rules || []).map(r => [r.name, r]));
    const stars = append(box, 'p', 'dy-stars');
    append(stars, 'span', 'muted', '神煞');
    n.shensha.forEach(sh => {
      const item = append(stars, 'span', 'dy-star', sh.name);
      const rule = rules.get(sh.name); if (rule) tip(item, rule.rule + ' · ' + rule.source);
      sh.by.forEach(by => {const why = append(item, 'small'); why.append(' '); texts(why, SHENSHA_BASIS[by.basis] || by.basis, ' ', by.value);});
    });
  }
  if (!(x.years || []).length) return;
  const birthYear = b.lunar_date ? b.lunar_date.year : Number(d.birth_datetime.slice(0, 4)), thisYear = Number(now.slice(0, 4));
  const inDecade = year => x.years.some(y => y.year === year);
  const shown = dayunMonths && dayunMonths.key === dayunKey && inDecade(dayunMonths.year) ? dayunMonths : null;
  const loading = dayunMonthsLoad && dayunMonthsLoad.key === dayunKey && inDecade(dayunMonthsLoad.year) ? dayunMonthsLoad : null;
  const hint = append(box, 'div', 'dy-years-hint dy-hint-row');
  append(hint, 'p', 'field-help', '点年份可展开这一年的十二个流月。');
  if (isNow && thisYear <= FLOW_MONTH_LAST_YEAR) {
    const jump = append(hint, 'button', 'tiny-button dy-today-jump', '展开今天'); jump.type = 'button'; jump.id = 'dayun-today';
    tip(jump, '一次展开今天所在的流月、流日和十二时辰');
    if (loading && loading.today) jump.setAttribute('aria-busy', 'true');
    jump.addEventListener('click', dayunToday);
  }
  const wrap = append(box, 'div', 'table-wrap');
  const table = append(wrap, 'table', 'data-table dy-years'); table.id = 'dayun-years';
  append(table, 'caption', 'visually-hidden', '这步大运里的流年');
  const th = append(append(table, 'thead'), 'tr');
  ['流年', '干支', ...(o.day ? [] : ['十神']), '虚龄', ...(o.day ? [] : ['星运']), '与原局', '神煞'].forEach(t => {append(th, 'th', null, t).scope = 'col';});
  const tbody = append(table, 'tbody');
  x.years.forEach(y => {
    const tr = append(tbody, 'tr', y.year === thisYear ? 'is-current is-now' : null);
    if (y.year === thisYear) tr.setAttribute('aria-current', 'date');
    const first = append(tr, 'th'); first.scope = 'row';
    if (y.year > FLOW_MONTH_LAST_YEAR) first.textContent = String(y.year);
    else {
      const open = append(first, 'button', 'dy-year-toggle', String(y.year)); open.type = 'button'; open.id = 'dayun-year-' + y.year;
      // While another year loads its placeholder stands where the months were: nothing is expanded then.
      const expanded = !loading && !!shown && shown.year === y.year;
      open.setAttribute('aria-expanded', String(expanded));
      if (expanded) open.setAttribute('aria-controls', 'dayun-months');
      if (loading && loading.year === y.year) open.setAttribute('aria-busy', 'true');
      tip(open, '展开这一年的十二个流月');
      open.addEventListener('click', () => dayunMonthsToggle(y.year));
    }
    const cell = append(tr, 'td'), pair = append(cell, 'span', 'pillar-cell');
    append(pair, 'span', stemClass(y.pillar[0]), y.pillar[0]); append(pair, 'span', branchClass(y.pillar[1]), y.pillar[1]);
    const ys = settledInteractions(y, o);
    if (!o.day) append(tr, 'td', 'dy-short', ys.ten_god_of_stem);
    stackLabel(append(tr, 'td'), '虚龄').append(String(y.year - birthYear + 1));
    if (!o.day) append(tr, 'td', 'dy-short', ys.growth_stage);
    const marks = append(tr, 'td', 'dy-mark-cell'); natalMarks(marks, ys); tip(marks, natalText(ys)); if (!marks.childNodes.length) marks.textContent = '—';
    stackStars(tr, o.stars ? '随时辰而定' : (ys.shensha || []).map(s => s.name).join('、') || '—');
  });
  stackTable(table);
  append(box, 'p', 'field-help', '与原局一栏：冲月是与月柱六冲，合、刑、害同理，同是同支；日空、年空是落在日柱或年柱的旬空，悬停可看全部关系。流年以立春换年，虚龄从农历出生年起算。只列关系与标签，不判断吉凶。');
  const failed = dayunMonthsError && dayunMonthsError.key === dayunKey && inDecade(dayunMonthsError.year) ? dayunMonthsError : null;
  if (failed) append(box, 'p', 'inline-msg', failed.text);
  if (loading) loadingGhost(box, 'table');
  else if (shown) dayunMonthTable(box, shown, o);
}
// The twelve months of one year under the decade's years: each from the jie that opens it, read against the natal
// chart like the years. Fetched when a year is opened; opening it again closes it.
function dayunMonthsToggle(year) {
  const key = dayunKey;
  // A reply still out for a month's days or a day's hours is dropped with it.
  dayunMonthsError = dayunDaysError = dayunDaysLoad = dayunHoursError = dayunHoursLoad = null;
  if (dayunMonths && dayunMonths.key === key && dayunMonths.year === year) {dayunMonths = null; dayunRefocus('dayun-year-' + year); return;}
  if (dayunMonthsLoad && dayunMonthsLoad.key === key && dayunMonthsLoad.year === year) return;  // already on its way
  const load = dayunMonthsLoad = {key, year};
  dayunRefocus('dayun-year-' + year);
  postJSON('/api/dayun', {...JSON.parse(key), periods: 1, include_years: false, month_year: year})
    // Only the request made last counts: a reply to an earlier one (another year, or the chart before) is dropped.
    .then(data => {if (dayunMonthsLoad === load && dayunKey === key) dayunMonths = {key, year, pillar: data.flow_months.year_pillar, months: data.flow_months.months};})
    .catch(err => {if (dayunMonthsLoad === load) dayunMonthsError = {key, year, text: '流月计算失败：' + err.message};})
    .finally(() => {if (dayunMonthsLoad === load) dayunMonthsLoad = null; if (active === 'dayun') dayunRefocus('dayun-year-' + year);});
}
// The days of one of those months, opened from its row the same way.
function dayunDaysToggle(year, month) {
  const key = dayunKey, id = 'dayun-month-' + month;
  const same = x => x && x.key === key && x.year === year && x.month === month;
  dayunDaysError = dayunHoursError = dayunHoursLoad = null;  // and a reply still out for a day's hours
  if (same(dayunDays)) {dayunDays = null; dayunRefocus(id); return;}
  if (same(dayunDaysLoad)) return;  // already on its way
  const load = dayunDaysLoad = {key, year, month};
  dayunRefocus(id);
  postJSON('/api/dayun', {...JSON.parse(key), periods: 1, include_years: false, month_year: year, day_month: month})
    .then(data => {
      if (dayunDaysLoad !== load || dayunKey !== key) return;
      const m = data.flow_months.months[month - 1];
      dayunDays = {key, year, month, jie: m.jie, pillar: m.pillar, days: m.days};
    })
    .catch(err => {if (dayunDaysLoad === load) dayunDaysError = {key, year, month, message: err.message};})
    .finally(() => {if (dayunDaysLoad === load) dayunDaysLoad = null; if (active === 'dayun') dayunRefocus(id);});
}
// Today's date and the minute of the day by the clock of the birth zone, which the flow months, days and hours are
// worked in: a browser elsewhere may already be on another day. The browser's own clock if the zone is not known.
function flowNow() {
  const now = new Date();
  try {
    const zone = JSON.parse(dayunKey).birth.timezone;
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23'}).formatToParts(now).map(part => [part.type, part.value]));
    return {date: parts.year + '-' + parts.month + '-' + parts.day, minute: Number(parts.hour) % 24 * 60 + Number(parts.minute)};
  } catch (e) {
    return {date: localToday(), minute: now.getHours() * 60 + now.getMinutes()};
  }
}
// The hours of one of those days, opened from its card the same way.
function dayunHoursToggle(date) {
  const key = dayunKey, id = 'dayun-day-' + date;
  const same = x => x && x.key === key && x.date === date;
  dayunHoursError = null; dayunDayCursor = date;
  if (same(dayunHours)) {dayunHours = null; dayunRefocus(id); return;}
  if (same(dayunHoursLoad)) return;  // already on its way
  const load = dayunHoursLoad = {key, date};
  dayunRefocus(id);
  postJSON('/api/dayun', {...JSON.parse(key), periods: 1, include_years: false, hour_date: date})
    .then(data => {if (dayunHoursLoad === load && dayunKey === key) dayunHours = {key, ...data.flow_hours};})
    .catch(err => {if (dayunHoursLoad === load) dayunHoursError = {key, date, message: err.message};})
    .finally(() => {if (dayunHoursLoad === load) dayunHoursLoad = null; if (active === 'dayun') dayunRefocus(id);});
}
// Open the chain down to today in one go: the year today falls in (before Lichun's day, the one before), the month of that
// year today falls in, its days and today's hours; then bring today's card into view. Opening another year meanwhile wins.
// The year and the month are picked by today's date in the birth zone, the rule the day cards are listed by: the day of a
// jie belongs to the new month whole. A flow year before the decade's first (January of its first year) shows that decade.
function dayunToday() {
  const key = dayunKey, today = flowNow().date;
  if (dayunMonthsLoad && dayunMonthsLoad.today && dayunMonthsLoad.key === key) return;  // already on its way
  const start = Number(today.slice(0, 4)), load = dayunMonthsLoad = {key, year: start, today: true};
  const live = () => dayunMonthsLoad === load && dayunKey === key;
  const ask = extra => postJSON('/api/dayun', {...JSON.parse(key), periods: 1, include_years: false, ...extra});
  dayunMonthsError = dayunDaysError = dayunDaysLoad = dayunHoursError = dayunHoursLoad = null;
  dayunRefocus('dayun-today');
  ask({month_year: load.year})
    .then(data => !live() || today >= data.flow_months.months[0].start_local.slice(0, 10) || load.year <= 1901 ? data
      : ask({month_year: --load.year}))
    .then(data => {
      if (!live()) return null;
      const months = data.flow_months.months;
      const month = [...months].reverse().find(m => m.start_local.slice(0, 10) <= today) || months[0];
      const decade = dayunResult.periods.find(p => (p.years || []).some(y => y.year === load.year));
      // Before Lichun in the year the first decade begins, today's flow year is listed under no decade.
      if (!decade) throw new Error('今天所在的流年早于第一步大运，大运页没有列出这一年');
      dayunPick = decade.sequence;
      return ask({month_year: load.year, day_month: month.month, hour_date: today});
    })
    .then(data => {
      if (!data || !live()) return;
      const flow = data.flow_months, month = flow.months.find(m => m.days);
      dayunMonths = {key, year: load.year, pillar: flow.year_pillar, months: flow.months};
      dayunDays = {key, year: load.year, month: month.month, jie: month.jie, pillar: month.pillar, days: month.days};
      dayunHours = {key, ...data.flow_hours}; dayunDayCursor = today;
    })
    // Said under this year's table, where the button was: the year it failed for may be listed under no decade.
    .catch(err => {if (dayunMonthsLoad === load) dayunMonthsError = {key, year: start, text: '展开今天失败：' + err.message};})
    .finally(() => {
      if (dayunMonthsLoad !== load) return;
      dayunMonthsLoad = null;
      if (active !== 'dayun') return;
      render();
      const card = document.getElementById('dayun-day-' + today) || document.getElementById('dayun-today');
      if (!card) return;
      card.focus({preventScroll: true});
      card.scrollIntoView({block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'});
    });
}
// Redraw, keeping the focus on a year's, month's or day's button when it was there.
function dayunRefocus(id) {
  const had = document.activeElement && document.activeElement.id === id;
  render();
  const back = document.getElementById(id); if (had && back) back.focus({preventScroll: true});
}
function dayunMonthTable(box, m, o) {
  const panel = append(box, 'section', 'dy-months'); panel.id = 'dayun-months';
  panel.setAttribute('aria-labelledby', 'dayun-months-title');
  const head = append(panel, 'div', 'dy-months-head');
  const heading = append(head, 'h5', 'dy-months-title'); heading.id = 'dayun-months-title';
  texts(heading, String(m.year), ' ', m.pillar, ' · ', '流月干支');
  append(head, 'span', 'muted', '立春起寅月，每月从节令交接时刻算起');
  const save = append(head, 'button', 'tiny-button dy-days-ics', '导出日历'); save.type = 'button'; save.id = 'dayun-months-ics';
  save.setAttribute('aria-label', '导出流月日历');
  tip(save, '把这一年的十二个流月存成日历文件（.ics），每月一条从交节日到下一个交节日前一天的全天事件；文件在本机生成，不经服务器。备注列出与原局四柱的关系和按出生地时区的交节时刻，可据此反推出生日期、时辰和出生地时区，分享前请留意');
  save.addEventListener('click', () => downloadBlob(new Blob([flowMonthsIcs(m, o)], {type: 'text/calendar;charset=utf-8'}),
    'xuanshu-flow-months-' + m.year + '.ics'));
  const wrap = append(panel, 'div', 'table-wrap');
  const table = append(wrap, 'table', 'data-table dy-years dy-month-table'); table.id = 'dayun-month-table';
  texts(append(table, 'caption', 'visually-hidden'), String(m.year), ' ', '流月干支');
  const th = append(append(table, 'thead'), 'tr');
  ['节令', '干支', ...(o.day ? [] : ['十神', '星运']), '与原局', '神煞'].forEach(t => {append(th, 'th', null, t).scope = 'col';});
  const tbody = append(table, 'tbody'), at = Date.now();
  const days = dayunDays && dayunDays.key === dayunKey && dayunDays.year === m.year ? dayunDays : null;
  const loading = dayunDaysLoad && dayunDaysLoad.key === dayunKey && dayunDaysLoad.year === m.year ? dayunDaysLoad : null;
  m.months.forEach(month => {
    const live = Date.parse(month.start_local) <= at && at < Date.parse(month.end_local_exclusive);
    const tr = append(tbody, 'tr', live ? 'is-current is-now' : null);
    if (live) tr.setAttribute('aria-current', 'date');
    const first = append(tr, 'th'); first.scope = 'row';
    const open = append(first, 'button', 'dy-year-toggle dy-month-toggle'); open.type = 'button'; open.id = 'dayun-month-' + month.month;
    const label = append(open, 'span', 'dy-month-label');
    append(label, 'span', null, month.jie);
    append(label, 'small', 'dy-month-date', month.start_local.slice(5, 16).replace('T', ' '));
    const expanded = !loading && !!days && days.month === month.month;
    open.setAttribute('aria-expanded', String(expanded));
    if (expanded) open.setAttribute('aria-controls', 'dayun-days');
    if (loading && loading.month === month.month) open.setAttribute('aria-busy', 'true');
    tip(open, month.start_local.slice(0, 16).replace('T', ' ') + ' – ' + month.end_local_exclusive.slice(0, 16).replace('T', ' '));
    open.addEventListener('click', () => dayunDaysToggle(m.year, month.month));
    const cell = append(tr, 'td'), pair = append(cell, 'span', 'pillar-cell');
    append(pair, 'span', stemClass(month.pillar[0]), month.pillar[0]); append(pair, 'span', branchClass(month.pillar[1]), month.pillar[1]);
    const ms = settledInteractions(month, o);
    if (!o.day) {append(tr, 'td', 'dy-short', ms.ten_god_of_stem); append(tr, 'td', 'dy-short', ms.growth_stage);}
    const marks = append(tr, 'td', 'dy-mark-cell'); natalMarks(marks, ms); tip(marks, natalText(ms)); if (!marks.childNodes.length) marks.textContent = '—';
    stackStars(tr, o.stars ? '随时辰而定' : (ms.shensha || []).map(sh => sh.name).join('、') || '—');
  });
  stackTable(table);
  append(panel, 'p', 'field-help dy-years-hint', '点节令可展开这个月每天的日柱。');
  const failed = dayunDaysError && dayunDaysError.key === dayunKey && dayunDaysError.year === m.year ? dayunDaysError : null;
  // The failure names its month: the grid of another month may still be open above it.
  if (failed) texts(append(panel, 'p', 'inline-msg'), m.months[failed.month - 1].jie, ' ', '流日计算失败：', failed.message);
  if (loading) loadingGhost(panel, 'table');
  else if (days) dayunDayGrid(panel, days, o);
}
// A day's weekday, short; the interface language translates it like any other text.
const shortWeekday = iso => WEEKDAYS.short[weekdayIndex(iso)];
// The days of a month as cards: date and weekday, the day pillar, its ten god and short marks against the natal chart;
// the full relations and stars in the card's hint. Today and the day of the jie stand out.
function dayunDayGrid(panel, d, o) {
  const box = append(panel, 'section', 'dy-days'); box.id = 'dayun-days';
  box.setAttribute('aria-labelledby', 'dayun-days-title');
  const head = append(box, 'div', 'dy-months-head');
  const heading = append(head, 'h6', 'dy-months-title'); heading.id = 'dayun-days-title';
  texts(heading, String(d.year), ' ', d.jie, ' ', d.pillar, ' · ', '流日干支');
  // The twelfth month (and part of the eleventh) falls in the next calendar year: the range says which.
  const firstDate = d.days[0].date, lastDate = d.days[d.days.length - 1].date;
  const range = append(head, 'span', 'dy-days-range', firstDate + ' – ' + (lastDate.slice(0, 4) === firstDate.slice(0, 4) ? lastDate.slice(5) : lastDate));
  range.dataset.noI18n = '';
  append(head, 'span', 'muted', '日柱在午夜换日；交节当天列在本月');
  const save = append(head, 'button', 'tiny-button dy-days-ics', '导出日历'); save.type = 'button'; save.id = 'dayun-days-ics';
  save.setAttribute('aria-label', '导出流日日历');
  tip(save, '把这个月每天的日柱存成日历文件（.ics），可导入手机或电脑日历；文件在本机生成，不经服务器。备注列出与原局四柱的关系，可据此反推出生日期和时辰，分享前请留意');
  save.addEventListener('click', () => downloadBlob(new Blob([flowDaysIcs(d, o)], {type: 'text/calendar;charset=utf-8'}),
    'xuanshu-flow-days-' + d.days[0].date + '.ics'));
  const list = append(box, 'ol', 'dy-day-grid'); list.id = 'dayun-day-grid';
  const today = flowNow().date, inMonth = date => d.days.some(day => day.date === date);
  const hours = dayunHours && dayunHours.key === dayunKey && inMonth(dayunHours.date) ? dayunHours : null;
  const loading = dayunHoursLoad && dayunHoursLoad.key === dayunKey && inMonth(dayunHoursLoad.date) ? dayunHoursLoad : null;
  // One card takes the Tab stop: the one moved to last, else the open one, today, or the first.
  const stop = [dayunDayCursor, hours && hours.date, loading && loading.date, today].find(date => date && inMonth(date)) || d.days[0].date;
  d.days.forEach(day => {
    const ds = settledInteractions(day, o), item = append(list, 'li');
    // The twelfth month of 2099 runs into 2100, past the range hours are worked out for: those days are plain cards that
    // still take the arrow keys and show their hint on a tap, but open nothing.
    const closed = day.date > FLOW_HOUR_LAST_DATE;
    const open = append(item, closed ? 'div' : 'button', 'dy-day' + (day.date === today ? ' is-today' : '') + (day.jie_day ? ' is-jie' : '') + (closed ? ' is-closed' : ''));
    if (!closed) open.type = 'button';
    open.id = 'dayun-day-' + day.date; open.tabIndex = day.date === stop ? 0 : -1;
    if (day.date === today) open.setAttribute('aria-current', 'date');
    const expanded = !loading && !!hours && hours.date === day.date;
    if (!closed) open.setAttribute('aria-expanded', String(expanded));
    if (expanded) open.setAttribute('aria-controls', 'dayun-hours');
    if (loading && loading.date === day.date) open.setAttribute('aria-busy', 'true');
    const top = append(open, 'span', 'dy-day-top');
    append(top, 'b', 'dy-day-date', (day.date.slice(5) === '01-01' ? day.date.slice(0, 4) + '/' : '') + day.date.slice(5).replace('-', '/'));
    append(top, 'small', null, shortWeekday(day.date));
    const pair = append(open, 'span', 'pillar-cell dy-day-gz');
    append(pair, 'span', stemClass(day.pillar[0]), day.pillar[0]); append(pair, 'span', branchClass(day.pillar[1]), day.pillar[1]);
    const foot = append(open, 'span', 'dy-day-foot');
    if (day.jie_day) append(foot, 'small', 'dy-day-jie', d.jie);
    if (!o.day) append(foot, 'small', 'dy-day-god', ds.ten_god_of_stem);
    natalMarks(foot, ds);
    tip(open, natalText(ds));
    if (!closed) open.addEventListener('click', () => dayunHoursToggle(day.date));
  });
  // Arrow keys move along the cards, up and down by a row of the grid as it is laid out; Home and End to the ends.
  list.addEventListener('keydown', event => {
    const cards = [...list.querySelectorAll('.dy-day')], at = cards.indexOf(document.activeElement);
    if (at < 0 || event.altKey || event.ctrlKey || event.metaKey) return;
    const row = cards.filter(card => card.offsetTop === cards[0].offsetTop).length || 1;
    const to = {ArrowRight: at + 1, ArrowLeft: at - 1, ArrowDown: at + row, ArrowUp: at - row, Home: 0, End: cards.length - 1}[event.key];
    if (to === undefined || to < 0 || to >= cards.length) return;
    event.preventDefault();
    cards[at].tabIndex = -1; cards[to].tabIndex = 0; cards[to].focus();
    dayunDayCursor = d.days[to].date;
  });
  append(box, 'p', 'field-help dy-years-hint', '点日期可展开这一天的十二时辰；方向键可在日期间移动。');
  const failed = dayunHoursError && dayunHoursError.key === dayunKey && inMonth(dayunHoursError.date) ? dayunHoursError : null;
  // The failure names its day: the hours of another day may still be open above it.
  if (failed) texts(append(box, 'p', 'inline-msg'), failed.date.slice(5).replace('-', '/'), ' ', '流时计算失败：', failed.message);
  if (loading) loadingGhost(box, 'table');
  else if (hours) dayunHourTable(box, hours, o, d.days.find(day => day.date === hours.date));
}
// A month's flow days, or a year's months, as an iCalendar file made in the browser, nothing sent anywhere: all-day
// events titled with the pillar, ten god and the short marks against the natal chart, the full relations and stars in
// their notes, free time so they block nothing. The chart notation stays Chinese, as in the other chart exports (繁體 in
// that interface).
const icsEscape = text => String(text).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
// Lines over 75 octets go on with a leading space, never splitting a character (RFC 5545, 3.1).
function icsFold(line) {
  const size = text => new TextEncoder().encode(text).length, parts = [];
  let part = '';
  for (const ch of line) {
    if (size(part + ch) > (parts.length ? 74 : 75)) {parts.push(part); part = '';}
    part += ch;
  }
  return [...parts, part].join('\r\n ');
}
// A short tag of the natal pillars the notes already show keeps two charts' events apart in one calendar; it is not
// made from the request, whose birth minute a search over every minute of 1901–2099 would find from the tag.
const chartTag = key => [...key].reduce((h, ch) => Math.imul(h ^ ch.codePointAt(0), 16777619) >>> 0, 2166136261).toString(16).padStart(8, '0');
// The calendar around flow events, all-day and free: the chart tag in each UID (after the event's key, its start date
// unless it names one), a sequence a later export raises.
function flowIcs(name, kind, events, o) {
  const traditional = typeof uiLang !== 'undefined' && uiLang === 'zh-TW' && typeof toTraditional === 'function';
  const local = text => traditional ? toTraditional(text) : text;
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  // Pillars the unknown hour leaves open are left out of the tag, as they are from the notes.
  const tag = chartTag(['year', 'month', 'day', 'hour'].map(k => o.open.has(k) ? '' : current.bazi.pillars[k].text).join(' '));
  // A later export of the same chart carries a higher sequence, so a calendar that updates events by UID takes it.
  const sequence = Math.max(0, Math.floor((Date.now() - Date.UTC(2026, 0, 1)) / 6e4));
  const compact = iso => iso.replace(/-/g, '');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//XuanShu//Flow ' + kind + 's//ZH', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'X-WR-CALNAME:' + icsEscape(local(name))];
  events.forEach(e => lines.push('BEGIN:VEVENT', 'UID:flow-' + kind + '-' + (e.key || compact(e.start)) + '-' + tag + '@xuanshu.local', 'SEQUENCE:' + sequence,
    'DTSTAMP:' + stamp, 'DTSTART;VALUE=DATE:' + compact(e.start), 'DTEND;VALUE=DATE:' + compact(e.end),
    'SUMMARY:' + icsEscape(local(e.title.filter(Boolean).join(' · '))),
    'DESCRIPTION:' + icsEscape(local(e.notes.filter(Boolean).join('\n'))), 'TRANSP:TRANSPARENT', 'END:VEVENT'));
  lines.push('END:VCALENDAR');
  return lines.map(icsFold).join('\r\n') + '\r\n';
}
const flowStarsNote = o => o.stars ? calendarWords('神煞') + ' ' + calendarWords('随时辰而定') : '';
function flowDaysIcs(d, o) {
  return flowIcs(calendarWords('玄枢 · 流日') + ' ' + d.year + ' ' + calendarWords(d.jie) + ' ' + d.pillar, 'day', d.days.map(day => {
    const ds = settledInteractions(day, o);
    return {start: day.date, end: new Date(Date.parse(day.date + 'T00:00:00Z') + 864e5).toISOString().slice(0, 10),
      title: [day.pillar + '日', !o.day && calendarWords(ds.ten_god_of_stem), day.jie_day && calendarWords(d.jie), natalMarkList(ds).map(([text]) => calendarMark(text)).join(' ')],
      notes: [natalText(ds), flowStarsNote(o), calendarWords(TEXT_FOOTER[0])]};
  }), o);
}
// A year's twelve months, each from its jie day up to the day before the next (the jie day opens the month, as in the
// days), both jie named in its notes with their moments on the birth zone's clock and its UTC offset, so they are not
// read as the clock where the calendar is. Its UID is keyed on the flow year and month, not the jie date, which a
// corrected birth zone can move across midnight while the pillars stay the same.
function flowMonthsIcs(m, o) {
  const at = iso => iso.slice(0, 16).replace('T', ' '), offset = iso => 'UTC' + ((iso.match(/[+-]\d\d:\d\d$/) || ['+00:00'])[0]);
  return flowIcs(calendarWords('玄枢 · 流月') + ' ' + m.year + ' ' + m.pillar, 'month', m.months.map((month, i) => {
    const ms = settledInteractions(month, o), from = month.start_local, to = month.end_local_exclusive;
    const next = calendarWords(i < m.months.length - 1 ? m.months[i + 1].jie : '立春');
    const span = offset(from) === offset(to)
      ? calendarWords(month.jie) + ' ' + at(from) + ' – ' + next + ' ' + at(to) + ' (' + offset(from) + ')'
      : calendarWords(month.jie) + ' ' + at(from) + ' (' + offset(from) + ') – ' + next + ' ' + at(to) + ' (' + offset(to) + ')';
    return {key: m.year + String(month.month).padStart(2, '0'), start: from.slice(0, 10), end: to.slice(0, 10),
      title: [month.pillar + '月', calendarWords(month.jie), !o.day && calendarWords(ms.ten_god_of_stem), natalMarkList(ms).map(([text]) => calendarMark(text)).join(' ')],
      notes: [span, natalText(ms), flowStarsNote(o), calendarWords(TEXT_FOOTER[0])]};
  }), o);
}
// The thirteen double-hours of a day, Zi at both ends, read against the natal chart like the days. The hour now is marked
// when the day is today; with the 23:00 day change the last Zi shows the next day's pillar it belongs to.
function dayunHourTable(box, h, o, day) {
  const panel = append(box, 'section', 'dy-hours'); panel.id = 'dayun-hours';
  panel.setAttribute('aria-labelledby', 'dayun-hours-title');
  const head = append(panel, 'div', 'dy-months-head');
  const heading = append(head, 'h6', 'dy-months-title'); heading.id = 'dayun-hours-title';
  texts(heading, h.date.slice(5).replace('-', '/'), ' ', h.day_pillar, ' · ', '流时干支');
  append(head, 'span', 'muted', h.day_boundary === '23:00' ? '按出生时区的钟表时间分时辰；23:00 起的子时已换到次日' : '按出生时区的钟表时间分时辰');
  // The day's own relations in full, as its card's hint has them: a tap on the card opens its hours, not a hint.
  if (day) texts(append(panel, 'p', 'field-help dy-hour-day'), '当日', '：', natalText(settledInteractions(day, o)));
  const wrap = append(panel, 'div', 'table-wrap');
  const table = append(wrap, 'table', 'data-table dy-years dy-hour-table'); table.id = 'dayun-hour-table';
  texts(append(table, 'caption', 'visually-hidden'), h.date, ' ', '流时干支');
  const th = append(append(table, 'thead'), 'tr');
  ['时辰', '干支', ...(o.day ? [] : ['十神', '星运']), '与原局', '神煞'].forEach(t => {append(th, 'th', null, t).scope = 'col';});
  const tbody = append(table, 'tbody'), clock = flowNow();
  const minute = h.date === clock.date ? clock.minute : -1;
  const minutes = text => Number(text.slice(0, 2)) * 60 + Number(text.slice(3));
  h.hours.forEach(hour => {
    const live = minutes(hour.start) <= minute && minute < minutes(hour.end);
    const tr = append(tbody, 'tr', live ? 'is-current is-now' : null);
    if (live) tr.setAttribute('aria-current', 'time');
    const first = append(tr, 'th', 'dy-hour-name'); first.scope = 'row';
    append(first, 'span', null, SHICHEN_NAMES['子丑寅卯辰巳午未申酉戌亥'.indexOf(hour.branch)]);
    const span = append(first, 'small', 'dy-month-date', hour.start + '–' + hour.end); span.dataset.noI18n = '';
    if (hour.day_pillar !== h.day_pillar) texts(append(first, 'small', 'dy-month-date'), '属次日', ' ', hour.day_pillar);
    const cell = append(tr, 'td'), pair = append(cell, 'span', 'pillar-cell');
    append(pair, 'span', stemClass(hour.pillar[0]), hour.pillar[0]); append(pair, 'span', branchClass(hour.pillar[1]), hour.pillar[1]);
    const hs = settledInteractions(hour, o);
    if (!o.day) {append(tr, 'td', 'dy-short', hs.ten_god_of_stem); append(tr, 'td', 'dy-short', hs.growth_stage);}
    const marks = append(tr, 'td', 'dy-mark-cell'); natalMarks(marks, hs); tip(marks, natalText(hs)); if (!marks.childNodes.length) marks.textContent = '—';
    stackStars(tr, o.stars ? '随时辰而定' : (hs.shensha || []).map(sh => sh.name).join('、') || '—');
  });
  stackTable(table);
}
function renderBirthBoundaries(){
  title(result,'出生时刻临界地图','模型边界自动分段 · 精度约1秒 · 与抽样不同');
  append(result,'p','info-inline','识别时辰、日界、节令和时区变更。仅保证当前已实现规则的数值分段，不保证所有流派的专业命盘。');
  if(!current){append(result,'p','info-inline','请先生成出生盘。');return;}
  const row=append(result,'div','inline-control');
  const radius=createInput('出生时间前后误差（分钟）','number',String(boundaryDraft.uncertainty_minutes),row);
  radius.id='boundary-radius';radius.min='1';radius.max='120';keepTyped(radius);
  const run=append(row,'button',null,'定位临界时刻');run.id='boundary-run';run.type='button';
  const error=append(result,'p','inline-msg');
  run.addEventListener('click', async()=>{
    const value=Number(radius.value);if(!Number.isInteger(value)||value<1||value>120){error.textContent='误差范围必须是1–120的整数';return;}
    boundaryDraft={uncertainty_minutes:value};run.disabled=true;error.textContent='';
    try{const data=await postForChart('/api/birth-boundaries',{birth:chartBirth(),uncertainty_minutes:value});if(data!==STALE){boundaryResult=data;render();}}
    catch(e){if(error.isConnected)error.textContent='查询失败：'+e.message;else if(active==='boundaries')render();}finally{run.disabled=false;}
  });
  const busy=chartSlotStatus('/api/birth-boundaries',run,error,'正在查询…','查询失败：');
  if(!boundaryResult){if(busy)loadingGhost(result,'table');return;}
  const d=boundaryResult;
  meta(result,[`检测区间 ±${d.uncertainty_minutes}分钟`,`${d.boundaries.length}个边界`,`${d.segments.length}个区间`]);
  // Near the edge of the supported years the window stops there, and the page says which side was cut.
  const clipped = d.clipped_to_supported_range || [];
  if (clipped.includes('start')) append(result, 'p', 'info-inline', '误差区间早于支持范围（1901 年起）的部分没有检查，时间轴从支持范围的起点开始。');
  if (clipped.includes('end')) append(result, 'p', 'info-inline', '误差区间晚于支持范围（到 2099 年为止）的部分没有检查，时间轴到支持范围的终点为止。');
  // The interval as a line: a band per segment, a numbered tick per switch and a pin at the recorded birth time.
  // The window is symmetric around the birth instant unless it was cut at the supported years. (Old zone offsets such
  // as +01:19:32 do not parse in JS, so the local birth string is not read as a time; the UTC instant is.)
  const t0 = Date.parse(d.start_utc), span = Date.parse(d.end_utc) - t0, birthAt = d.birth_utc ? Date.parse(d.birth_utc) : t0 + span / 2;
  const at = iso => (typeof iso === 'number' ? iso - t0 : Date.parse(iso) - t0) / span * 100;
  const birthDay = d.original_birth_local.slice(0, 10);
  // When the zone's offset changes inside the window (daylight saving), local times carry their offset.
  const offsets = new Set(d.segments.flatMap(s => [s.start_local_inclusive.slice(19), s.end_local_exclusive.slice(19)]));
  const clock = iso => {
    const t = iso.slice(11, 19);
    return (iso.slice(0, 10) !== birthDay ? iso.slice(5, 10).replace('-', '/') + ' ' : '') + (t.endsWith(':00') ? t.slice(0, 5) : t) + (offsets.size > 1 ? ' (' + iso.slice(19) + ')' : '');
  };
  const offsetMinutes = o => {const m = /^([+-])(\d\d):(\d\d)(?::(\d\d))?$/.exec(o); return m ? (m[1] === '-' ? -1 : 1) * (+m[2] * 60 + +m[3] + +(m[4] || 0) / 60) : 0;};
  // The same instant on the clock before an offset change, e.g. 03:00 (+02:00) when the clock goes back to 02:00 (+01:00).
  const clockIn = (utc, offset) => clock(new Date(Date.parse(utc) + offsetMinutes(offset) * 60000).toISOString().slice(0, 19) + offset);
  const birthSegment = d.segments.find(s => Date.parse(s.start_utc_inclusive) <= birthAt && birthAt < Date.parse(s.end_utc_exclusive));
  const line = append(result, 'div', 'bt-line'); line.id = 'boundary-timeline';
  const track = append(line, 'div', 'bt-track'); track.setAttribute('aria-hidden', 'true');
  const bands = append(track, 'div', 'bt-bands');
  d.segments.forEach((s, i) => {
    const left = at(s.start_utc_inclusive), width = at(s.end_utc_exclusive) - left;
    const band = append(bands, 'span', 'bt-seg' + (i % 2 ? ' is-alt' : '') + (s === birthSegment ? ' is-birth' : '') + (width < 5 ? ' is-narrow' : ''));
    band.style.left = left + '%'; band.style.width = width + '%';
    append(band, 'span', 'bt-seg-num', String(s.index));
  });
  // A badge that would overlap the one before it (an 18px badge on the track's width) moves up a row.
  const badgeGap = 2000 / Math.max(track.getBoundingClientRect().width, 200), rows = [];
  d.boundaries.forEach((b, i) => {
    const left = at(b.utc), tick = append(track, 'span', 'bt-tick'); tick.style.left = left + '%';
    let row = rows.findIndex(last => left - last >= badgeGap); if (row < 0) row = rows.length; rows[row] = left;
    append(tick, 'span', 'bt-tick-num' + (row ? ' is-up' + Math.min(row, 2) : ''), String(i + 1));
    if (row) line.classList.add('has-up' + Math.min(row, 2));
  });
  // The pin stays on the track at either end, and the birth label slides so that it never leaves the line: centred in
  // the middle, flush with the start or end there. In a window cut at the supported years it takes its own row, clear
  // of the start and end times it would otherwise cover.
  const birthAtPct = at(birthAt);
  const pin = append(track, 'span', 'bt-pin'); pin.style.left = `clamp(6px, ${birthAtPct}%, calc(100% - 6px))`;
  const axis = append(line, 'div', 'bt-axis' + (clipped.length ? ' has-birth-row' : ''));
  append(axis, 'span', null, clock(d.segments[0].start_local_inclusive));
  const birthLabel = texts(append(axis, 'span', 'bt-axis-birth'), '出生时间', ' ' + d.original_birth_local.slice(11, 16));
  birthLabel.style.left = birthAtPct + '%'; birthLabel.style.transform = `translateX(-${birthAtPct}%)`;
  append(axis, 'span', null, clock(d.segments[d.segments.length - 1].end_local_exclusive));
  // What changes at each switch, read from the segments on either side of it.
  const changes = (a, b) => {
    const out = PILLAR_KEYS.filter(k => a.bazi_pillars[k] !== b.bazi_pillars[k]).map(k => [nameMap[k], a.bazi_pillars[k], b.bazi_pillars[k]]);
    [['命宫', 'ziwei_ming_palace'], ['身宫', 'ziwei_shen_palace'], ['五行局', 'ziwei_bureau']].forEach(([label, key]) => {if (a[key] !== b[key]) out.push([label, a[key], b[key]]);});
    const la = a.ziwei_lunar_date, lb = b.ziwei_lunar_date;
    if (la.year !== lb.year || la.month !== lb.month || la.day !== lb.day || la.is_leap_month !== lb.is_leap_month) out.push(['农历', lunarDateText(la), lunarDateText(lb), true]);
    return out;
  };
  append(result,'h4','subheading','检出的规则切换点');
  if(!d.boundaries.length)append(result,'p','info-inline','当前模型在此检查范围内未检出时辰、日界、节令或时区变更。');
  const switches = append(result, 'ol', 'bt-switches'); switches.id = 'boundary-switches';
  d.boundaries.forEach((b, i) => {
    const item = append(switches, 'li', 'bt-switch');
    append(item, 'span', 'bt-tick-num', String(i + 1));
    const body = append(item, 'div');
    const head = append(body, 'p', 'bt-switch-head');
    const after = d.segments.findIndex(s => s.start_utc_inclusive === b.utc);
    const before = after > 0 ? d.segments[after - 1].start_local_inclusive.slice(19) : '';
    append(head, 'b', null, (before && before !== b.local.slice(19) ? clockIn(b.utc, before) + ' → ' : '') + clock(b.local));
    b.types.forEach(type => {
      const chip = append(head, 'span', 'bt-type');
      if (type.startsWith('节令界:')) texts(chip, '节令界', ' · ', type.slice(4)); else chip.textContent = type;
    });
    const diff = after > 0 ? changes(d.segments[after - 1], d.segments[after]) : [];
    const list = append(body, 'p', 'bt-changes');
    if (!diff.length) append(list, 'span', 'muted', '四柱与紫微字段不变');
    diff.forEach(([label, from, to, own]) => {
      const chip = append(list, 'span', 'bt-change');
      texts(chip, label, ' ');
      const words = append(chip, 'span', null, from + ' → ' + to); if (own) words.dataset.noI18n = '';
    });
  });
  append(result,'h4','subheading','各区间代表命盘');
  const cards = append(result, 'div', 'bt-cards');
  d.segments.forEach(s => {
    const card = append(cards, 'section', 'bt-card' + (s === birthSegment ? ' is-birth' : '')); card.id = 'boundary-segment-' + s.index;
    const head = append(card, 'div', 'bt-card-head');
    append(head, 'b', 'bt-card-num', String(s.index));
    append(head, 'span', 'bt-card-range', clock(s.start_local_inclusive) + ' – ' + clock(s.end_local_exclusive));
    durationText(append(head, 'small', 'muted'), (Date.parse(s.end_utc_exclusive) - Date.parse(s.start_utc_inclusive)) / 60000);
    if (s === birthSegment) append(head, 'span', 'bt-badge', '出生所在');
    const changed = key => birthSegment && s !== birthSegment && s[key] !== birthSegment[key] ? ' is-changed' : '';
    const pillars = append(card, 'div', 'bt-pillars');
    PILLAR_KEYS.forEach(k => {
      const gz = s.bazi_pillars[k];
      const moved = birthSegment && s !== birthSegment && gz !== birthSegment.bazi_pillars[k];
      const cell = append(pillars, 'span', 'bt-pillar' + (moved ? ' is-changed' : ''));
      append(cell, 'small', null, nameMap[k]);
      const text = append(cell, 'b', 'bt-gz'); text.dataset.noI18n = '';
      append(text, 'span', stemClass(gz[0]), gz[0]); append(text, 'span', branchClass(gz[1]), gz[1]);
      if (moved) append(cell, 'span', 'visually-hidden', '与出生所在区间不同');
    });
    const ziwei = append(card, 'p', 'bt-ziwei');
    const field = (key, ...parts) => {const span = texts(append(ziwei, 'span', 'bt-field' + changed(key)), ...parts); if (changed(key)) append(span, 'span', 'visually-hidden', '与出生所在区间不同');};
    field('ziwei_ming_palace', '命宫', ' ', s.ziwei_ming_palace);
    field('ziwei_shen_palace', '身宫', ' ', s.ziwei_shen_palace);
    field('ziwei_bureau', s.ziwei_bureau);
    const lunar = append(card, 'p', 'bt-lunar');
    texts(lunar, '农历', ' '); append(lunar, 'span', null, lunarDateText(s.ziwei_lunar_date)).dataset.noI18n = '';
    texts(append(card, 'small', 'bt-utc'), 'UTC 区间起点', ' ' + s.start_utc_inclusive.slice(0, 19).replace('T', ' '));
  });
  d.limitations.forEach(x=>note(result,x));
}
// The integration page asks the running server over MCP itself, so the connection check, the tool catalogue and every
// example are what an agent connecting now would get; nothing on it is written into the page by hand.
registerFeature('dayun', {
  pages: {dayun: renderDayun},
  // A luck direction picked by hand is a choice about one person: another person starts from the rule again.
  reset(previous) {
    // A request still out was for the chart before: its reply is dropped and the new chart's goes out at once.
    dayunResult = null; dayunKey = null; dayunError = ''; dayunTicket++; dayunPending = false;
    if (previous && !samePerson(previous, currentInput)) {dayunDraft.direction_override = ''; delete typedValues['dayun-direction'];}
  },
  exports: {bazi_dayun: ['大运干支', () => dayunResult]},
});
registerFeature('boundaries', {
  pages: {boundaries: renderBirthBoundaries},
  reset() {boundaryResult = null;},
  exports: {birth_boundaries: ['生时边界地图', () => boundaryResult]},
  autoOpen: {boundaries: {button: 'boundary-run', shown: () => boundaryResult, ghost: ['table']}},
});
