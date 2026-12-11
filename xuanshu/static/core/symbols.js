'use strict';
// Shared tables and helpers: stems, branches and phases, text export and download helpers, language-aware
// calendar words, small SVG pieces and the lunar month/day lists.
const ELEMENT_CLASS = {'木':'wood','火':'fire','土':'earth','金':'metal','水':'water'};
const elementClass = name => ELEMENT_CLASS[name] ? 'el-' + ELEMENT_CLASS[name] : '';
function elementBars(parent, primary, secondary) {
  const total = Object.values(primary).reduce((a, b) => a + b, 0) || 1;
  const totalSecondary = secondary ? (Object.values(secondary).reduce((a, b) => a + b, 0) || 1) : 1;
  const bars = append(parent, 'div', 'element-bars');
  ['木','火','土','金','水'].forEach(name => {
    const row = append(bars, 'div', 'element-bar');
    append(row, 'b', elementClass(name), name);
    const track = append(row, 'div', 'element-track');
    track.setAttribute('role', 'img');
    track.setAttribute('aria-label', name + ' ' + (primary[name] || 0) + (secondary ? '；藏干 ' + (secondary[name] || 0) : ''));
    if (secondary) append(track, 'span', 'element-fill secondary bg-' + ELEMENT_CLASS[name]).style.width = Math.round((secondary[name] || 0) / totalSecondary * 100) + '%';
    append(track, 'span', 'element-fill bg-' + ELEMENT_CLASS[name]).style.width = Math.round((primary[name] || 0) / total * 100) + '%';
    // Each count and word is its own text, so 个 and 藏 translate as words.
    texts(append(row, 'small'), primary[name] || 0, ' 个', ...(secondary ? [' · 藏 ', secondary[name] || 0] : []));
  });
  if (secondary) {
    const legend = append(parent, 'div', 'element-legend');
    const a = append(legend, 'span'); append(a, 'i'); a.append('明干 + 地支本气');
    const b2 = append(legend, 'span'); append(b2, 'i', 'secondary'); b2.append('藏干（不加权）');
  }
}
function personElements(p) {
  const counts = Object.fromEntries(PHASES.split('').map(e => [e, 0]));
  PILLAR_KEYS.forEach(key => {
    const text = p.pillars[key];
    if (!text) return;
    counts[STEM_ELEMENTS[STEM_ORDER.indexOf(text[0])]] += 1;
    counts[BRANCH_ELEMENTS[BRANCH_ORDER.indexOf(text[1])]] += 1;
  });
  return counts;
}
const tenGodGroupOf = (master, element) => TEN_GOD_GROUPS[(PHASES.indexOf(element) - PHASES.indexOf(master) + 5) % 5][0];
// people: [label, person] pairs. A row per person, a column per phase; the day master's phase is outlined.
function elementMatrix(parent, people, id) {
  const table = append(append(parent, 'div', 'table-wrap'), 'table', 'data-table element-matrix'); table.id = id;
  const head = append(append(table, 'thead'), 'tr');
  append(head, 'th', null, '成员').scope = 'col';
  // The phases stay characters in every language, as in the pillars, so that the five columns fit on a phone.
  // The header's name (title and aria-label) is the translated word, for hover and for screen readers.
  PHASES.split('').forEach(e => {
    const th = append(head, 'th'); th.scope = 'col'; tip(th, e); th.setAttribute('aria-label', e);
    append(th, 'b', elementClass(e), e).dataset.noI18n = '';
  });
  const body = append(table, 'tbody');
  people.forEach(([label, p]) => {
    const tr = append(body, 'tr'), counts = personElements(p);
    const who = append(tr, 'th'); who.scope = 'row'; append(who, 'span', 'user-text', label);
    if (!p.day_master_element) append(who, 'small', 'em-note', '日主未定');
    PHASES.split('').forEach(e => {
      const n = counts[e], master = e === p.day_master_element;
      const td = append(tr, 'td', 'em-cell em-' + ELEMENT_CLASS[e] + ' em-' + Math.min(n, 4) + (master ? ' em-master' : ''));
      append(td, 'b', null, String(n));
      // 日主 and its group on lines of their own, so that a narrow cell never splits a word.
      if (master) {append(td, 'small', null, '日主'); append(td, 'small', null, '比劫');}
      else if (p.day_master_element) append(td, 'small', null, tenGodGroupOf(p.day_master_element, e));
    });
  });
}
const ELEMENT_MATRIX_HELP = '每格是该成员已知各柱的天干地支属这一五行的个数（不含藏干），小字是这一五行对该成员日主而言的十神类别；日主所在的五行加框。时辰不详不计时柱，当天交节或换日而不定的柱也不计；日柱也不定时写「日主未定」，不标十神。';
// The five phases of each person as text rows, for the text copy.
const elementRows = people => textColumns([['', ...PHASES.split('')], ...people.map(([name, p]) => {
  const counts = personElements(p);
  return [name, ...PHASES.split('').map(e => String(counts[e]))];
})]);
// Decade (大运) and annual (流年) pillars on one strip. A year opens the Zi Wei year layer for the same year.
const STEM_ELEMENTS = '木木火火土土金金水水', BRANCH_ELEMENTS = '水土木木土火火土金金土水', PHASES = '木火土金水';
const TEN_GODS = [['比肩', '劫财'], ['食神', '伤官'], ['偏财', '正财'], ['七杀', '正官'], ['偏印', '正印']];
function tenGodOf(dayStem, stem) {
  const d = STEM_ORDER.indexOf(dayStem), o = STEM_ORDER.indexOf(stem);
  const delta = (PHASES.indexOf(STEM_ELEMENTS[o]) - PHASES.indexOf(STEM_ELEMENTS[d]) + 5) % 5;
  return TEN_GODS[delta][d % 2 === o % 2 ? 0 : 1];
}
// The stem-branch of a year number: the solar year from 立春, or the lunar year from its new year.
const yearPillarOf = year => {const i = ((year - 1984) % 60 + 60) % 60; return STEM_ORDER[i % 10] + BRANCH_ORDER[i % 12];};
const stemClass = stem => elementClass(STEM_ELEMENTS[STEM_ORDER.indexOf(stem)]);
const branchClass = branch => elementClass(BRANCH_ELEMENTS[BRANCH_ORDER.indexOf(branch)]);
const STEM_ORDER = '甲乙丙丁戊己庚辛壬癸', BRANCH_ORDER = '子丑寅卯辰巳午未申酉戌亥';
// One set of names per idea, for every page: the twelve palaces from 命宫, the four transformations and the badge
// class of each (禄 / 权 / 科 / 忌; the colours live in style.css), the time bases, and gender.
const PALACE_NAMES = ['命宫', '兄弟宫', '夫妻宫', '子女宫', '财帛宫', '疾厄宫', '迁移宫', '仆役宫', '官禄宫', '田宅宫', '福德宫', '父母宫'];
const HUA_TYPES = ['化禄', '化权', '化科', '化忌'];
const HUA_CLASS = {'化禄': 'lu', '化权': 'quan', '化科': 'ke', '化忌': 'ji'};
const TIME_MODE_NAMES = {clock: '钟表时间', mean_solar: '平太阳时', apparent_solar: '真太阳时'};
const GENDER_NAMES = {male: '男', female: '女'};
// Today's lunar year comes from the calendar engine, so the default 流年 changes on the real Chinese New Year.
const FLOW_NAMES = {decade: ['运魁', '运钺', '运昌', '运曲', '运禄', '运羊', '运陀', '运马', '运鸾', '运喜'],
  year: ['流魁', '流钺', '流昌', '流曲', '流禄', '流羊', '流陀', '流马', '流鸾', '流喜']};
