'use strict';
// 今日: today's calendar card and its refresh.
let todayData = null, todayKey = null, todayPending = false, todayError = '', todayBirthSkipped = false;
function todayRequest() {
  const body = {moment: localMoment(), timezone: deviceZone() || readInput().timezone};
  if (current && currentInput) body.birth = currentInput;
  return body;
}
function ensureToday(then) {
  const body = todayRequest(), key = JSON.stringify(body);
  if (todayKey === key || todayPending) return;
  todayPending = true;
  fetchAlmanac(body, true)
    .then(({result, birthSkipped}) => {todayData = result; todayError = ''; todayBirthSkipped = birthSkipped;})
    .catch(err => {todayData = null; todayError = err.message;})
    .finally(() => {todayPending = false; todayKey = key; renderTodayChip(); if (then) then();});
}
// The natal comparison is optional (a chart born after the moment is rejected), and an unrecognised
// device zone may fall back to China time: either way the plain card still shows.
async function fetchAlmanac(body, zoneFallback) {
  const tries = [body];
  if (body.birth) {const {birth, ...plain} = body; tries.push(plain);}
  if (zoneFallback && body.timezone !== 'Asia/Shanghai') tries.push(...tries.map(data => ({...data, timezone: 'Asia/Shanghai'})));
  let last = null;
  for (const data of tries) {
    try {return {result: await postJSON('/api/daily-almanac', data), birthSkipped: !!body.birth && !data.birth};}
    catch (err) {last = err;}
  }
  throw last;
}
// Another date and time picked on the card. It reuses the zone the live card already resolved, so a time
// that does not exist there (a skipped daylight-saving hour) is reported rather than moved to China time.
let todayPick = null, pickData = null, pickKey = null, pickPending = false, pickError = '', pickBirthSkipped = false;
function pickRequest() {
  const body = {moment: todayPick.date + 'T' + todayPick.time, timezone: todayData ? todayData.timezone : deviceZone() || readInput().timezone};
  if (current && currentInput) body.birth = currentInput;
  return body;
}
function shiftDate(day, days) {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}
function todayPicker(parent) {
  const bar = append(parent, 'div', 'inline-control today-picker');
  const date = createInput('日期', 'date', todayPick ? todayPick.date : localToday(), bar);
  date.id = 'today-date'; date.min = '1901-01-01'; date.max = '2099-12-31';
  const time = createInput('时间', 'time', todayPick ? todayPick.time : localMoment().slice(11, 16), bar);
  time.id = 'today-time';
  const pick = (day, clock) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day < '1901-01-01' || day > '2099-12-31' || !clock) return;
    todayPick = {date: day, time: clock}; render();
  };
  const nav = append(bar, 'div', 'today-nav');
  [['today-prev', '前一天', -1], ['today-next', '后一天', 1]].forEach(([id, label, days]) => {
    const button = append(nav, 'button', 'tiny-button', label); button.type = 'button'; button.id = id;
    button.addEventListener('click', () => pick(shiftDate(date.value || localToday(), days), time.value || '12:00'));
  });
  if (todayPick) {
    const now = append(nav, 'button', 'tiny-button', '回到此刻'); now.type = 'button'; now.id = 'today-now';
    now.addEventListener('click', () => {todayPick = null; render();});
  }
  const month = append(nav, 'button', 'tiny-button', '在月历中查看'); month.type = 'button'; month.id = 'today-calendar';
  month.addEventListener('click', () => {
    const typed = date.value, day = /^\d{4}-\d{2}-\d{2}$/.test(typed) && typed >= '1901-01-01' && typed <= '2099-12-31' ? typed : localToday();
    calendarMonth = {year: Number(day.slice(0, 4)), month: Number(day.slice(5, 7))}; calendarSelected = day; calendarFocus = true;
    activateTab(tabs.find(t => t.dataset.tab === 'calendar'));
  });
  date.addEventListener('change', () => pick(date.value, time.value || '12:00'));
  time.addEventListener('change', () => pick(date.value || localToday(), time.value));
}
// A page left open keeps the card current: refetch once the device clock reaches a new hour (the hour
// pillar and, at midnight, the date change) and whenever the page becomes visible again.
function refreshTodayIfStale() {
  if (document.hidden || todayPending || !todayKey) return;
  if (JSON.parse(todayKey).moment.slice(0, 13) === localMoment().slice(0, 13)) return;
  ensureToday(() => {if (active === 'today') render();});
}
// The same check keeps the Qimen page's 此刻 chart on the double hour now.
const minuteCheck = () => {refreshTodayIfStale(); if (!document.hidden) refreshQimenNow();};
setInterval(minuteCheck, 60000);
document.addEventListener('visibilitychange', minuteCheck);
function renderToday() {
  title(result, '今日历法', todayPick ? '所选时刻 · 历法事实 · 不打吉凶分' : '本机时间 · 历法事实 · 不打吉凶分');
  todayPicker(result);
  let t, skipped;
  if (todayPick) {
    const body = pickRequest(), key = JSON.stringify(body);
    if (pickKey !== key) {
      if (!pickPending) {
        pickPending = true;
        fetchAlmanac(body, false)
          .then(({result: data, birthSkipped}) => {pickData = data; pickError = ''; pickBirthSkipped = birthSkipped;})
          .catch(err => {pickData = null; pickError = err.message;})
          .finally(() => {pickPending = false; pickKey = key; if (active === 'today') render();});
      }
      append(result, 'p', 'field-help', '正在计算所选时刻的四柱、节气和月相…');
      loadingGhost(result, 'cards');
      return;
    }
    if (!pickData) {append(result, 'p', 'inline-msg', '所选时刻算不出来：' + pickError); return;}
    t = pickData; skipped = pickBirthSkipped;
  } else {
    if (todayKey !== JSON.stringify(todayRequest())) {
      ensureToday(() => {if (active === 'today') render();});
      if (!todayData) {append(result, 'p', 'field-help', '正在计算今天的四柱、节气和月相…'); loadingGhost(result, 'cards'); return;}
    }
    if (!todayData) {append(result, 'p', 'inline-msg', '今日历法暂时算不出来：' + todayError); return;}
    t = todayData; skipped = todayBirthSkipped;
  }
  const day = todayPick ? '当天' : '今天';
  const hero = append(result, 'section', 'today-hero');
  const date = append(hero, 'div', 'today-date');
  texts(append(date, 'small'), t.date.replace(/-/g, '/'), ' · ', WEEKDAYS.full['一二三四五六日'.indexOf(t.weekday)]);
  append(date, 'strong', 'today-lunar', t.lunar.label);
  texts(append(date, 'span', 'today-year'), t.pillars.year, ' · ', ANIMAL_YEARS[BRANCH_ORDER.indexOf(t.pillars.year[1])]);
  const grid = append(hero, 'div', 'today-pillars');
  for (const key of ['year', 'month', 'day', 'hour']) {
    const p = t.pillars[key];
    const box = append(grid, 'div', 'today-pillar' + (key === 'day' ? ' today-day' : ''));
    append(box, 'small', null, nameMap[key]);
    append(box, 'b', stemClass(p[0]), p[0]);
    append(box, 'b', branchClass(p[1]), p[1]);
  }
  const moonBox = append(hero, 'div', 'today-moon');
  moonIcon(moonBox, t.moon);
  const moonText = append(moonBox, 'div');
  append(moonText, 'strong', null, t.moon.phase);
  texts(append(moonText, 'small'), '照亮', ' ' + Math.round(t.moon.illuminated_fraction * 100) + '%');
  texts(append(moonText, 'small'), '下次满月', ' ' + clockOf(t.moon.next_full_moon));
  texts(append(moonText, 'small'), '下次新月', ' ' + clockOf(t.moon.next_new_moon));

  const term = append(result, 'section', 'today-term');
  const now = append(term, 'div', 'today-term-now');
  append(now, 'strong', null, t.solar_term.current.name);
  texts(append(now, 'small'), '已入节', ' ' + t.solar_term.current.day_number, ' 天', ' · ', '交节', ' ' + clockOf(t.solar_term.current.start));
  const track = append(term, 'div', 'today-term-track');
  track.setAttribute('role', 'progressbar'); track.setAttribute('aria-valuemin', '0'); track.setAttribute('aria-valuemax', '100');
  track.setAttribute('aria-valuenow', String(Math.round(t.solar_term.progress * 100)));
  track.setAttribute('aria-label', t.solar_term.current.name + ' → ' + t.solar_term.next.name);
  append(track, 'span', 'today-term-fill').style.width = Math.round(t.solar_term.progress * 100) + '%';
  const next = append(term, 'div', 'today-term-next');
  append(next, 'strong', null, t.solar_term.next.name);
  const until = append(next, 'small');
  if (t.solar_term.next.days_until) texts(until, String(t.solar_term.next.days_until), ' 天后'); else texts(until, day);
  texts(until, ' · ', '交节', ' ' + clockOf(t.solar_term.next.start));

  const facts = append(result, 'div', 'meta-tags today-facts');
  // The day's festivals, and the fu period or nine it is in with the day of it; each tag takes the focus and shows the
  // rule that places it (a festival's is its lunar date).
  (t.festivals || []).forEach(m => {
    const tag = append(facts, 'span', 'today-mark today-mark-' + m.kind); tag.tabIndex = 0;
    texts(tag, m.name);
    if (m.day !== undefined) append(tag, 'span', null, (calLang() === 'en' ? ', ' : ' ') + seasonDayText(m)).dataset.noI18n = '';
    const rule = m.kind === 'festival' && m.name !== '除夕' ? calT('农历') + ' ' + lunarDateText(t.lunar) : calT(m.rule);
    tip(tag, rule + (m.caution ? calT('；') + calT(m.caution) : ''));
  });
  texts(append(facts, 'span'), '建除值日', ' ' + t.day_officer.officer);
  if (t.day_officer.jie_boundary_on_date) append(facts, 'span', null, todayPick ? '当天交节，节令前后值日不同' : '今天交节，节令前后值日不同');
  texts(append(facts, 'span'), '农历本月', ' ' + t.lunar.month_days, ' 天');
  append(facts, 'span', null, t.timezone);
  const year = t.date.slice(0, 4);
  const ics = append(facts, 'a', 'today-ics', '下载本年节气与月相日历（ICS）'); ics.href = icsHref(year, true); ics.id = 'today-ics';
  const icsMessage = append(result, 'p', 'inline-msg');
  ics.addEventListener('click', event => {event.preventDefault(); downloadIcs(year, true, icsMessage);});

  append(result, 'h4', 'subheading', '与我的命盘');
  if (!t.personal && skipped) {
    append(result, 'p', 'field-help', '当前命盘的出生时间晚于此刻，不列个人对照。');
  } else if (!t.personal) {
    const empty = append(result, 'div', 'today-empty');
    append(empty, 'p', 'field-help', '生成命盘后，这里会列出今天四柱对日主的十神，以及与本命四支的六冲、六合、同支。');
    const go = append(empty, 'button', 'tiny-button', '用当前出生资料生成命盘'); go.type = 'button'; go.id = 'today-generate';
    go.addEventListener('click', () => form.requestSubmit());
  } else {
    const me = t.personal;
    const tags = [`日主 ${me.day_master}`, `虚岁 ${me.nominal_age}`];
    if (me.decade_period && me.decade_period.pillar) tags.push(`大运 ${me.decade_period.pillar}（${me.decade_period.stem_ten_god}）`);
    else if (me.decade_period) tags.push('尚未起运');
    else tags.push('选择性别后显示大运');
    meta(result, tags);
    const wrap = append(result, 'div', 'table-wrap');
    const table = append(wrap, 'table', 'data-table today-table'); table.id = 'today-table';
    const head = append(append(table, 'thead'), 'tr');
    ['', todayPick ? '当日' : '今日', '天干十神', '地支与本命'].forEach(text => {append(head, 'th', null, text).scope = 'col';});
    const body = append(table, 'tbody');
    me.today_against_natal.forEach(row => {
      const tr = append(body, 'tr');
      append(tr, 'th', null, nameMap[row.pillar_of]);
      const cell = append(tr, 'td', 'pillar-cell');
      append(cell, 'b', stemClass(row.pillar[0]), row.pillar[0]); append(cell, 'b', branchClass(row.pillar[1]), row.pillar[1]);
      stackLabel(append(tr, 'td', 'today-god dy-short'), '天干十神').append(row.stem_ten_god);
      const rel = stackLabel(append(tr, 'td', 'today-rel'), '地支与本命');
      if (!row.branch_relations.length) append(rel, 'span', 'muted', '—');
      row.branch_relations.forEach(x => {
        const chip = append(rel, 'span', 'relation-chip rel-' + {'六冲': 'clash', '六合': 'harmony', '同支': 'same'}[x.type]);
        texts(chip, x.type, ' · ', x.with, ' ' + x.natal_branch);
      });
    });
    stackTable(table);
  }
  t.limitations.forEach(text => note(result, text));
}
// A one-line today summary in the page header; it opens the full card.
function renderTodayChip() {
  const chip = $('#today-chip');
  if (!chip || !todayData) return;
  const t = todayData;
  chip.replaceChildren();
  append(chip, 'span', 'today-chip-label', '今日');
  moonIcon(chip, t.moon, 16);
  texts(chip, t.lunar.label, ' · ', t.pillars.day, ' · ', t.solar_term.current.name);
  chip.hidden = false;
}
// Month and hour stems follow from the year and day stems (五虎遁, 五鼠遁), so only those twelve are offered.
registerFeature('today', {pages: {today: renderToday}});
