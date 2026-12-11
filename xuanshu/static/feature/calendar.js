'use strict';
// 万年历: the month calendar, twelve day officers, the date scan and the yearly timeline.
// The month before and after the one shown are fetched while the page is idle, so paging shows them at once.
function prefetchCalendarMonths(year, month) {
  whenIdle(() => [-1, 1].forEach(step => {
    const index = year * 12 + month - 1 + step, y = Math.floor(index / 12), m = index % 12 + 1;
    if (y >= 1901 && y <= 2099) ensureCalendarMonth(y, m, true);
  }));
}
// While a month loads its grid is drawn already, with the Gregorian days, weekends and today in place and a soft
// shimmer where the lunar day and day pillar will be, so the page does not jump when the month arrives.
function calendarSkeleton(year, month, today) {
  const ghost = append(result, 'div', 'cal-skeleton'); ghost.setAttribute('aria-hidden', 'true');
  const bar = (parent, width) => {const b = append(parent, 'span', 'cal-ghost'); b.style.setProperty('--w', width); return b;};
  const head = append(ghost, 'div', 'cal-head');
  append(head, 'h4', 'cal-title', calendarMonthTitle(year, month)).dataset.noI18n = '';
  bar(append(head, 'p', 'cal-span'), '16em');
  const chips = append(head, 'div', 'cal-terms');
  ['9em', '9em'].forEach(width => bar(append(chips, 'span', 'cal-term-chip'), width));
  const table = append(ghost, 'table', 'cal-grid');
  const hr = append(append(table, 'thead'), 'tr'), lang = calLang();
  WEEKDAYS.full.forEach((full, i) => {
    append(append(hr, 'th', i > 4 ? 'is-weekend' : null), 'abbr', null, weekdayCell(i, lang)).dataset.noI18n = '';
  });
  const body = append(table, 'tbody'), lead = (new Date(Date.UTC(year, month - 1, 1)).getUTCDay() + 6) % 7, days = monthLength(year, month);
  let row = append(body, 'tr');
  for (let i = 0; i < lead; i++) append(row, 'td', 'cal-blank');
  for (let i = 0; i < days; i++) {
    if ((lead + i) % 7 === 0 && i) row = append(body, 'tr');
    const date = monthKey(year, month) + '-' + String(i + 1).padStart(2, '0');
    const day = append(append(row, 'td', 'cal-cell'), 'div', 'cal-day' + ((lead + i) % 7 > 4 ? ' is-weekend' : '') + (date === today ? ' is-today' : ''));
    append(day, 'span', 'cal-num', String(i + 1));
    bar(append(day, 'span', 'cal-lunar'), '2.6em');
    bar(append(day, 'span', 'cal-gz'), '1.8em');
  }
  while (row.children.length < 7) append(row, 'td', 'cal-blank');
}
// The picked day in words, with a way into 今日历法 for its pillars, moon and the labels against the chart.
function calendarDetail(d, today) {
  const detail = elt('div', 'cal-detail'); detail.id = 'calendar-detail'; detail.setAttribute('aria-live', 'polite');
  const line = append(detail, 'p', 'cal-detail-date');
  texts(line, d.date, ' · ', '星期' + d.weekday);
  if (d.date === today) line.append(' · ', '今天');
  const facts = append(detail, 'div', 'cal-detail-facts');
  const lunar = append(facts, 'p');
  texts(lunar, '农历', ' ');
  append(lunar, 'span', null, yearPillarOf(d.lunar.year) + ' · ' + lunarDateText(d.lunar)).dataset.noI18n = '';
  const pillar = append(facts, 'p');
  texts(pillar, '日柱', ' ');
  const big = append(pillar, 'b', 'cal-detail-gz'); big.dataset.noI18n = '';
  append(big, 'span', stemClass(d.day_pillar[0]), d.day_pillar[0]); append(big, 'span', branchClass(d.day_pillar[1]), d.day_pillar[1]);
  d.solar_terms.forEach(t => {
    const term = append(facts, 'p');
    texts(term, '节气', ' ');
    append(term, 'b', null, t.name);
    term.append(' ' + t.time_china.slice(11, 16) + ' ');
    texts(term, '（北京时间）');
    const opens = jieMonthPillar(t.name, d.date);
    if (opens) {term.append(' · '); texts(term, '月柱换为', ' ', opens);}
  });
  // Each festival, fu or nine with the rule that places it; a festival's rule is its lunar date, written here.
  marksOf(d).forEach(m => {
    const line = append(facts, 'p', 'cal-mark cal-mark-' + m.kind);
    texts(line, m.kind === 'festival' ? '节日' : m.kind === 'sanfu' ? '三伏' : '数九', '：');
    append(line, 'b', null, m.name);
    if (m.day !== undefined) append(line, 'span', null, (calLang() === 'en' ? ', ' : ' ') + seasonDayText(m)).dataset.noI18n = '';
    const rule = append(line, 'small', 'cal-mark-rule');
    if (m.kind === 'festival' && m.name !== '除夕') {texts(rule, '农历', ' '); append(rule, 'span', null, lunarDateText(d.lunar)).dataset.noI18n = '';}
    else rule.textContent = m.rule;
    if (m.caution) append(line, 'small', 'cal-mark-caution', m.caution);
  });
  const open = append(detail, 'button', 'tiny-button', current ? '查看这天的四柱、月相和与命盘的关系' : '查看这天的四柱与月相');
  open.type = 'button'; open.id = 'calendar-open-day';
  open.addEventListener('click', () => {todayPick = {date: d.date, time: '12:00'}; activateTab(tabs.find(t => t.dataset.tab === 'today'));});
  return detail;
}
// Another day of the month on screen: only the selection and the day's details change (the 回到今天 button too
// would need the page drawn again). False when the page has to be drawn.
function pickCalendarDayInPlace(day, focus) {
  const data = calendarMonths[day.slice(0, 7)], detail = document.getElementById('calendar-detail');
  const button = document.getElementById('calendar-day-' + day), today = localToday();
  if (active !== 'calendar' || !data || !data.days || !detail || !button) return false;
  if (!!document.getElementById('calendar-today') !== (day.slice(0, 7) !== today.slice(0, 7) || day !== today)) return false;
  const d = data.days.find(x => x.date === day);
  if (!d) return false;
  result.querySelectorAll('.cal-day.is-selected').forEach(old => {old.classList.remove('is-selected'); old.tabIndex = -1; old.parentElement.setAttribute('aria-selected', 'false');});
  button.classList.add('is-selected'); button.tabIndex = 0; button.parentElement.setAttribute('aria-selected', 'true');
  detail.replaceWith(calendarDetail(d, today));
  if (focus) button.focus();
  return true;
}
function renderCalendar() {
  title(result, '农历 · 干支日历', '月历 · 以中国标准时间计算');
  if (!calendarMonth) {const today = localToday(); calendarMonth = {year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7))}; calendarSelected = today;}
  const {year, month} = calendarMonth, key = monthKey(year, month), today = localToday();
  const nav = append(result, 'div', 'inline-control cal-nav');
  const step = by => {
    const index = year * 12 + month - 1 + by, y = Math.floor(index / 12), m = index % 12 + 1;
    const day = monthKey(y, m) === today.slice(0, 7) ? today : monthKey(y, m) + '-01';
    calendarMonth = {year: y, month: m}; calendarSelected = day; render();
  };
  // On a phone the words beside the arrows and above the two selects are hidden, so the four fit on one line.
  const arrow = (id, mark, words, before) => {
    const button = append(nav, 'button', 'tiny-button cal-step'); button.type = 'button'; button.id = id;
    button.setAttribute('aria-label', words); tip(button, words);
    if (before) button.append(icon(mark, 'cal-arrow'));
    append(button, 'span', 'cal-step-words', words);
    if (!before) button.append(icon(mark, 'cal-arrow'));
    return button;
  };
  const prev = arrow('calendar-prev', 'chevron-left', '上个月', true);
  prev.disabled = key <= '1901-01';
  const field = (caption, id, from, to, value) => {
    const label = append(nav, 'label', 'cal-field');
    append(label, 'span', 'cal-caption', caption);
    const box = append(label, 'select'); box.id = id;
    for (let n = from; n <= to; n++) {const option = append(box, 'option', null, String(n)); option.value = String(n);}
    box.value = String(value);
    return box;
  };
  const yearBox = field('公历年份', 'calendar-year', 1901, 2099, year);
  const monthBox = field('公历月份', 'calendar-month', 1, 12, month);
  const next = arrow('calendar-next', 'chevron-right', '下个月', false);
  next.disabled = key >= '2099-12';
  // A button pressed keeps its focus through the redraw; at either end of the range it passes to the year.
  prev.dataset.focusFallback = next.dataset.focusFallback = 'calendar-year';
  prev.addEventListener('click', () => step(-1));
  next.addEventListener('click', () => step(1));
  const pick = () => {
    const y = Number(yearBox.value), m = Number(monthBox.value);
    calendarMonth = {year: y, month: m}; calendarSelected = monthKey(y, m) === today.slice(0, 7) ? today : monthKey(y, m) + '-01';
    setTimeout(render);  // not inside the change handler: the redraw would remove the select while it reports
  };
  yearBox.addEventListener('change', pick); monthBox.addEventListener('change', pick);
  if (key !== today.slice(0, 7) || calendarSelected !== today) {
    const back = append(nav, 'button', 'tiny-button', '回到今天'); back.type = 'button'; back.id = 'calendar-today';
    back.addEventListener('click', () => showCalendarDay(today, true));
  }
  const links = append(result, 'div', 'cal-links');
  const ics = append(links, 'a', 'tiny-button', '全年节气 ICS 日历下载');
  const moonIcs = append(links, 'a', 'tiny-button', '节气与月相 ICS'); moonIcs.id = 'calendar-moon-ics';
  const festivalIcs = append(links, 'a', 'tiny-button', '节气与传统节令 ICS'); festivalIcs.id = 'calendar-festival-ics';
  tip(festivalIcs, '二十四节气，加上传统节日和三伏、数九各段的第一天（全天事件，附推算规则）');
  ics.href = icsHref(year, false); moonIcs.href = icsHref(year, true); festivalIcs.href = icsHref(year, false, true);
  const message = append(result, 'p', 'inline-msg');
  ics.addEventListener('click', event => {event.preventDefault(); downloadIcs(year, false, message);});
  moonIcs.addEventListener('click', event => {event.preventDefault(); downloadIcs(year, true, message);});
  festivalIcs.addEventListener('click', event => {event.preventDefault(); downloadIcs(year, false, message, true);});
  const data = calendarMonths[key];
  if (!data || data.error) {
    if (!data) {
      ensureCalendarMonth(year, month);
      // While the month loads, keyboard focus waits here, so Page Up / Page Down keep paging instead of scrolling.
      const wait = append(result, 'p', 'field-help', '正在排出这个月的农历、日柱和节气…'); wait.id = 'calendar-loading'; wait.tabIndex = -1;
      wait.addEventListener('keydown', event => {
        if (event.key !== 'PageUp' && event.key !== 'PageDown') return;
        event.preventDefault();
        const index = year * 12 + month - 1 + (event.key === 'PageUp' ? -1 : 1), y = Math.floor(index / 12), m = index % 12 + 1;
        const day = Math.min(Number((calendarSelected || '').slice(8)) || 1, monthLength(y, m));
        showCalendarDay(monthKey(y, m) + '-' + String(day).padStart(2, '0'), true);
      });
      if (calendarFocus) wait.focus();
      calendarSkeleton(year, month, today);
    }
    else {
      append(result, 'p', 'inline-msg', '这个月暂时算不出来：' + data.error);
      const retry = append(result, 'button', 'tiny-button', '重试'); retry.type = 'button'; retry.id = 'calendar-retry';
      retry.addEventListener('click', () => {delete calendarMonths[key]; render();});
    }
    renderLunarInverseSection();
    return;
  }
  calendarResult = data;
  prefetchCalendarMonths(year, month);
  if (!calendarSelected || calendarSelected.slice(0, 7) !== key) calendarSelected = key + '-01';
  // The month at a glance: the lunar months it spans and the solar terms in it, with the month pillar a jie opens.
  const head = append(result, 'div', 'cal-head');
  const name = append(head, 'h4', 'cal-title', calendarMonthTitle(year, month)); name.dataset.noI18n = ''; name.id = 'calendar-title';
  const first = data.days[0].lunar, last = data.days[data.days.length - 1].lunar;
  const span = append(head, 'p', 'cal-span');
  texts(span, '农历', ' ');
  append(span, 'span', null, yearPillarOf(first.year) + (first.year !== last.year ? '–' + yearPillarOf(last.year) : '') + ' · '
    + lunarDateText(first) + ' – ' + lunarDateText(last)).dataset.noI18n = '';
  const terms = append(head, 'div', 'cal-terms'); terms.id = 'calendar-terms';
  data.days.forEach(d => d.solar_terms.forEach(t => {
    const chip = append(terms, 'button', 'cal-term-chip' + (JIE_BRANCH[t.name] ? ' is-jie' : '')); chip.type = 'button';
    append(chip, 'b', null, t.name);
    chip.append(' ' + t.time_china.slice(5, 10).replace('-', '/') + ' ' + t.time_china.slice(11, 16));
    const pillar = jieMonthPillar(t.name, d.date);
    if (pillar) {chip.append(' · '); texts(chip, '月柱', ' ', pillar);}
    chip.addEventListener('click', () => showCalendarDay(d.date, true));
  }));
  // The festivals of the month and the fu periods and nines that begin in it, each a way to its day.
  const starts = data.days.flatMap(d => marksOf(d).filter(m => m.kind === 'festival' || seasonStart(m)).map(m => ({d, m})));
  if (starts.length) {
    const row = append(head, 'div', 'cal-terms cal-marks'); row.id = 'calendar-marks';
    starts.forEach(({d, m}) => {
      const chip = append(row, 'button', 'cal-term-chip ' + (m.kind === 'festival' ? 'is-festival' : 'is-season')); chip.type = 'button';
      append(chip, 'b', null, m.name);
      chip.append(' ' + d.date.slice(5).replace('-', '/'));
      chip.addEventListener('click', () => showCalendarDay(d.date, true));
    });
  }
  // The grid: Monday first, a button per day; arrow keys move the pick a day or a week, Page Up / Page Down a month.
  const table = append(result, 'table', 'cal-grid'); table.id = 'calendar-grid';
  table.setAttribute('role', 'grid'); table.setAttribute('aria-labelledby', 'calendar-title');
  const hr = append(append(table, 'thead'), 'tr');
  const lang = calLang();
  WEEKDAYS.full.forEach((full, i) => {
    const th = append(hr, 'th', i > 4 ? 'is-weekend' : null); th.scope = 'col'; tip(th, full);
    const short = append(th, 'abbr', null, weekdayCell(i, lang));
    short.dataset.noI18n = ''; tip(short, calT(full));
  });
  const body = append(table, 'tbody');
  const lead = (new Date(Date.UTC(year, month - 1, 1)).getUTCDay() + 6) % 7;
  let row = append(body, 'tr');
  for (let i = 0; i < lead; i++) append(row, 'td', 'cal-blank');
  const move = (day, by) => showCalendarDay(shiftDate(day, by), true);
  data.days.forEach((d, i) => {
    if ((lead + i) % 7 === 0 && i) row = append(body, 'tr');
    const cell = append(row, 'td', 'cal-cell'); cell.setAttribute('role', 'gridcell');
    const words = calendarCellText(d), weekend = (lead + i) % 7 > 4;
    const button = append(cell, 'button', 'cal-day cal-' + words.kind + (weekend ? ' is-weekend' : '') + (d.date === today ? ' is-today' : '')
      + (d.date === calendarSelected ? ' is-selected' : '')); button.type = 'button'; button.id = 'calendar-day-' + d.date;
    button.tabIndex = d.date === calendarSelected ? 0 : -1; button.dataset.noI18n = '';
    cell.setAttribute('aria-selected', String(d.date === calendarSelected));
    if (d.date === today) button.setAttribute('aria-current', 'date');
    button.setAttribute('aria-label', [d.date, calT('星期' + d.weekday), calT('农历') + ' ' + lunarDateText(d.lunar), calT('日柱') + ' ' + d.day_pillar,
      ...d.solar_terms.map(t => termText(t.name) + ' ' + t.time_china.slice(11, 16)), ...marksOf(d).map(markText)].join(' · '));
    append(button, 'span', 'cal-num', String(Number(d.date.slice(8))));
    append(button, 'span', 'cal-lunar', words.text).dataset.noI18n = '';
    if (words.also) append(button, 'span', 'cal-also', words.also).dataset.noI18n = '';
    const gz = append(button, 'span', 'cal-gz'); gz.dataset.noI18n = '';
    append(gz, 'span', stemClass(d.day_pillar[0]), d.day_pillar[0]); append(gz, 'span', branchClass(d.day_pillar[1]), d.day_pillar[1]);
    button.addEventListener('click', () => showCalendarDay(d.date, document.activeElement === button));
    button.addEventListener('keydown', event => {
      const by = {ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7}[event.key];
      if (by) {event.preventDefault(); move(d.date, by); return;}
      if (event.key === 'Home' || event.key === 'End') {
        event.preventDefault(); move(d.date, event.key === 'Home' ? -((lead + i) % 7) : 6 - (lead + i) % 7); return;
      }
      if (event.key === 'PageUp' || event.key === 'PageDown') {
        event.preventDefault();
        const index = year * 12 + month - 1 + (event.key === 'PageUp' ? -1 : 1), y = Math.floor(index / 12), m = index % 12 + 1;
        showCalendarDay(monthKey(y, m) + '-' + String(Math.min(Number(d.date.slice(8)), monthLength(y, m))).padStart(2, '0'), true);
      }
    });
  });
  while (row.children.length < 7) append(row, 'td', 'cal-blank');
  // Keyboard moves focus with the pick, also after a month that had to load first, unless focus went elsewhere.
  const away = document.activeElement && document.activeElement !== document.body && !result.contains(document.activeElement);
  if (calendarFocus && !away) {calendarFocus = false; const button = $('#calendar-day-' + calendarSelected); if (button) button.focus();}
  calendarFocus = false;
  result.append(calendarDetail(data.days.find(x => x.date === calendarSelected) || data.days[0], today));
  textExport(result, 'calendar-text', () => calendarText(year, month, data), 'xuanshu-calendar-' + key + '.txt', '整月的农历、日柱与节气，按中国标准时间',
    () => calendarExportRows(calendarRows(data, '节气（中国标准时间）', true)));
  renderLunarInverseSection();
  note(result, data.notes.join(' '));
}
// 建除值日 as a calendar: a week per row, Monday first, the officer of each day large. Picking an officer marks
// its days and dims the rest (nothing is left out), and a jie day names the other officer of that day.
let officerMark = '', officerView = 'grid';
const DAY_OFFICER_ORDER = [...'建除满平定执破危成收开闭'];
// The noon officer is one of the two on a jie day: the one before the term when it falls after noon, the one after it
// when it falls before. The other one is what the day adds.
function officerJie(d) {
  const j = d.jie_on_date, after = d.officer === j.officer_before, t = j.time_china;
  // time_china is UTC+8 while 1912–1928 days follow the Beijing meridian: a term just before that midnight reads as the next day.
  const time = t.slice(0, 10) === d.date ? t.slice(11, 16) : t.slice(5, 10).replace('-', '/') + ' ' + t.slice(11, 16);
  return {name: j.name, time, after, other: after ? j.officer_after : j.officer_before};
}
// English officer names are a pinyin and a gloss, Po (Destruction); a day cell keeps the pinyin.
const officerShort = o => calLang() === 'en' ? calT(o).replace(/\s*\([^)]*\)$/, '') : o;
// A jie line: compact in a cell (17:52 → 开 after the term, 成 → 04:02 before it), with the words for screen readers.
function officerJieText(parent, d, compact) {
  const jie = officerJie(d);
  if (!compact) {texts(parent, termText(jie.name), ' ', jie.time, ' · ', jie.after ? '节后' : '节前', ' '); append(parent, 'b', null, jie.other); return;}
  tip(parent, termText(jie.name) + ' ' + jie.time);
  const shown = append(parent, 'span', 'of-jie-short'); shown.setAttribute('aria-hidden', 'true'); shown.dataset.noI18n = '';
  append(shown, 'span', 'of-jie-name', termText(jie.name, true));
  const swap = append(shown, 'span', 'of-jie-swap'), other = elt('b', null, officerShort(jie.other));
  tip(other, calT(jie.other));
  if (jie.after) swap.append(jie.time + ' → ', other); else swap.append(other, ' → ' + jie.time);
  officerJieText(append(parent, 'span', 'visually-hidden'), d, false);
}
// Monday-first weekday headers shared by the week calendars.
function weekHeader(table) {
  const head = append(append(table, 'thead'), 'tr'), lang = calLang();
  WEEKDAYS.full.forEach((full, i) => {
    const th = append(head, 'th', i > 4 ? 'is-weekend' : null); th.scope = 'col';
    const short = append(th, 'abbr', null, weekdayCell(i, lang));
    short.dataset.noI18n = ''; tip(short, calT(full));
  });
}
// The day number of a week-calendar cell: month/day on the first cell and on the first of a month.
function weekDateLabel(parent, date, first) {
  const [, m, d] = date.split('-').map(Number);
  append(parent, 'span', 'of-date', first || d === 1 ? m + '/' + d : String(d));
}
function renderDayOfficers() {
  title(result,'建除十二值日','节令月支 × 日支 · 仅传统标签，不给吉凶或宜忌结论');
  const row=append(result,'div','inline-control');
  const start=createInput('查询起始日（北京时间）','date',officerDraft.start_date,row);
  start.id='officer-date';start.min='1901-01-01';start.max='2099-12-31';
  const count=append(append(row,'label',null,'查询长度'),'select');count.id='officer-days';
  [7,14,30,60,90].forEach(x=>{const op=texts(append(count,'option'),x,' 天');op.value=String(x);});count.value=String(officerDraft.days);
  keepTyped(start,count);
  const query=()=>{
    const draft=officerDraft;
    officerPending=true;officerError='';
    postJSON('/api/day-officers',{start_date:draft.start_date,days:draft.days,filter_officers:[]})
      .then(data=>{if(officerDraft===draft)officerResult=data;}).catch(e=>{if(officerDraft===draft)officerError='查询失败：'+e.message;})
      .finally(()=>{if(officerDraft===draft){officerPending=false;if(active==='officers')render();}});
  };
  // Nothing here depends on the chart, so the coming days are listed as soon as the tool opens.
  if(!officerResult&&!officerPending&&!officerError)query();
  const run=append(row,'button',null,'查询值日');run.id='officer-run';run.type='button';run.disabled=officerPending;
  append(result,'p','inline-msg',officerError);
  run.addEventListener('click',()=>{
    officerDraft={start_date:start.value,days:Number(count.value)};
    query();render();
  });
  append(result,'p','field-help','查询按北京时间正午取值；交节当天另写交节时刻和另一个值日。');
  if(officerPending)append(result,'p','field-help','正在查询…');
  if(!officerResult){if(officerPending)loadingGhost(result,'month');return;}
  const days = officerResult.days, first = days[0], last = days[days.length - 1];
  if (!days.length) return;
  const tags = append(result, 'div', 'meta-tags');
  texts(append(tags, 'span'), first.date, ' – ', last.date);
  const branches = [...new Set(days.flatMap(d => d.jie_on_date ? [d.month_branch_at_noon, d.jie_on_date.month_branch_after] : [d.month_branch_at_noon]))];
  texts(append(tags, 'span'), '正午月建', ' ', branches.join(' → '));
  append(tags, 'span', null, '不对日期好坏打分');
  // One chip per officer in cycle order with its count in the range; a chip marks its days.
  const legend = append(result, 'div', 'of-legend'); legend.id = 'officer-legend';
  legend.setAttribute('role', 'group'); legend.setAttribute('aria-label', '突出显示值日');
  const counts = {}; days.forEach(d => {counts[d.officer] = (counts[d.officer] || 0) + 1;});
  [''].concat(DAY_OFFICER_ORDER).forEach(o => {
    const chip = append(legend, 'button', 'of-chip' + (officerMark === o ? ' active' : '')); chip.type = 'button';
    chip.id = 'officer-mark-' + (o ? DAY_OFFICER_ORDER.indexOf(o) : 'all'); chip.setAttribute('aria-pressed', String(officerMark === o));
    append(chip, 'b', null, o || '全部');
    if (o) texts(append(chip, 'small'), '×', counts[o] || 0);
    chip.addEventListener('click', () => {officerMark = o; render();});
  });
  const marks = d => officerMark && (d.officer === officerMark || (d.jie_on_date && officerJie(d).other === officerMark));
  if (officerMark) {
    const n = days.filter(marks).length, part = days.filter(d => d.officer !== officerMark && marks(d)).length;
    const line = countText(texts(append(result, 'p', 'of-summary'), '突出显示', ' ', officerMark, ' · '), n, ' 天');
    if (part) {texts(line, ' · ', '其中', ' '); countText(line, part, ' 天'); texts(line, ' ', '只在交节前或交节后');}
  }
  const views = append(result, 'div', 'layer-modes of-views');
  views.setAttribute('role', 'group'); views.setAttribute('aria-label', '显示方式');
  [['grid', '日历'], ['list', '列表']].forEach(([key, name]) => {
    const button = append(views, 'button', 'layer-btn' + (officerView === key ? ' active' : ''), name);
    button.type = 'button'; button.id = 'officer-view-' + key; button.setAttribute('aria-pressed', String(officerView === key));
    button.addEventListener('click', () => {officerView = key; render();});
  });
  const today = localToday();
  // A day marked only for the officer before or after its term: that officer is the marked one, not the noon one.
  const markClass = d => !officerMark ? '' : !marks(d) ? ' is-dim' : d.officer === officerMark ? ' is-mark' : ' is-mark is-mark-jie';
  if (officerView === 'grid') {
    const wrap = append(result, 'div', 'of-wrap');
    const table = append(wrap, 'table', 'of-grid'); table.id = 'officer-grid';
    append(table, 'caption', 'visually-hidden', '建除十二值日');
    weekHeader(table);
    const body = append(table, 'tbody');
    let tr = null;
    const cells = Array(weekdayIndex(first.date)).fill(null).concat(days);
    while (cells.length % 7) cells.push(null);
    cells.forEach((d, i) => {
      if (i % 7 === 0) tr = append(body, 'tr');
      if (!d) {append(tr, 'td', 'of-blank'); return;}
      const td = append(tr, 'td', 'of-day' + (d.date === today ? ' is-today' : '') + (d.jie_on_date ? ' is-jie' : '') + markClass(d));
      td.id = 'officer-day-' + d.date;
      weekDateLabel(td, d.date, i === weekdayIndex(first.date));
      if (d.date === today) {td.setAttribute('aria-current', 'date'); append(td, 'span', 'visually-hidden', '今天');}
      const gz = append(td, 'b', 'of-gz'); gz.dataset.noI18n = '';
      append(gz, 'span', stemClass(d.day_pillar[0]), d.day_pillar[0]); append(gz, 'span', branchClass(d.day_pillar[1]), d.day_pillar[1]);
      const officer = append(td, 'span', 'of-officer', officerShort(d.officer)); officer.dataset.noI18n = ''; tip(officer, calT(d.officer));
      if (d.jie_on_date) officerJieText(append(td, 'small', 'of-jie'), d, true);
    });
    append(result, 'p', 'field-help', '一行一周，从星期一开始；格子里是日期、日干支和正午的值日，今天的日期填色。交节当天另写节气和交节时刻（北京时间）：「17:52 → 开」是交节后轮到开，「成 → 04:02」是交节前为成。');
  } else {
    const table=append(append(result,'div','table-wrap'),'table','data-table of-list'); table.id = 'officer-list';
    const hr=append(append(table,'thead'),'tr');
    ['公历日','日干支','正午月建','十二值日','交节'].forEach(x=>append(hr,'th',null,x));
    const body=append(table,'tbody');
    days.forEach(d=>{
      const tr=append(body,'tr', markClass(d).trim() || null);
      [d.date,d.day_pillar,d.month_branch_at_noon,d.officer].forEach(x=>append(tr,'td',null,x));
      if (d.date === today) {tr.setAttribute('aria-current', 'date'); append(tr.firstChild, 'small', 'of-today', '今天');}
      const jie = append(tr, 'td');
      if (d.jie_on_date) officerJieText(jie, d, false); else jie.textContent = '—';
    });
  }
  officerResult.limitations.forEach(x=>note(result,x));
}
let dateScanResult = null;
let dateScanFingerprint = null;
const dateScanSlot = requestSlot();
// The scan depends on the birth fields (natal filter) and the zone (hour charts).
function dateScanStamp(natal, hours, input = readInput()) {
  return JSON.stringify({birth: natal ? input : null, timezone: hours ? input.timezone : null});
}
function dateScanStale(input) {
  return !!dateScanResult && dateScanFingerprint !== dateScanStamp(dateScanResult.criteria.exclude_natal_clash, dateScanResult.criteria.hours.length > 0, input);
}
// No criteria are preselected: every exclusion is the user's own choice.
let dateScanDraft = {start_date: localToday(), days: 30, include:[], exclude:[], skipJie:false, natal:false, hours:''};
// The twelve officers as one row of chips, each with three states: no condition, keep (✓) or exclude (✕); a press moves
// it on to the next. Kept officers are the only ones a scan lists (none kept: any officer); excluded ones are dropped.
// Each chip is a toggle button, pressed while it sets a condition, its state also said in words for screen readers.
const OFFICER_STATES = {any: ['不限', ''], keep: ['保留', '✓'], drop: ['排除', '✕']};
const OFFICER_NEXT = {any: 'keep', keep: 'drop', drop: 'any'};
const officerState = o => dateScanDraft.include.includes(o) ? 'keep' : dateScanDraft.exclude.includes(o) ? 'drop' : 'any';
function officerChips() {
  const box = append(result, 'div', 'ds-officers'); box.id = 'scan-officers';
  box.setAttribute('role', 'group'); box.setAttribute('aria-labelledby', 'scan-officers-label'); box.setAttribute('aria-describedby', 'scan-officers-help');
  const head = append(box, 'div', 'ds-officers-head');
  append(head, 'strong', null, '十二值日').id = 'scan-officers-label';
  append(head, 'span', 'small-text', '点一下只保留（✓），再点排除（✕），第三下恢复不限；一个都不保留时不限值日。').id = 'scan-officers-help';
  const reset = append(head, 'button', 'tiny-button', '全部恢复不限'); reset.type = 'button'; reset.id = 'scan-officers-reset';
  reset.dataset.focusFallback = 'scan-officer-0';
  const list = append(box, 'div', 'ds-officer-list');
  const shows = DAY_OFFICER_ORDER.map((o, i) => {
    const chip = append(list, 'button', 'ds-officer'); chip.type = 'button'; chip.id = 'scan-officer-' + i; chip.dataset.officer = o;
    const mark = append(chip, 'span', 'ds-officer-mark'); mark.setAttribute('aria-hidden', 'true');
    append(chip, 'span', 'ds-officer-name', o);
    chip.append(' ');
    const said = append(chip, 'span', 'visually-hidden');
    const show = () => {
      const state = officerState(o);
      chip.dataset.state = state; chip.setAttribute('aria-pressed', String(state !== 'any'));
      mark.textContent = OFFICER_STATES[state][1]; said.textContent = OFFICER_STATES[state][0];
    };
    chip.addEventListener('click', () => {
      const next = OFFICER_NEXT[officerState(o)], keep = new Set(dateScanDraft.include), drop = new Set(dateScanDraft.exclude);
      keep.delete(o); drop.delete(o);
      if (next === 'keep') keep.add(o); else if (next === 'drop') drop.add(o);
      dateScanDraft = {...dateScanDraft, include: DAY_OFFICER_ORDER.filter(x => keep.has(x)), exclude: DAY_OFFICER_ORDER.filter(x => drop.has(x))};
      show(); showReset();
      // The officer's name as its chip shows it in the interface language (Jian (Establish) in English).
      announce(calT(o) + ' ' + calT(OFFICER_STATES[next][0]));
    });
    show();
    return show;
  });
  const showReset = () => {reset.disabled = !dateScanDraft.include.length && !dateScanDraft.exclude.length;};
  reset.addEventListener('click', () => {
    dateScanDraft = {...dateScanDraft, include: [], exclude: []};
    shows.forEach(show => show()); showReset();
    announce(calT('十二值日全部恢复不限'));
    $('#scan-officer-0').focus();
  });
  showReset();
}
function renderDateScan() {
  title(result,'择日择时','按你选的传统条件筛选候选日，可附加每个候选日指定时刻的时家奇门盘 · 按日期排列，不打吉凶分');
  const row=append(result,'div','inline-control');
  const start=createInput('起始日','date',dateScanDraft.start_date,row);start.id='scan-date';start.min='1901-01-01';start.max='2099-12-31';
  const count=append(append(row,'label',null,'扫描天数'),'select');count.id='scan-days';
  [7,14,30,60,93].forEach(x=>{const op=texts(append(count,'option'),x,' 天');op.value=String(x);});count.value=String(dateScanDraft.days);
  const hours=createInput('候选时刻（选填，逗号分隔，如 09:00,15:00）','text',dateScanDraft.hours,row);hours.id='scan-hours';hours.maxLength=40;
  officerChips();
  const opts=append(result,'div','consult-shortcuts');
  const jl=append(opts,'label','check-line');const jie=append(jl,'input');jie.type='checkbox';jie.id='scan-skip-jie';jie.checked=dateScanDraft.skipJie;jl.append(' 排除交节当天');
  const nl=append(opts,'label','check-line');const natal=append(nl,'input');natal.type='checkbox';natal.id='scan-natal';natal.checked=dateScanDraft.natal;nl.append(' 排除与本命年支、日支相冲的日子');
  const run=append(opts,'button','scan-run','扫描候选日');run.id='scan-run';run.type='button';
  const msg=append(result,'p','inline-msg');
  // The draft follows every edit, so choosing a candidate or switching views keeps what was typed but not yet scanned.
  // The officers' states are written into the draft by their chips as they are pressed.
  const sync=()=>{dateScanDraft={...dateScanDraft,start_date:start.value,days:Number(count.value),skipJie:jie.checked,natal:natal.checked,hours:hours.value};};
  [start,hours].forEach(x=>x.addEventListener('input',sync));
  [count,opts].forEach(x=>x.addEventListener('change',sync));
  run.addEventListener('click',async()=>{
    sync();
    const payload={start_date:dateScanDraft.start_date,days:dateScanDraft.days,include_officers:dateScanDraft.include,exclude_officers:dateScanDraft.exclude,
      exclude_jie_boundary_days:dateScanDraft.skipJie,hours:dateScanDraft.hours.split(/[,，\s]+/).filter(Boolean),timezone:$('#timezone').value};
    if(dateScanDraft.natal){payload.birth=readInput();if(payload.birth.longitude===null)delete payload.birth.longitude;payload.exclude_natal_clash=true;}
    msg.textContent='';
    const stamp=dateScanStamp(dateScanDraft.natal,payload.hours.length>0);
    runSlot(dateScanSlot,JSON.stringify([stamp,payload]),signal=>postJSON('/api/date-scan',payload,signal),
      data=>{dateScanResult=data;dateScanFingerprint=stamp;render();},{button:run,message:msg,failed:'扫描失败：'});
  });
  slotStatus(dateScanSlot,run,msg,'','扫描失败：');
  if(dateScanStale()){dateScanResult=null;dateScanFingerprint=null;append(result,'p','info-inline','出生参数或时区已更改，旧的扫描结果已清除，请重新扫描。');return;}
  if(!dateScanResult){
    append(result,'p','info-inline','先选条件再扫描。结果只是传统标签筛选，最终取舍以现实安排为准。');
    emptyPreview(result,run,['公历日与农历','日干支','十二值日','是否与本命相冲','候选时刻的时家奇门盘'],['table'],dateScanSlot.pending!==null);
    return;
  }
  renderDateScanResult(dateScanResult);
}
// The scan as a week calendar over the whole range: candidates stand out and open their detail (lunar date, clashes,
// the jie and the hour Qimen charts) below; every dropped day says which filter dropped it, and days after a truncated
// scan say they were not scanned. The candidate list stays as the list view.
let dateScanView = 'grid', dateScanPick = '';
const SCAN_REASONS = {officer_not_included: '值日不在保留中', officer_excluded: '排除的值日', jie_boundary: '交节当天', natal_clash: '与本命相冲'};
// Phone-width cells have room for two characters.
const SCAN_REASONS_SHORT = {officer_not_included: '未选', officer_excluded: '排除', jie_boundary: '交节', natal_clash: '相冲'};
function renderDateScanResult(r) {
  const unscanned = r.truncated && r.scanned_through ? Math.max(0, (Date.parse(shiftDate(r.range_start, r.requested_days)) - Date.parse(r.scanned_through)) / 86400000 - 1) : 0;
  meta(result, [`候选 ${r.candidates.length} 日`, r.truncated ? '结果已达上限' : '按日期排列']);
  const legend = append(result, 'div', 'ds-legend'); legend.id = 'scan-legend';
  texts(append(legend, 'span', 'ds-key is-pick'), '候选日', ' ×', r.candidates.length);
  Object.entries(SCAN_REASONS).forEach(([key, name]) => {if (r.excluded_counts[key]) texts(append(legend, 'span', 'ds-key is-out'), name, ' ×', r.excluded_counts[key]);});
  if (unscanned) texts(append(legend, 'span', 'ds-key is-out'), '未扫描', ' ×', unscanned);
  const views = append(result, 'div', 'layer-modes of-views');
  views.setAttribute('role', 'group'); views.setAttribute('aria-label', '显示方式');
  [['grid', '日历'], ['list', '列表']].forEach(([key, name]) => {
    const button = append(views, 'button', 'layer-btn' + (dateScanView === key ? ' active' : ''), name);
    button.type = 'button'; button.id = 'scan-view-' + key; button.setAttribute('aria-pressed', String(dateScanView === key));
    button.addEventListener('click', () => {dateScanView = key; render();});
  });
  // The lunar year by its pillar and the month and day in the interface language, as on the calendar page.
  const lunarText = (parent, c) => {append(parent, 'span', null, yearPillarOf(c.lunar_date.year) + ' · ' + lunarDateText(c.lunar_date)).dataset.noI18n = '';};
  const clashText = c => c.natal_clashes.map(x => x.day_branch + '冲' + x.natal_branch).join('、');
  const chartLine = h => `${h.dun}${h.bureau}局`;
  if (dateScanView === 'grid') {
    const byDate = new Map(r.candidates.map(c => [c.date, {pick: true, d: c}]).concat(r.excluded_days.map(d => [d.date, {pick: false, d}])));
    if (!byDate.has(dateScanPick) || !byDate.get(dateScanPick).pick) dateScanPick = r.candidates.length ? r.candidates[0].date : '';
    const table = append(append(result, 'div', 'of-wrap'), 'table', 'of-grid ds-grid'); table.id = 'scan-grid';
    append(table, 'caption', 'visually-hidden', '择日择时');
    weekHeader(table);
    const body = append(table, 'tbody'), today = localToday();
    const dates = Array.from({length: r.requested_days}, (_, i) => shiftDate(r.range_start, i));
    const cells = Array(weekdayIndex(r.range_start)).fill(null).concat(dates);
    while (cells.length % 7) cells.push(null);
    let tr = null;
    cells.forEach((date, i) => {
      if (i % 7 === 0) tr = append(body, 'tr');
      if (!date) {append(tr, 'td', 'of-blank'); return;}
      const entry = byDate.get(date), first = i === weekdayIndex(r.range_start);
      const td = append(tr, 'td', 'of-day ds-day' + (date === today ? ' is-today' : '') + (entry && entry.pick ? ' is-pick' : ' is-dim') + (entry && entry.d.jie_on_date ? ' is-jie' : ''));
      td.id = 'scan-day-' + date;
      if (date === today) td.setAttribute('aria-current', 'date');
      if (!entry) {weekDateLabel(td, date, first); append(td, 'span', 'ds-reason is-unscanned', '未扫描'); return;}
      const d = entry.d, box = entry.pick ? append(td, 'button', 'ds-pick') : td;
      if (entry.pick) {
        box.type = 'button'; box.id = 'scan-pick-' + date; box.setAttribute('aria-pressed', String(date === dateScanPick));
        if (date === dateScanPick) td.classList.add('is-selected');
        box.addEventListener('click', () => {dateScanPick = date; render(); const panel = $('#scan-detail'); if (panel) panel.scrollIntoView({block: 'nearest'});});
      }
      weekDateLabel(box, date, first);
      const gz = append(box, 'b', 'of-gz'); gz.dataset.noI18n = '';
      append(gz, 'span', stemClass(d.day_pillar[0]), d.day_pillar[0]); append(gz, 'span', branchClass(d.day_pillar[1]), d.day_pillar[1]);
      const officer = append(box, 'span', 'of-officer', officerShort(d.officer)); officer.dataset.noI18n = ''; tip(officer, calT(d.officer));
      if (d.jie_on_date) officerJieText(append(box, 'small', 'of-jie'), d, true);
      if (!entry.pick) {
        const why = append(box, 'span', 'ds-reason', SCAN_REASONS[d.reason]);
        if (d.reason === 'natal_clash') why.append(' ' + clashText(d));
        append(box, 'span', 'ds-reason-short', SCAN_REASONS_SHORT[d.reason]);
        return;
      }
      if (d.natal_clashes.length) append(box, 'span', 'ds-clash', clashText(d));
      if (d.hour_charts.length) {
        const hours = append(box, 'span', 'ds-hours');
        d.hour_charts.forEach(h => {const line = texts(append(hours, 'span'), h.local_time, ' '); append(line, 'span', 'ds-hour-bureau', chartLine(h));});
      }
    });
    append(result, 'p', 'field-help', '一行一周，从星期一开始。候选日可以点开，下方列出它的农历、相冲、交节和时家奇门盘；变淡的日子写着把它排除的条件。');
    const pick = r.candidates.find(c => c.date === dateScanPick);
    if (pick) renderDateScanDetail(pick, r, lunarText, clashText, chartLine);
  } else {
    const table = append(append(result, 'div', 'table-wrap'), 'table', 'data-table'); table.id = 'scan-list';
    const hr = append(append(table, 'thead'), 'tr');
    ['公历日', '农历', '日干支', '值日', '本命相冲', '时家奇门'].forEach(x => append(hr, 'th', null, x));
    const body = append(table, 'tbody');
    r.candidates.forEach(c => {
      const tr = append(body, 'tr');
      const qimen = c.hour_charts.map(h => `${h.local_time} ${chartLine(h)} 值符${h.zhi_fu_star} 值使${h.zhi_shi_door}`).join('；') || '—';
      append(tr, 'td', null, c.date); lunarText(append(tr, 'td'), c); append(tr, 'td', null, c.day_pillar);
      const officer = append(tr, 'td', null, c.officer);
      if (c.jie_on_date) officerJieText(append(officer, 'small', 'ds-jie-line'), c, false);
      [clashText(c) || '—', qimen].forEach(x => append(tr, 'td', null, x));
    });
  }
  if (!r.candidates.length) append(result, 'p', 'feature-note', '没有满足全部条件的日子，可以放宽条件或延长扫描天数。');
  if (unscanned) {
    const more = append(result, 'p', 'feature-note', '候选日或时家奇门盘已达上限，后面的日子没有扫描；可以缩短范围、减少候选时刻，或从最后扫描的日子之后再扫一次。');
    const next = shiftDate(r.scanned_through, 1);
    const go = append(more, 'button', 'tiny-button', '从下一天继续扫描'); go.type = 'button'; go.id = 'scan-continue';
    tip(go, next);
    go.addEventListener('click', () => {dateScanDraft = {...dateScanDraft, start_date: next}; render(); const run = $('#scan-run'); if (run) {run.focus(); run.click();}});
  }
  r.limitations.forEach(x => note(result, x));
}
// One candidate in full: the lunar date, pillar, officer and jie, natal clashes, and a card per hour chart that can be
// opened on the Qimen page at the same moment and time zone.
function renderDateScanDetail(c, r, lunarText, clashText, chartLine) {
  const panel = append(result, 'section', 'cal-detail ds-detail'); panel.id = 'scan-detail';
  texts(append(panel, 'h4', 'cal-detail-date'), c.date, ' · ', WEEKDAYS.full[weekdayIndex(c.date)]);
  const facts = append(panel, 'div', 'cal-detail-facts');
  const fact = (label, ...parts) => texts(append(facts, 'p'), label, ' ', ...parts);
  lunarText(fact('农历'), c);
  const gz = append(fact('日干支'), 'b', 'ds-gz'); gz.dataset.noI18n = '';
  append(gz, 'span', stemClass(c.day_pillar[0]), c.day_pillar[0]); append(gz, 'span', branchClass(c.day_pillar[1]), c.day_pillar[1]);
  const officer = fact('值日', c.officer);
  if (c.jie_on_date) {officer.append(' · '); officerJieText(officer, c, false);}
  if (r.criteria.natal_branches) fact('本命相冲', clashText(c) || '无');
  if (!c.hour_charts.length) {
    append(panel, 'p', 'field-help', '在「候选时刻」里填时刻（如 09:00,15:00），每个候选日都会附上这些时刻的时家奇门盘。');
    return;
  }
  const cards = append(panel, 'div', 'ds-hour-cards');
  c.hour_charts.forEach((h, i) => {
    const card = append(cards, 'div', 'ds-hour-card');
    const head = append(card, 'div', 'ds-hour-head');
    append(head, 'b', null, h.local_time); texts(append(head, 'span'), chartLine(h), ' · ', h.yuan);
    texts(append(card, 'p'), '节气', ' ', h.solar_term, ' · ', '时柱', ' ', h.hour_pillar);
    texts(append(card, 'p'), '值符', ' ', h.zhi_fu_star, ' · ', '宫', ' ', h.zhi_fu_palace);
    texts(append(card, 'p'), '值使', ' ', h.zhi_shi_door, ' · ', '宫', ' ', h.zhi_shi_palace);
    texts(append(card, 'p'), '空亡', ' ', h.void_branches.join('、'));
    const open = append(card, 'button', 'tiny-button', '在奇门页打开'); open.type = 'button'; open.id = 'scan-qimen-' + i;
    open.addEventListener('click', () => {
      qimenMoment = {mode: 'custom', custom: c.date + 'T' + h.local_time, zone: r.criteria.timezone, basis: null, lateZi: false, scan: true}; qimenResult = null; qimenFingerprint = null;
      const tab = tabs.find(t => t.dataset.tab === 'qimen');
      activateTab(tab); tab.focus();
      const run = $('#qimen-run'); if (run) run.click();
    });
  });
}
function timelineList(parent, tl, focusName, nowYear) {
  const table = append(parent, 'table', 'data-table yt-list');
  const head = append(append(table, 'thead'), 'tr');
  ['农历年', '化禄', '化权', '化科', '化忌', ...(focusName ? ['所选宫位'] : [])].forEach(t => append(head, 'th', HUA_CLASS[t] ? 'yt-' + HUA_CLASS[t] : null, t));
  const tbody = append(table, 'tbody');
  tl.entries.forEach(year => {
    const now = year.lunar_year === nowYear, row = append(tbody, 'tr', now ? 'is-now' : null);
    if (now) row.setAttribute('aria-current', 'date');
    const first = append(row, 'td', 'yt-list-year'); texts(first, year.lunar_year, ' ');
    const gz = append(first, 'b', 'yt-gz'); gz.dataset.noI18n = '';
    append(gz, 'span', stemClass(year.year_pillar[0]), year.year_pillar[0]); append(gz, 'span', branchClass(year.year_pillar[1]), year.year_pillar[1]);
    if (now) append(first, 'small', 'yt-now', '今年');
    year.transformations.forEach(t => {
      const td = append(row, 'td', t.natal_palace === focusName ? 'is-focus' : null);
      append(td, 'b', null, t.star); texts(td, ' → ', t.natal_palace);
    });
    if (focusName) append(row, 'td', null, year.focus_hits.map(t => t.star + t.type).join(' · ') || '—');
  });
  return table;
}
function renderTimeline() {
  title(result,'连续农历年四化对照','本命盘固定，叠加多个命名农历年的天干四化标签');
  if(!current){append(result,'p','info-inline','请先生成命盘。');return;}
  const row=append(result,'div','inline-control');
  ensureTodayLunarYear();
  const start=createInput('起始农历年','number',String(timelineDraft.start_lunar_year ?? defaultLunarYear()),row);start.id='timeline-start';start.min='1901';start.max='2099';
  const years=append(append(row,'label',null,'对照年数'),'select');years.id='timeline-years';
  [3,5,10,20,30].forEach(x=>{const op=texts(append(years,'option'),x,' 年');op.value=String(x);});years.value=String(timelineDraft.years);
  const focus=append(append(row,'label',null,'关注宫位'),'select');focus.id='timeline-focus';
  const all=append(focus,'option',null,'全部十二宫');all.value='';
  current.ziwei.palaces.forEach(p=>{const op=append(focus,'option',null,p.name);op.value=p.name;});focus.value=timelineDraft.focus_palace;
  keepTyped(start,years,focus);
  const run=append(row,'button',null,'生成年度轨迹');run.id='timeline-run';run.type='button';
  const msg=append(result,'p','inline-msg');
  run.addEventListener('click',async()=>{
    timelineDraft={start_lunar_year:Number(start.value),years:Number(years.value),focus_palace:focus.value};
    run.disabled=true;msg.textContent='';
    try{const data=await postForChart('/api/annual-timeline',{birth:currentInput,start_lunar_year:timelineDraft.start_lunar_year,years:timelineDraft.years,focus_palace:timelineDraft.focus_palace||null});if(data!==STALE){timelineResult=data;render();}}
    catch(e){if(msg.isConnected)msg.textContent='查询失败：'+e.message;else if(active==='timeline')render();}
    finally{run.disabled=false;}
  });
  const busy=chartSlotStatus('/api/annual-timeline',run,msg,'正在查询…','查询失败：');
  if(!timelineResult){append(result,'p','info-inline','选择起始农历年和年数，可按本命宫位查看每年的四化标记。');if(busy)loadingGhost(result,'table');return;}
  const tl = timelineResult, focusName = tl.focus_palace || '';
  const tags = append(result, 'div', 'meta-tags');
  texts(append(tags, 'span'), '农历年', ' ' + tl.start_lunar_year + '–' + (tl.start_lunar_year + tl.years - 1));
  append(tags, 'span', null, tl.school);
  const views = append(result, 'div', 'layer-modes yt-views');
  views.setAttribute('role', 'group'); views.setAttribute('aria-label', '显示方式');
  [['matrix', '宫位矩阵'], ['list', '逐年列表']].forEach(([key, name]) => {
    const button = append(views, 'button', 'layer-btn' + (timelineView === key ? ' active' : ''), name);
    button.type = 'button'; button.id = 'timeline-view-' + key; button.setAttribute('aria-pressed', String(timelineView === key));
    button.addEventListener('click', () => {timelineView = key; render();});
  });
  const nowYear = todayLunarYear;
  if (timelineView === 'matrix') {
    // Palaces down the side in their fixed order, lunar years across: each cell holds the transformations of that
    // year's stem that fall in the palace. A year header opens that year's layer on the Zi Wei chart.
    const palaces = Object.keys(tl.natal_palace_label_counts);
    const wrap = append(result, 'div', 'yt-wrap');
    const table = append(wrap, 'table', 'yt-matrix'); table.id = 'timeline-matrix';
    append(table, 'caption', 'visually-hidden', '本命十二宫逐年所落的流年四化');
    const head = append(append(table, 'thead'), 'tr');
    append(head, 'th', 'yt-corner', '本命宫位').scope = 'col';
    tl.entries.forEach(year => {
      const now = year.lunar_year === nowYear;
      const th = append(head, 'th', 'yt-year-cell' + (now ? ' is-now' : '')); th.scope = 'col';
      const open = append(th, 'button', 'yt-year'); open.type = 'button'; open.id = 'timeline-year-' + year.lunar_year;
      tip(open, '在紫微盘打开 ' + year.lunar_year + ' 年流年层');
      if (now) open.setAttribute('aria-current', 'date');
      append(open, 'small', null, String(year.lunar_year));
      const gz = append(open, 'b', 'yt-gz'); gz.dataset.noI18n = '';
      append(gz, 'span', stemClass(year.year_pillar[0]), year.year_pillar[0]); append(gz, 'span', branchClass(year.year_pillar[1]), year.year_pillar[1]);
      if (now) append(open, 'small', 'yt-now', '今年');
      open.addEventListener('click', () => {
        ziweiLayer = {mode: 'year', decade: null, year: year.lunar_year, date: null};
        activateTab(tabs.find(t => t.dataset.tab === 'ziwei'));
        announce('紫微盘已切到 ' + year.lunar_year + ' 年流年层');
      });
    });
    // The palace column stays put while the years scroll, so a year reached by the keyboard is brought out from under
    // it: the browser's own scrolling keeps clear of the column (scroll padding as wide as it, measured again whenever
    // the column changes width: laid out in the interface language, or the grid given another width), and a focused
    // year still under it or past the far edge is moved into view.
    const keepClear = () => {wrap.style.scrollPaddingInlineStart = table.querySelector('.yt-corner').offsetWidth + 'px';};
    new ResizeObserver(keepClear).observe(table.querySelector('.yt-corner'));
    wrap.addEventListener('focusin', e => {
      const cell = e.target.closest('.yt-year-cell'); if (!cell) return;
      const left = cell.offsetLeft - table.querySelector('.yt-corner').offsetWidth, right = cell.offsetLeft + cell.offsetWidth - wrap.clientWidth;
      if (wrap.scrollLeft > left) wrap.scrollLeft = left; else if (wrap.scrollLeft < right) wrap.scrollLeft = right;
    });
    const body = append(table, 'tbody');
    palaces.forEach(name => {
      const natal = current.ziwei.palaces.find(p => p.name === name);
      const tr = append(body, 'tr', name === focusName ? 'is-focus' : null);
      const th = append(tr, 'th', 'yt-palace'); th.scope = 'row';
      append(th, 'span', 'yt-palace-name', name);
      // Without the birth hour the palaces stand on a 12:00 stand-in, so their stem and branch are left out.
      if (natal && !currentHourUnknown) {const at = append(th, 'small', 'yt-branch', natal.stem + natal.branch); at.dataset.noI18n = '';}
      const count = tl.natal_palace_label_counts[name];
      if (count) texts(append(th, 'small', 'yt-count'), '×', count);
      tl.entries.forEach(year => {
        const td = append(tr, 'td', year.lunar_year === nowYear ? 'is-now' : null);
        year.transformations.filter(t => t.natal_palace === name).forEach(t => {
          const item = append(td, 'span', 'yt-hua');
          tip(huaBadge(item, t.type, 'year'), year.lunar_year + ' ' + year.year_pillar + ' · ' + t.star + t.type);
          append(item, 'span', 'yt-star', t.star);
        });
      });
    });
    const help = append(result, 'p', 'field-help yt-screen');
    append(help, 'span', null, '一列一个农历年，格子里是该年天干的四化星落在本命哪一宫，宫名下的「×」是这些年里落入该宫的次数；点年份在紫微盘打开该年的流年层。');
    if (focusName) append(help, 'span', null, '所选宫位整行加框。');
    // A wide grid cannot fit a printed page, so print carries the same years as the list.
    timelineList(append(result, 'div', 'table-wrap yt-print-list'), tl, focusName, nowYear);
  } else {
    timelineList(append(result, 'div', 'table-wrap'), tl, focusName, nowYear).id = 'timeline-list';
  }
  if (currentHourUnknown) append(result, 'p', 'field-help', '时辰不详：宫位按 12:00 占位时辰排出，落宫会随时辰变化。');
  timelineResult.limitations.forEach(x=>note(result,x));
}
registerFeature('calendar', {
  pages: {calendar: renderCalendar, officers: renderDayOfficers},
  exports: {calendar: ['历法日历', () => calendarResult], lunar_inverse: ['农历反查', () => lunarInverseResult], day_officers: ['建除值日', () => officerResult]},
});
registerFeature('date-scan', {pages: {'date-scan': renderDateScan}, exports: {date_scan: ['择日择时', () => dateScanResult]}});
registerFeature('timeline', {
  pages: {timeline: renderTimeline},
  reset() {timelineResult = null;},
  exports: {annual_timeline: ['年度轨迹', () => timelineResult]},
  autoOpen: {timeline: {button: 'timeline-run', shown: () => timelineResult, possible: () => timelineDraft.start_lunar_year !== null || !todayLunarPending, ghost: ['table']}},
});