function flowStars(stem, branch, mode) {
  const s = STEM_ORDER.indexOf(stem), b = BRANCH_ORDER.indexOf(branch);
  const lu = [2, 3, 5, 6, 5, 6, 8, 9, 11, 0][s], luan = (15 - b) % 12;
  const kuiYue = [[1, 7], [0, 8], [11, 9], [11, 9], [1, 7], [0, 8], [1, 7], [6, 2], [3, 5], [3, 5]][s];
  const changQu = [[5, 9], [6, 8], [8, 6], [9, 5], [8, 6], [9, 5], [11, 3], [0, 2], [2, 0], [3, 11]][s];
  const places = [...kuiYue, ...changQu, lu, (lu + 1) % 12, (lu + 11) % 12, [2, 11, 8, 5][b % 4], luan, (luan + 6) % 12];
  const stars = FLOW_NAMES[mode].map((name, i) => ({name, index: places[i]}));
  if (mode === 'year') stars.push({name: '年解', index: (22 - b) % 12});
  return stars;
}
// 流年岁前 from the year branch and 将前 from its triad's 将星, as [岁前, 将前] per branch.
const SUIQIAN_NAMES = ['岁建', '晦气', '丧门', '贯索', '官符', '小耗', '大耗', '龙德', '白虎', '天德', '吊客', '病符'];
const JIANGQIAN_NAMES = ['将星', '攀鞍', '岁驿', '息神', '华盖', '劫煞', '灾煞', '天煞', '指背', '咸池', '月煞', '亡神'];
function yearTwelve(branch) {
  const b = BRANCH_ORDER.indexOf(branch), star = [0, 9, 6, 3][b % 4];
  return Array.from({length: 12}, (_, i) => [SUIQIAN_NAMES[(i - b + 12) % 12], JIANGQIAN_NAMES[(i - star + 12) % 12]]);
}
function createInput(labelText, type, value, parent) {
  const label = append(parent, 'label', null, labelText);
  const control = append(label, 'input');
  control.type = type; control.value = value;
  return control;
}
// Solar terms (and, if asked, the four principal moon phases) for one year as an ICS file. The fetch carries
// the optional API token, so the file is saved through a blob rather than a plain link.
// The traditional festivals, 三伏 and 数九 can be added as all-day events.
const icsHref = (year, moon, festivals = false) => '/api/solar-terms/' + year + '.ics'
  + (moon || festivals ? '?' + [moon ? 'moon=true' : '', festivals ? 'festivals=true' : ''].filter(Boolean).join('&') : '');
async function downloadIcs(year, moon, message, festivals = false) {
  const token = $('#api_token').value;
  try {
    const reply = await fetch(icsHref(year, moon, festivals), {headers: token ? {'Authorization': 'Bearer ' + token} : {}});
    if (!reply.ok) throw new Error('HTTP ' + reply.status);
    downloadBlob(await reply.blob(), 'solar-terms' + (moon ? '-moon' : '') + (festivals ? '-festivals' : '') + '-' + year + '.ics');
  } catch (e) {message.textContent = '下载失败：' + e.message;}
}
// Month calendar: one civil month at a time from /api/calendar (a month fits its 31-day range), kept per month so
// going back and forth asks nothing twice. Every cell is a calendar fact: lunar date, day pillar and solar term.
const calendarMonths = {}, calendarPending = new Map();
let calendarMonth = null, calendarSelected = null, calendarFocus = false;
const monthKey = (year, month) => year + '-' + String(month).padStart(2, '0');
const monthLength = (year, month) => new Date(Date.UTC(year, month, 0)).getUTCDate();
// One request per month, shared with the date picker (static/datepicker.js); the promise gives the month's data.
// A month fetched ahead of time (ahead) that fails is not remembered as failed: it is asked for again when shown. A
// failure is kept only to show it on the month page (and stop a loop of requests); anyone asking again asks the
// server. The most recent CALENDAR_KEEP months are kept.
const CALENDAR_KEEP = 36;
function ensureCalendarMonth(year, month, ahead = false) {
  const key = monthKey(year, month);
  if (calendarMonths[key] && !calendarMonths[key].error) return Promise.resolve(calendarMonths[key]);
  if (calendarPending.has(key)) return calendarPending.get(key);
  const asked = postJSON('/api/calendar', {start_date: key + '-01', days: monthLength(year, month)})
    .then(data => {
      delete calendarMonths[key]; calendarMonths[key] = data;
      const keys = Object.keys(calendarMonths);
      keys.slice(0, Math.max(0, keys.length - CALENDAR_KEEP)).forEach(old => {delete calendarMonths[old];});
    })
    .catch(err => {if (!calendarMonths[key] && !ahead) calendarMonths[key] = {error: err.message};})
    .finally(() => {
      calendarPending.delete(key);
      if (active !== 'calendar' || !calendarMonth || monthKey(calendarMonth.year, calendarMonth.month) !== key) return;
      // The redraw empties the page first, so whether focus went elsewhere while the month loaded is decided here.
      const focused = document.activeElement;
      if (focused && focused !== document.body && focused.id !== 'calendar-loading') calendarFocus = false;
      render();
    })
    .then(() => calendarMonths[key]);
  calendarPending.set(key, asked);
  return asked;
}
// Shows a month with one day picked; focus follows the pick when it came from the keyboard.
function showCalendarDay(day, focus = false) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day < '1901-01-01' || day > '2099-12-31') return;
  const sameMonth = !!calendarMonth && monthKey(calendarMonth.year, calendarMonth.month) === day.slice(0, 7);
  calendarMonth = {year: Number(day.slice(0, 4)), month: Number(day.slice(5, 7))};
  // A month that failed before is asked for again when it is shown again.
  const shown = monthKey(calendarMonth.year, calendarMonth.month);
  if (calendarMonths[shown] && calendarMonths[shown].error) delete calendarMonths[shown];
  calendarSelected = day;
  if (sameMonth && pickCalendarDayInPlace(day, focus)) return;
  calendarFocus = focus;
  render();
}
// The twelve jie open the months of the BaZi calendar; the month stem follows the year stem (五虎遁), and 小寒 still
// belongs to the solar year that began at the previous 立春.
const JIE_BRANCH = {'立春': '寅', '惊蛰': '卯', '清明': '辰', '立夏': '巳', '芒种': '午', '小暑': '未',
  '立秋': '申', '白露': '酉', '寒露': '戌', '立冬': '亥', '大雪': '子', '小寒': '丑'};
function jieMonthPillar(term, day) {
  const branch = JIE_BRANCH[term];
  if (!branch) return null;
  const solarYear = Number(day.slice(0, 4)) - (term === '小寒' ? 1 : 0);
  const first = [2, 4, 6, 8, 0][((solarYear - 4) % 10 + 10) % 10 % 5];
  const offset = (BRANCH_ORDER.indexOf(branch) - 2 + 12) % 12;
  return STEM_ORDER[(first + offset) % 10] + branch;
}
const lunarMonthName = lunar => (lunar.is_leap_month ? '闰' : '') + LUNAR_MONTHS[lunar.month - 1];
// Lunar dates and term names written in the interface language here (Day 3 / 3日 / 初三), since the pieces are
// joined without the spaces English needs; the nodes holding them are left alone by the page translator.
const calLang = () => typeof uiLang === 'string' ? uiLang : 'zh-CN';
const calT = text => typeof translateText === 'function' ? translateText(text) : text;
const lunarMonthText = lunar => (lunar.is_leap_month ? calT('闰') + (calLang() === 'en' ? ' ' : '') : '') + calT(LUNAR_MONTHS[lunar.month - 1]);
const lunarDayText = lunar => calT(LUNAR_DAYS[lunar.day - 1]);
const lunarDateText = lunar => lunarMonthText(lunar) + (calLang() === 'en' ? ', ' : '') + lunarDayText(lunar);
// In a day cell English drops the pinyin after a term name: Frost's Descent rather than Frost's Descent (Shuangjiang).
const termText = (name, short) => {const text = calT(name); return short ? text.replace(/\s*\([^)]*\)$/, '') : text;};
// Festivals, 三伏 and 数九 (each mark from the server names the rule that places it). A day cell has room for about
// two short lines, so marks go by their everyday short names there; the detail below the grid gives the full one.
// The two 小年 keep their region, since they fall on neighbouring days.
const FESTIVAL_SHORT = {'元宵节': '元宵', '上巳节': '上巳', '端午节': '端午', '中元节': '中元', '中秋节': '中秋', '重阳节': '重阳',
  '寒衣节': '寒衣', '下元节': '下元', '腊八节': '腊八'};
// English drops "Festival" (Lantern, Dragon Boat) and uses shorter names where the full one would not fit.
const CELL_EN = {'春节': 'New Year', '除夕': 'NY Eve', '龙抬头': 'Dragon Head', '北方小年': 'Xiaonian (N)', '南方小年': 'Xiaonian (S)',
  '出伏': 'Fu ends', '出九': 'Nines end', '一九': '1st Nine', '二九': '2nd Nine', '三九': '3rd Nine', '四九': '4th Nine', '五九': '5th Nine',
  '六九': '6th Nine', '七九': '7th Nine', '八九': '8th Nine', '九九': '9th Nine'};
function markCellText(name) {
  const lang = calLang();
  if (lang === 'en') return CELL_EN[name] || calT(name).replace(/\s*\([^)]*\)$/, '').replace(/ Festival$/, '');
  // Japanese keeps the Chinese name of the two 小年, and drops a gloss in brackets: 出伏（三伏明け） reads 出伏.
  if (lang === 'ja') return /小年$/.test(name) ? name : calT(name).replace(/（[^）]*）$/, '');
  return calT(FESTIVAL_SHORT[name] || name);
}
const marksOf = d => d.festivals || [];
// A fu period or a nine shows on its first day (and 出伏, 出九 on theirs); on the others it is in the detail.
const seasonStart = m => m.kind !== 'festival' && (m.day === undefined || m.day === 1);
// "Day 3 of 10" in the interface language: a whole phrase per language, filled in, since the Chinese and Japanese
// ones put the numbers inside the words.
const SEASON_DAY = {en: 'day {d} of {n}', ja: '{d}日目（全{n}日）', zh: '第{d}天（共{n}天）'};
const fillDay = (template, m) => template.replace('{d}', m.day).replace('{n}', m.length);
const seasonDayText = m => m.day === undefined ? '' : fillDay(SEASON_DAY[calLang()] || SEASON_DAY.zh, m);
const markText = m => calT(m.name) + (m.day !== undefined ? (calLang() === 'en' ? ', ' : ' ') + seasonDayText(m) : '');
// The words in a day cell: a festival, else the solar term of the day, else a fu period or nine that begins, else the
// month's name on its first day, else the lunar day. A festival on a solar term (春节 on 雨水 in 2015) shows the term on
// a second line, so neither is hidden.
function calendarCellText(d) {
  const festival = marksOf(d).find(m => m.kind === 'festival');
  const term = d.solar_terms.length ? termText(d.solar_terms[0].name, true) : null;
  if (festival) return {text: markCellText(festival.name), kind: 'festival', also: term};
  if (term) return {text: term, kind: 'term'};
  const season = marksOf(d).find(seasonStart);
  if (season) return {text: markCellText(season.name), kind: 'season'};
  // English shortens a leap month to "Leap 6" there (Leap Month 6 in the detail).
  if (d.lunar.day === 1) return {text: calLang() === 'en' && d.lunar.is_leap_month ? 'Leap ' + d.lunar.month : lunarMonthText(d.lunar), kind: 'month'};
  return {text: lunarDayText(d.lunar), kind: 'day'};
}
// Weekdays, Monday first: the full and the short name (translated like any other text), and the short header each
// interface language uses in a calendar grid or a text export, which the translator leaves alone.
const WEEKDAYS = {full: ['星期一', '星期二', '星期三', '星期四', '星期五', '星期六', '星期日'], short: ['周一', '周二', '周三', '周四', '周五', '周六', '周日'],
  cell: {'zh-CN': [...'一二三四五六日'], 'zh-TW': [...'一二三四五六日'], ja: ['月', '火', '水', '木', '金', '土', '日'], en: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']}};
const weekdayIndex = iso => (new Date(iso.slice(0, 10) + 'T00:00:00Z').getUTCDay() + 6) % 7;
const weekdayCell = (i, lang = calLang()) => (WEEKDAYS.cell[lang] || WEEKDAYS.cell['zh-CN'])[i];
function calendarMonthTitle(year, month) {
  if (calLang() === 'en') return new Date(Date.UTC(year, month - 1, 1)).toLocaleDateString('en', {month: 'long', year: 'numeric', timeZone: 'UTC'});
  return year + '年' + month + '月';
}
document.addEventListener('xuanshu-language', () => {if (['calendar', 'today', 'boundaries', 'officers', 'date-scan', 'pillar-search', 'rule-matrix', 'report', 'integration', 'professional', 'time'].includes(active)) render();});
// Each rule once, after the names it places: 一九、二九：冬至当天起每九天为一九…
function calendarRuleLines(data) {
  const names = new Map();
  data.days.forEach(d => marksOf(d).forEach(m => {
    const rule = m.rule + (m.caution ? '（' + m.caution + '）' : '');
    if (!names.has(rule)) names.set(rule, []);
    if (!names.get(rule).includes(m.name)) names.get(rule).push(m.name);
  }));
  return [...names].map(([rule, list]) => list.join('、') + '：' + rule);
}
// A term instant (time_china, UTC+8) as a clock time on the day it is listed under. 1912–1928 days follow the Beijing
// meridian, so a term in the last quarter hour before that midnight carries the next UTC+8 date: then the date is written too.
const termClock = (iso, day) => iso.slice(0, 10) === day ? iso.slice(11, 16) : iso.slice(5, 10).replace('-', '/') + ' ' + iso.slice(11, 16);
// One row a day, for the text export and the spreadsheet file alike.
// The file has no title line, so its term column says which clock the times are on, and it has no rule list at the
// end either, so each day carries the rule of its marks and any doubt about them (a 冬至 close to midnight) itself.
const calendarRows = (data, termHead = '节气', withRules = false) => [['公历', '星期', '农历', '日柱', termHead, '节令', ...(withRules ? ['节令推算规则', '节令提醒'] : [])],
  ...data.days.map(d => [d.date, d.weekday,
    lunarMonthName(d.lunar) + LUNAR_DAYS[d.lunar.day - 1], d.day_pillar,
    d.solar_terms.map(t => t.name + ' ' + termClock(t.time_china, d.date)).join('、') || '—',
    marksOf(d).map(m => m.name + (m.day !== undefined ? ' ' + fillDay(SEASON_DAY.zh, m) : '')).join('、') || '—',
    ...(withRules ? [marksOf(d).map(m => m.name + '：' + m.rule).join('；') || '—',
      [...new Set(marksOf(d).map(m => m.caution).filter(Boolean))].join('；') || '—'] : [])])];
// In English and Japanese the calendar's export uses the interface's words, the same the month grid shows (the chart
// exports keep the usual Chinese chart notation). Day pillars stay as characters, as on the grid.
// English and Japanese text exports write their own words; Chinese ones (and 繁體, converted whole) keep the source.
const exportLang = () => typeof uiLang !== 'undefined' && (uiLang === 'en' || uiLang === 'ja') ? uiLang : null;
const calendarWords = text => exportLang() ? calT(String(text)) : text;
const calendarExportRows = rows => !exportLang() ? rows : rows.map((row, r) => row.map((cell, i) =>
  r && i === 1 && cell.length === 1 && '一二三四五六日'.includes(cell) ? weekdayCell('一二三四五六日'.indexOf(cell), uiLang) : i === 3 && r ? cell : calendarWords(cell)));
function calendarText(year, month, data) {
  const lines = [calendarWords('玄枢 · ' + year + '-' + String(month).padStart(2, '0') + ' 农历、日柱、节气与传统节令（中国标准时间）'), ''];
  lines.push(...textColumns(calendarExportRows(calendarRows(data)), exportLang() === 'en'));
  const rules = calendarRuleLines(data).map(calendarWords);
  if (rules.length) lines.push('', calendarWords('【节令推算规则】'), ...rules);
  lines.push('', calendarWords('只列历法事实，不含宜忌或吉凶。'));
  return finishText(lines);
}
const NAME_OPEN = '', NAME_CLOSE = '';
const asName = label => NAME_OPEN + label + NAME_CLOSE;
const textWidth = text => [...text.replace(/[]/g, '')].reduce((n, ch) => n + (ch.codePointAt(0) > 0xFF ? 2 : 1), 0);
// Columns padded with full-width spaces (two half-width units each), which keeps CJK columns aligned.
// Columns padded to line up; English text pads with plain spaces rather than the full-width ones Chinese lines use.
function textColumns(rows, plain = false) {
  const widths = rows[0].map((_, i) => Math.max(...rows.map(row => textWidth(row[i]))) + 2);
  return rows.map(row => row.map((cell, i) => {
    if (i === row.length - 1) return cell;
    const gap = widths[i] - textWidth(cell);
    return cell + (plain ? ' '.repeat(gap) : '　'.repeat(Math.floor(gap / 2)) + (gap % 2 ? ' ' : ''));
  }).join('').trimEnd());
}
function finishText(lines) {
  const traditional = typeof uiLang !== 'undefined' && uiLang === 'zh-TW' && typeof toTraditional === 'function';
  return lines.join('\n').split(/([^]*)/)
    .map(part => part.startsWith(NAME_OPEN) ? part.slice(1, -1) : traditional ? toTraditional(part) : part).join('');
}
const TEXT_FOOTER = ['传统文化符号，未经科学预测效力验证，不作医疗、投资、法律等决策依据。', 'XuanShu · 开源 · 确定性计算，可复现'];
// Copy a preview's text. Where the browser refuses, the preview opens with its text selected for a keyboard copy.
async function copyPre(pre, button, done) {
  if (await copyToClipboard(pre.textContent)) {button.textContent = done; return;}
  const fold = pre.closest('details'); if (fold) fold.open = true;
  selectText(pre);
  button.textContent = COPY_SELECTED;
}
// A table for spreadsheets (RFC 4180). The byte-order mark makes Excel read the UTF-8 text as such, and a cell a
// spreadsheet would run as a formula is kept as text.
function csvText(rows) {
  const traditional = typeof uiLang !== 'undefined' && uiLang === 'zh-TW' && typeof toTraditional === 'function';
  const cell = value => {
    let text = String(value ?? '');
    if (traditional) text = toTraditional(text);
    if (/^[=+\-@\t\r]/.test(text)) text = "'" + text;
    return /[",\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
  };
  return '\ufeff' + rows.map(row => row.map(cell).join(',')).join('\r\n') + '\r\n';
}
// Copy and download buttons with a folded preview. The text is rebuilt on every click and when the
// interface language changes, so it always matches what the page shows.
function textExport(parent, id, makeText, fileName, hint = '通行的中文命盘写法，不含出生日期、时间和备注', makeRows = null) {
  const box = append(parent, 'div', 'text-export'); box.id = id;
  const actions = append(box, 'div', 'text-export-actions');
  const copy = append(actions, 'button', 'tiny-button', '复制成文字'); copy.type = 'button'; copy.id = id + '-copy';
  const save = append(actions, 'button', 'tiny-button', '下载 TXT'); save.type = 'button'; save.id = id + '-download';
  if (makeRows) {
    const sheet = append(actions, 'button', 'tiny-button', '下载 CSV'); sheet.type = 'button'; sheet.id = id + '-csv';
    tip(sheet, '表格文件，可用 Excel、Numbers 或其他电子表格打开');
    sheet.addEventListener('click', () => downloadBlob(new Blob([csvText(makeRows())], {type: 'text/csv;charset=utf-8'}), fileName.replace(/\.txt$/, '.csv')));
  }
  append(actions, 'small', 'muted', hint);
  const fold = append(box, 'details', 'text-export-preview');
  append(fold, 'summary', null, '预览文字').id = id + '-summary';
  // Named by the (translated) summary: the translator leaves pre elements and their attributes alone.
  const pre = append(fold, 'pre', 'share-text'); pre.id = id + '-text'; pre.tabIndex = 0; pre.setAttribute('aria-labelledby', id + '-summary');
  box.xsFill = () => {pre.textContent = makeText(); copy.textContent = '复制成文字';};
  box.xsFill();
  copy.addEventListener('click', () => {box.xsFill(); copyPre(pre, copy, '已复制');});
  save.addEventListener('click', () => {box.xsFill(); downloadBlob(new Blob([pre.textContent + '\n'], {type: 'text/plain;charset=utf-8'}), fileName);});
  return box;
}
document.addEventListener('xuanshu-language', () => document.querySelectorAll('.text-export').forEach(box => box.xsFill && box.xsFill()));
// A labelled branch link across two charts: 年申—年巳 六合、相刑 (the first person's pillar first).
const JIAZI = Array.from({length: 60}, (_, i) => STEM_ORDER[i % 10] + BRANCH_ORDER[i % 12]);
let pillarDraft = null, pillarResult = null;
const SVG_NS = 'http://www.w3.org/2000/svg';
// The 太极 emblem drawn in the theme's gold: the ☯ character comes from whatever font a system has, often a coarse bitmap.
function taijiMark(parent, cls) {
  const box = append(parent, 'div', cls), svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 100 100'); svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('class', 'taiji');
  const ring = document.createElementNS(SVG_NS, 'circle'), yin = document.createElementNS(SVG_NS, 'path');
  [['cx', 50], ['cy', 50], ['r', 47], ['fill', 'none'], ['stroke', 'currentColor'], ['stroke-width', 3]].forEach(([k, v]) => ring.setAttribute(k, v));
  // One half and its bulge, with the two eyes as holes in the even-odd fill.
  yin.setAttribute('fill', 'currentColor'); yin.setAttribute('fill-rule', 'evenodd');
  yin.setAttribute('d', 'M50 3A47 47 0 0 1 50 97A23.5 23.5 0 0 1 50 50A23.5 23.5 0 0 0 50 3ZM56 26.5a6 6 0 1 0-12 0a6 6 0 1 0 12 0ZM56 73.5a6 6 0 1 0-12 0a6 6 0 1 0 12 0Z');
  svg.append(ring, yin); box.append(svg);
  return box;
}
// One of the interface icons (the symbols at the top of index.html, stroked in the text colour), built as nodes. It is
// decoration: the control it sits in carries the name (its text or aria-label).
function icon(name, cls = '') {
  const svg = document.createElementNS(SVG_NS, 'svg'), use = document.createElementNS(SVG_NS, 'use');
  svg.setAttribute('class', cls ? 'icon ' + cls : 'icon'); svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('focusable', 'false');
  use.setAttribute('href', '#i-' + name);
  svg.append(use);
  return svg;
}
// The same after a control's text (before it for a step back), showing where the control leads: a new tab (external),
// a file (download), further down the page (chevron-down), an earlier or later year (chevron-left / chevron-right).
// The text stays the control's name, so the label reads the same without the picture.
function withIcon(el, name, before = false) {
  if (before) el.prepend(icon(name, 'icon-sm icon-lead')); else el.append(icon(name, 'icon-sm icon-trail'));
  return el;
}
function moonIcon(parent, moon, size = 56) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 48 48'); svg.setAttribute('width', size); svg.setAttribute('height', size);
  svg.setAttribute('class', 'moon-icon'); svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', moon.phase + ' ' + Math.round(moon.illuminated_fraction * 100) + '%');
  const disc = document.createElementNS(SVG_NS, 'circle');
  disc.setAttribute('cx', 24); disc.setAttribute('cy', 24); disc.setAttribute('r', 20); disc.setAttribute('class', 'moon-dark');
  svg.append(disc);
  const angle = moon.elongation_degrees * Math.PI / 180, r = 20, rx = Math.abs(Math.cos(angle)) * r;
  if (moon.illuminated_fraction > 0.004) {
    // Northern-hemisphere view: the lit limb is on the right while waxing. The terminator is a half ellipse.
    const crescent = Math.cos(angle) > 0;
    const outer = moon.waxing ? 1 : 0, inner = moon.waxing ? (crescent ? 0 : 1) : (crescent ? 1 : 0);
    const lit = document.createElementNS(SVG_NS, 'path');
    lit.setAttribute('d', `M24 4 A${r} ${r} 0 0 ${outer} 24 44 A${rx.toFixed(2)} ${r} 0 0 ${inner} 24 4 Z`);
    lit.setAttribute('class', 'moon-lit');
    svg.append(lit);
  }
  parent.append(svg);
  return svg;
}
const clockOf = iso => iso.slice(5, 10).replace('-', '/') + ' ' + iso.slice(11, 16);
const ANIMAL_YEARS = ['鼠年', '牛年', '虎年', '兔年', '龙年', '蛇年', '马年', '羊年', '猴年', '鸡年', '狗年', '猪年'];
// Numbers sit in their own text node so the units around them translate as whole entries. Each part is made a text
// node explicitly: whatever it holds (text read back from the page included) is never parsed as markup.
function texts(parent, ...parts) {parts.forEach(part => parent.append(document.createTextNode(String(part)))); return parent;}
// Labels listed in a sentence: each label and each 、 is its own text node, so every label translates whole and the
// separator reads ", " in English.
function enumList(parent, labels) {
  const list = append(parent, 'span', 'enum-list');
  labels.forEach((x, i) => {if (i) list.append('、'); append(list, 'span', null, x);});
  return list;
}
// A span of minutes as days, hours and minutes (minutes and seconds under an hour), numbers apart from their units.
function durationText(parent, minutes) {
  const seconds = Math.round(Math.abs(minutes) * 60), total = seconds >= 3600 ? Math.round(seconds / 60) * 60 : seconds;
  const days = Math.floor(total / 86400), hours = Math.floor(total % 86400 / 3600);
  const mins = Math.floor(total % 3600 / 60), secs = total % 60, parts = [];
  if (days) parts.push([days, ' 天']);
  if (hours) parts.push([hours, ' 小时']);
  if (mins || (!days && !hours && !secs)) parts.push([mins, ' 分']);
  if (secs && !days && !hours) parts.push([secs, ' 秒']);
  parts.forEach(([n, unit], i) => {if (i) parent.append(' '); countText(parent, n, unit);});
  return parent;
}
// A count and its unit. One day and one hour are a single text, so English reads "1 day", not "1 days".
const WHOLE_COUNTS = [' 天', ' 小时', ' 岁', ' 个月'];  // '1 天' and the like have whole-string translations (1 day, 1 yr)
function countText(parent, n, unit) {return n === 1 && WHOLE_COUNTS.includes(unit) ? texts(parent, '1' + unit) : texts(parent, n, unit);}
const LUNAR_MONTHS = ['正月', '二月', '三月', '四月', '五月', '六月', '七月', '八月', '九月', '十月', '冬月', '腊月'];
const LUNAR_DAYS = ['初一','初二','初三','初四','初五','初六','初七','初八','初九','初十','十一','十二','十三','十四','十五',
  '十六','十七','十八','十九','二十','廿一','廿二','廿三','廿四','廿五','廿六','廿七','廿八','廿九','三十'];
const LUNAR_HOURS = [['', '时辰不详'], ['00:30', '早子时 00–01'], ['02:00', '丑时 01–03'], ['04:00', '寅时 03–05'], ['06:00', '卯时 05–07'],
  ['08:00', '辰时 07–09'], ['10:00', '巳时 09–11'], ['12:00', '午时 11–13'], ['14:00', '未时 13–15'], ['16:00', '申时 15–17'],
  ['18:00', '酉时 17–19'], ['20:00', '戌时 19–21'], ['22:00', '亥时 21–23'], ['23:30', '晚子时 23–24']];
