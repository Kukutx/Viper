'use strict';
// 奇门遁甲: the hour chart for now, a chosen moment or the birth moment, and the reference-chart audit.
// "Now" and a chosen time use this device's clock and time zone; "birth" reuses every birth-panel rule.
function qimenMomentInput() {
  const base = readInput();
  if (qimenMoment.mode === 'birth') return base;
  const when = qimenMoment.mode === 'custom' && qimenMoment.custom ? qimenMoment.custom : localMinute();
  const basis = qimenMoment.mode === 'custom' && qimenMoment.basis || {time_mode: 'clock', longitude: null};
  const lateZi = qimenMoment.mode === 'custom' && typeof qimenMoment.lateZi === 'boolean' ? {late_zi_day_rollover: qimenMoment.lateZi} : {};
  return {...base, birth_datetime: when, timezone: (qimenMoment.mode === 'custom' && qimenMoment.zone) || deviceZone() || base.timezone, ...basis, ...lateZi};
}
// 此刻 is the double hour now (on the device's date): the chart shown for it is cast again once that has moved on,
// checked when the page opens, when the window is shown again and on the minute check (today.js).
const shichenNow = (date = new Date()) => localToday(date) + '|' + Math.floor((date.getHours() + 1) % 24 / 2);
let qimenNowHour = null;  // the double hour the 此刻 chart shown was cast in
function refreshQimenNow() {
  if (active !== 'qimen' || qimenMoment.mode !== 'now' || (qimenResult && qimenNowHour === shichenNow())) return;
  const run = $('#qimen-run');
  if (!run || run.disabled) return;
  const first = !qimenResult;
  run.click();
  if (first && run.disabled) ghostWhileBusy(run, 'board');
}
// One key above the board for every palace: where the deity, star and door and the three stems sit, and what the
// coloured tags on a palace's edge mean. Drawn as a small palace, with the same words as a sentence for screen readers.
function qimenLegend(parent) {
  const legend = append(parent, 'div', 'qimen-legend');
  append(legend, 'p', 'visually-hidden', '每宫自上而下：八神、九星、八门；右侧一列自上而下：天干、暗干、地干。');
  const key = append(legend, 'div', 'qimen-key'); key.setAttribute('aria-hidden', 'true');
  const names = append(key, 'span', 'qimen-key-names');
  ['八神', '九星', '八门'].forEach((label, i) => append(names, 'span', i === 2 ? 'q-door' : null, label));
  const stems = append(key, 'span', 'qimen-key-stems');
  ['天干', '暗干', '地干'].forEach(label => append(stems, 'span', null, label));
  const tags = append(legend, 'ul', 'qimen-key-tags');
  [['qimen-tag is-zhifu', '值符', '值符星所在宫'], ['qimen-tag is-zhishi', '值使', '值使门所在宫'], ['qimen-tag void', '旬空', '空亡地支所在宫（虚线框）']].forEach(([cls, tag, what]) => {
    const item = append(tags, 'li');
    append(item, 'span', cls, tag).setAttribute('aria-hidden', 'true');
    append(item, 'span', null, what);
  });
}
function renderQimen() {
  if (qimenResult && qimenFingerprint && qimenFingerprint !== JSON.stringify(readInput())) qimenResult = null;
  // An hour stepped to from the birth moment keeps the birth zone and solar time only while the birth data stays the same.
  if (qimenMoment.birthKey && qimenMoment.birthKey !== JSON.stringify(readInput())) {
    qimenMoment = {mode: 'birth', custom: '', zone: '', basis: null, lateZi: null, scan: false, birthKey: null}; qimenResult = null; qimenFingerprint = null;
  }
  title(result, '奇门遁甲 · 时家拆补转盘', '九宫 · 三元局数 · 地盘 / 天盘 / 暗干 / 门 / 星 / 神');
  append(result, 'p', 'info-inline', '奇门按事情发生或提问的时刻起局，默认取此刻。不是出生预测；本模块仅实现一套明确的时家拆补转盘配置。');
  const row = append(result, 'div', 'inline-control');
  const modeLabel = append(row, 'label', null, '起局时刻');
  const mode = append(modeLabel, 'select'); mode.id = 'qimen-moment';
  [['now', '此刻'], ['custom', '指定时间'], ['birth', '出生时间']].forEach(([value, text]) => {const op = append(mode, 'option', null, text); op.value = value;});
  mode.value = qimenMoment.mode;
  mode.addEventListener('change', () => {qimenMoment = {...qimenMoment, mode: mode.value, zone: '', basis: null, lateZi: null, scan: false, birthKey: null}; qimenResult = null; qimenFingerprint = null; qimenTicket++; render();});
  if (qimenMoment.mode === 'custom') {
    const whenLabel = append(row, 'label', null, '日期与时间');
    const when = append(whenLabel, 'input'); when.type = 'datetime-local'; when.id = 'qimen-when';
    when.value = qimenMoment.custom || localMinute();
    when.addEventListener('change', () => {qimenMoment.custom = when.value; qimenTicket++; if (qimenResult) {qimenResult = null; render();}});
  }
  const run = append(row, 'button', null, '排布九宫'); run.id='qimen-run'; run.type='button';
  const zone = qimenMoment.mode === 'custom' && qimenMoment.zone, scan = zone && qimenMoment.scan;
  const basis = qimenMoment.mode === 'custom' && qimenMoment.basis;
  if (basis) texts(append(result, 'small', 'field-help'), {mean_solar: '沿用出生资料的平太阳时起局，时区', apparent_solar: '沿用出生资料的真太阳时起局，时区'}[basis.time_mode], ' ', zone);
  else append(result, 'small', 'field-help', qimenMoment.mode === 'birth' ? '沿用出生资料里的时区、真太阳时和换日规则。'
    : (zone ? (scan ? '按择日扫描所用时区 ' : '按时区 ') + zone : '按本机时区 ' + (deviceZone() || readInput().timezone)) + ' 的钟表时间起局。');
  if (scan) append(result, 'small', 'field-help', '与择日扫描一致，按 00:00 换日。');
  if (qimenMoment.mode === 'birth' && $('#hour_unknown').checked) append(result, 'p', 'inline-msg', '出生时辰不详：12:00 只是占位，用它起出的奇门盘没有意义。');
  const message = append(result, 'p', 'inline-msg'); message.id = 'qimen-message';
  run.addEventListener('click', () => {
    const input = qimenMomentInput(), birth = qimenMoment.mode === 'birth', hour = qimenMoment.mode === 'now' ? shichenNow() : null;
    castQimen(input, {}, () => {qimenFingerprint = birth ? JSON.stringify(input) : null; qimenNowHour = hour;}, null);
  });
  if (!qimenResult) return;
  const q=qimenResult;
  const palaceLabel = n => {const p = q.palaces.find(x => x.number === n); return p ? n + ' · ' + p.trigram + '宫' : String(n);};
  // Two-character labels, so each translates as a whole word (a lone 日 or 时 inside a phrase does not).
  meta(result,[(q.instant || '').replace('T', ' ').slice(0, 16), q.solar_term, q.dun + q.bureau + '局', q.yuan, '日柱 ' + q.day_pillar, '时柱 ' + q.hour_pillar].filter(Boolean));
  if (q.day_hours && q.day_hours.length) renderQimenDay(q);
  rules(result,[
    {label:'旬首 / 六仪', value:q.xun_head + ' · ' + q.xun_instrument},
    {label:'值符星及宫位', value:q.zhi_fu_star, detail:palaceLabel(q.zhi_fu_palace)},
    {label:'值使门及宫位', value:q.zhi_shi_door, detail:palaceLabel(q.zhi_shi_palace)},
    {label:'空亡地支', value:q.void_branches.join('、')},
  ]);
  const split = append(append(result, 'div', 'qimen-layout'), 'div', 'qimen-split');
  qimenLegend(split);
  const board=append(split,'div','qimen-board');
  const order=[4,9,2,3,5,7,8,1,6];
  order.forEach(n=>{
    const p=q.palaces.find(x=>x.number===n);
    const zhifu=p.number===q.zhi_fu_palace, zhishi=p.number===q.zhi_shi_palace;
    const cell=append(board,'div','qimen-cell' + (n===5?' center':'') + (p.void?' empty':'') + (zhifu?' zhifu':'') + (zhishi?' zhishi':''));
    // 值符 and 值使 sit on the top edge of their palace, coloured, so the two duty palaces are found at a glance.
    if (zhifu || zhishi) {
      const corner = append(cell, 'span', 'qimen-corner');
      if (zhifu) append(corner, 'span', 'qimen-tag is-zhifu', '值符');
      if (zhishi) append(corner, 'span', 'qimen-tag is-zhishi', '值使');
    }
    // Palace name and direction as their own words, so each translates whole; the centre reads 中央, not 中.
    const name = append(cell, 'strong', 'qimen-head'); name.append(n + ' · '); append(name, 'span', null, p.trigram + '宫');
    name.append(' · '); append(name, 'span', 'qimen-dir', p.direction === '中' ? '中央' : p.direction);
    // Laid out as the palace is read: deity over star over door, the door largest at the foot; the stems in a column
    // beside them, heaven over hidden over earth. The legend above the board names the places once; each value keeps
    // its name for screen readers.
    const grid=append(cell,'div','qimen-grid');
    const named = (parent, label, value) => {append(parent, 'span', 'visually-hidden', label + ' '); parent.append(value || '—');};
    named(append(grid,'div','q-name q-deity'), '八神', p.deity);
    named(append(grid,'div','q-name q-star'), '九星', p.star);
    named(append(grid,'div','q-name q-door'), '八门', p.door);
    const stems = append(grid, 'div', 'q-stems');
    [['天干', p.heaven_stem, 'q-heaven'], ['暗干', p.dark_stem, 'q-dark'], ['地干', p.earth_stem, 'q-earth']].forEach(([label, stem, cls]) => {
      const box = append(stems, 'span', 'q-stem ' + cls);
      append(box, 'span', 'visually-hidden', label + ' ');
      append(box, 'span', stemClass(stem), stem).dataset.noI18n = '';
    });
    if (p.void || p.center_lodged_here) {
      const tags=append(cell,'div','qimen-tags');
      if(p.void) append(tags,'small','qimen-tag void','旬空');
      if(p.center_lodged_here) append(tags,'small','qimen-tag','中宫寄宫');
    }
  });
  q.limitations.forEach(x=>note(result,x));
}
// One cast at a time: the run button, an hour of the day strip and the day arrows all draw through here, and a
// cast overtaken by a later one is dropped. ``done`` records how the chart came about once it has arrived.
async function castQimen(input, extra, done, focusId) {
  const ticket = ++qimenTicket, run = $('#qimen-run');
  if (run) run.disabled = true;
  const box = $('#qimen-message'); if (box) {box.className = 'inline-msg progress'; box.textContent = '正在起局…';}
  try {
    const chart = await postJSON('/api/qimen', {moment: input, include_day_hours: true, ...extra});
    if (ticket !== qimenTicket) return;
    const used = chart.stepped ? {...input, birth_datetime: chart.stepped.moment} : input;
    qimenResult = chart; qimenInput = used; done(used); qimenFocus = focusId; render();
  } catch (e) {
    if (ticket !== qimenTicket) return;
    const msg = $('#qimen-message'); if (msg) {msg.className = 'inline-msg'; msg.textContent = '奇门排盘失败：' + e.message;}
    const b = $('#qimen-run'); if (b) b.disabled = false;
  }
}
// The day of the chart shown, once per double hour: a click casts that hour, the arrows move a day at the same hour.
function renderQimenDay(q) {
  const hours = q.day_hours, day = q.day_hours_date || hours[0].moment.slice(0, 10);
  const solar = !!qimenInput && (qimenInput.time_mode === 'mean_solar' || qimenInput.time_mode === 'apparent_solar');
  const head = append(result, 'div', 'qh-head');
  append(head, 'h4', 'subheading', '当日十二时辰');
  append(head, 'b', 'qh-date', day);
  append(head, 'small', 'muted', '局数、时柱与值符、值使；点时辰起该时辰的盘');
  const nav = append(head, 'div', 'qh-nav');
  [['前一天', -1, 'qimen-prev-day', day <= '1901-01-01'], ['后一天', 1, 'qimen-next-day', day >= '2099-12-31']].forEach(([label, days, id, edge]) => {
    const b = withIcon(append(nav, 'button', 'tiny-button', label), days < 0 ? 'chevron-left' : 'chevron-right', days < 0); b.type = 'button'; b.id = id; b.disabled = edge;
    b.addEventListener('click', () => castQimen(qimenInput, {step_days: days}, follow, id));
  });
  if (q.stepped && !q.stepped.hour_kept) {
    const moved = append(result, 'p', 'field-help ic-missing');
    texts(moved, '这一天的夏令时切换使所选时辰没有能唯一确定的钟表时间，改起最近的时辰：'); append(moved, 'span', null, hourSlotName({label: q.stepped.hour}));
  }
  const strip = append(result, 'div', 'qh-hours'); strip.id = 'qimen-hours';
  strip.setAttribute('role', 'group'); strip.setAttribute('aria-label', '当日各时辰');
  hours.forEach((h, i) => {
    const prev = hours[i - 1], changed = prev && (prev.dun !== h.dun || prev.bureau !== h.bureau);
    const cell = append(strip, 'button', 'qh-hour' + (h.current ? ' is-current' : ''));
    cell.type = 'button'; cell.id = 'qimen-hour-' + h.index;
    if (h.current) cell.setAttribute('aria-current', 'true');
    append(cell, 'span', 'qh-name', hourSlotName(h));
    const gz = append(cell, 'b', 'qh-gz'); gz.dataset.noI18n = '';
    append(gz, 'span', stemClass(h.hour_pillar[0]), h.hour_pillar[0]); append(gz, 'span', branchClass(h.hour_pillar[1]), h.hour_pillar[1]);
    // A clock time on another calendar day (solar time, or late Zi past midnight) carries its date.
    append(cell, 'small', 'qh-clock', (h.moment.slice(0, 10) === day ? '' : h.moment.slice(5, 10).replace('-', '/') + ' ') + h.moment.slice(11, 16));
    append(cell, 'small', 'qh-bureau' + (changed ? ' is-new' : ''), h.dun + h.bureau + '局');
    if (changed) append(cell, 'span', 'visually-hidden', '局数与上一时辰不同');
    texts(append(cell, 'small', 'qh-duty'), h.zhi_fu_star, ' · ', h.zhi_shi_door);
    if (h.current) append(cell, 'small', 'qh-tag', '本盘');
    cell.addEventListener('click', () => castQimen({...qimenInput, birth_datetime: h.moment}, {}, follow, cell.id));
  });
  const help = append(result, 'p', 'field-help qh-help', '局数加粗：与上一时辰不同。');
  if (solar) help.append(' ', '格子里写的是钟表时间，按所选太阳时换算后落在该时辰里。');
  if (q.missing_hours && q.missing_hours.length) {
    const gone = append(result, 'p', 'field-help ic-missing');
    texts(gone, '这天的夏令时切换跳过或重复了一段钟表时间，没有能唯一确定的时刻落在这些时辰里，未列出：');
    enumList(gone, q.missing_hours.map(label => hourSlotName({label})));
  }
  if (qimenFocus) {
    const target = document.getElementById(qimenFocus); qimenFocus = null;
    (target && !target.disabled ? target : strip.querySelector('.is-current') || strip).focus();
  }
  // A cast from here keeps the zone and time basis of the chart shown, so a birth-moment chart steps in its own solar
  // time; only a chart opened from a date scan keeps its own day-change rule, the rest follow the birth panel.
  function follow(used) {
    const scan = qimenMoment.mode === 'custom' && qimenMoment.scan;
    qimenMoment = {mode: 'custom', custom: used.birth_datetime, zone: used.timezone, lateZi: scan ? !!used.late_zi_day_rollover : null, scan,
      basis: used.time_mode === 'clock' ? null : {time_mode: used.time_mode, longitude: used.longitude},
      birthKey: qimenMoment.birthKey || (qimenMoment.mode === 'birth' ? qimenFingerprint : null)};
    qimenFingerprint = null;
  }
}
// The optional iztro-py page: whether the engine is installed (with install steps when it is not), the request
// form, and the result drawn as a board, an item-by-item comparison with XuanShu's own chart, the period layers
// and the provider's raw output. Field names are read in snake_case or camelCase; whatever is not recognised
// stays in the raw output, and branch or stem keys such as "ziEarthly" are shown as their characters.
const QA_STARS = ['天蓬', '天任', '天冲', '天辅', '天英', '天芮', '天柱', '天心', '天禽'];
const QA_DOORS = ['休门', '生门', '伤门', '杜门', '景门', '死门', '惊门', '开门'];
const QA_DEITIES = ['值符', '腾蛇', '太阴', '六合', '白虎', '玄武', '九地', '九天'];
const QA_STEMS = [...'戊己庚辛壬癸丁丙乙'];
const QA_NUMBERS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];
const QA_TERMS = ['小寒', '大寒', '立春', '雨水', '惊蛰', '春分', '清明', '谷雨', '立夏', '小满', '芒种', '夏至',
  '小暑', '大暑', '立秋', '处暑', '白露', '秋分', '寒露', '霜降', '立冬', '小雪', '大雪', '冬至'];
const QA_ROOT = [['solar_term', '节气', QA_TERMS], ['dun', '阴阳遁', ['阳遁', '阴遁']], ['bureau', '局数', QA_NUMBERS],
  ['yuan', '三元', ['上元', '中元', '下元']], ['day_pillar', '日柱', 'jiazi'], ['hour_pillar', '时柱', 'jiazi'],
  ['xun_head', '旬首', ['甲子', '甲戌', '甲申', '甲午', '甲辰', '甲寅']], ['xun_instrument', '旬首六仪', [...'戊己庚辛壬癸']],
  ['zhi_fu_star', '值符星', QA_STARS], ['zhi_fu_palace', '值符宫', QA_NUMBERS],
  ['zhi_shi_door', '值使门', QA_DOORS], ['zhi_shi_palace', '值使宫', QA_NUMBERS]];
// The board shows deity, star and door beside the heaven, hidden and earth stems, as on the Qimen page.
const QA_CELL = [['deity', '八神', QA_DEITIES], ['heaven_stem', '天干', QA_STEMS], ['star', '九星', QA_STARS],
  ['dark_stem', '暗干', QA_STEMS], ['door', '八门', QA_DOORS], ['earth_stem', '地干', QA_STEMS], ['void', '空亡', [['true', '空亡'], ['false', '不空']]]];
// Fields the form has no select for are kept from pasted JSON and still compared.
const QA_LABELS = {zhi_fu_origin: '值符原宫', zhi_shi_raw_palace: '值使原始落宫', trigram: '卦', direction: '方位', center_lodged_here: '中宫寄宫',
  ...Object.fromEntries([...QA_ROOT, ...QA_CELL].map(([key, label]) => [key, label]))};
const QA_INT = new Set(['bureau', 'zhi_fu_palace', 'zhi_shi_palace', 'zhi_fu_origin', 'zhi_shi_raw_palace']);
const QA_BOOL = new Set(['void', 'center_lodged_here']);
const QA_BOARD = {1: ['坎', '北'], 2: ['坤', '西南'], 3: ['震', '东'], 4: ['巽', '东南'], 5: ['中', '中'], 6: ['乾', '西北'], 7: ['兑', '西'], 8: ['艮', '东北'], 9: ['离', '南']};
const QA_BOOL_TEXT = {void: ['空亡', '不空'], center_lodged_here: ['中宫寄此', '不寄此']};
// Palace number, trigram and direction; the direction is its own text node so a one-character direction is translated whole.
function qaPalaceName(parent, n, trigram, direction) {
  texts(parent, n + ' · ' + trigram + '宫');
  if (n !== 5) texts(parent, ' · ', direction);
  return parent;
}
const qaValueText = (key, value) => value === null || value === undefined ? '—'
  : QA_BOOL.has(key) ? QA_BOOL_TEXT[key][value === true || value === 'true' ? 0 : 1] : String(value);
let qimenAuditDraft = null, referenceAuditChart = null, referenceAuditSent = null;
// One request at a time; a redraw while it runs keeps the button disabled, and a load or clear leaves a note for the next draw.
let qimenAuditPending = false, qimenAuditError = '', qimenAuditLoaded = null, qimenAuditUndo = null, qimenAuditJson = '';
// The latest check sent ({mode}): a reply to one for the birth moment sent before another chart was cast is dropped.
let qimenAuditRun = null;
let qimenAuditPrefilled = null;  // how many fields the last prefill filled, said once on the next draw
// The form's prefill marks (fields and palaces), redrawn when the moment of step 1 changes without a full redraw.
let qaMarkers = [];
function qimenAuditMoment(d) {
  if (d.mode === 'birth') return readInput();
  // A chosen moment depends only on itself: the birth form's gender or leap-month rule neither changes nor stales it.
  return {birth_datetime: d.custom, timezone: d.zone, gender: 'unspecified', late_zi_day_rollover: d.lateZi,
    leap_month_second_half_as_next: false, time_mode: 'clock', longitude: null};
}
// Field names the server accepts; anything else is refused when JSON is loaded, before the request.
const QA_ROOT_KEYS = new Set([...QA_ROOT.map(([key]) => key), 'zhi_fu_origin', 'zhi_shi_raw_palace']);
const QA_PALACE_KEYS = new Set([...QA_CELL.map(([key]) => key), 'trigram', 'direction', 'center_lodged_here']);
const qaCellKeys = n => QA_CELL.filter(([key]) => n !== 5 || !['deity', 'door'].includes(key));
// Draft values are the select strings; integers and yes/no fields are converted only for the request.
const qaCast = (key, value) => QA_INT.has(key) ? Number(value) : QA_BOOL.has(key) ? value === 'true' : value;
// The prefill is XuanShu's chart for one moment. Once step 1 names another moment its values are no longer XuanShu's
// for the moment checked, so they count as the reference's again (and are compared) until the board is prefilled anew.
// One answer per task: a redraw or count asks it for every field, and the birth moment reads the whole form.
let qaNowCache = null;
function qaPrefillNow(d) {
  if (!d.prefill) return null;
  if (qaNowCache && qaNowCache.d === d && qaNowCache.p === d.prefill) return qaNowCache.value;
  const value = d.prefill.moment === JSON.stringify(qimenAuditMoment(d)) ? d.prefill : null;
  qaNowCache = {d, p: d.prefill, value}; queueMicrotask(() => {qaNowCache = null;});
  return value;
}
// A field still holding what 用玄枢当前盘预填 put in, untouched since: XuanShu's own value, not the reference's.
const qaKept = (d, number, key, value) => {
  const now = qaPrefillNow(d), pre = now && (number === null ? now.root : now.palaces[number]);
  return !!pre && value !== '' && pre[key] === value;
};
// What is sent: the fields the user chose or changed. Prefilled fields left as they are would only compare XuanShu
// with itself, so they stay out of the check and are listed apart (qimenAuditKept).
function qimenAuditPayload(d) {
  const own = (number, fields) => Object.entries(fields).filter(([k, v]) => v !== '' && !qaKept(d, number, k, v)).map(([k, v]) => [k, qaCast(k, v)]);
  const root = Object.fromEntries(own(null, d.root));
  const palaces = Object.keys(d.palaces).map(Number).sort((a, b) => a - b).map(number => ({number, ...Object.fromEntries(own(number, d.palaces[number]))}))
    .filter(p => Object.keys(p).length > 1);
  return {moment: qimenAuditMoment(d), reference_source: d.source.trim(), reference_school: d.school.trim(), root_fields: root, palaces};
}
// The prefilled fields left unchanged, by the field names of the check (bureau, palaces.4.star), in board order.
function qimenAuditKept(d) {
  const kept = Object.entries(d.root).filter(([k, v]) => qaKept(d, null, k, v)).map(([k, v]) => ({field: k, value: qaCast(k, v)}));
  Object.keys(d.palaces).map(Number).sort((a, b) => a - b).forEach(number => Object.entries(d.palaces[number])
    .filter(([k, v]) => qaKept(d, number, k, v)).forEach(([k, v]) => kept.push({field: `palaces.${number}.${k}`, value: qaCast(k, v)})));
  return kept;
}
// A field the user picks is theirs from then on, even when the pick is the value the prefill put in.
function qaOwn(d, number, key) {
  const pre = d.prefill && (number === null ? d.prefill.root : d.prefill.palaces[number]);
  if (pre) delete pre[key];
}
const qimenAuditCount = p => Object.keys(p.root_fields).length + p.palaces.reduce((n, x) => n + Object.keys(x).length - 1, 0);
// ``prefill``: a function giving the value 用玄枢当前盘预填 put in for the moment now in step 1, if it did; while the
// field still holds it, it is marked as taken over rather than chosen.
function qaSelect(parent, id, label, options, value, onChange, cls, groupId, prefill) {
  const box = append(parent, 'label', cls || 'qr-field');
  append(box, 'span', 'qr-label', label).id = id + '-label';
  const select = append(box, 'select'); select.id = id;
  if (groupId) select.setAttribute('aria-labelledby', groupId + ' ' + id + '-label');
  append(select, 'option', null, '—').value = '';
  if (options === 'jiazi') jiaziOptions(select);
  else options.forEach(x => {const [value, text] = Array.isArray(x) ? x : [x, x]; append(select, 'option', null, text).value = value;});
  select.value = value || '';
  // A value loaded from JSON that is not in the list (another spelling, say) stays visible and compared as written.
  if (value && select.value !== value) {
    const odd = append(select, 'option', null, value + '（JSON）'); odd.value = value; odd.dataset.noI18n = '';
    select.value = value; box.classList.add('is-odd');
  }
  let touched = false;
  const mark = () => {
    const pre = prefill ? prefill() : undefined;
    const kept = !touched && pre !== undefined && select.value !== '' && select.value === pre;
    box.classList.toggle('is-set', select.value !== '' && !kept); box.classList.toggle('is-prefill', kept);
  };
  select.addEventListener('change', () => {touched = true; onChange(select.value); mark();});
  mark(); if (prefill) qaMarkers.push(mark);
  return select;
}
// Fields from JSON without a select of their own, each removable; they are still sent and compared.
function qaExtras(parent, fields, keys, cls) {
  const box = append(parent, 'div', cls);
  texts(box, '另有来自 JSON 的字段：');
  keys.forEach(k => {
    const item = append(box, 'span', 'qr-extra-item');
    texts(item, QA_LABELS[k] || k, ' ', qaValueText(k, fields[k]));
    const remove = append(item, 'button', 'qr-extra-remove'); remove.type = 'button';
    append(remove, 'span', null, '×').setAttribute('aria-hidden', 'true');
    texts(append(remove, 'span', 'visually-hidden'), '移除', ' ', QA_LABELS[k] || k);
    remove.addEventListener('click', () => {delete fields[k]; setTimeout(() => {render(); const next = $('.qr-extra-remove') || $('#qimen-audit-run:not(:disabled)') || $('#qimen-audit-clear'); if (next) next.focus();});});
  });
}
// 用玄枢当前盘预填: XuanShu's own chart for the moment of step 1 fills the board, so only the cells where the reference
// differs need changing. It fills the fields still empty and those still holding an earlier prefill; a value the user
// chose or loaded from JSON stays theirs. What it filled is remembered (d.prefill), so the form can tell those cells
// apart: left unchanged they are XuanShu's own values, so they are not sent for checking and the result lists them apart.
const qaText = (key, value) => value === null || value === undefined ? '' : QA_BOOL.has(key) ? String(!!value) : String(value);
async function qimenAuditPrefill(d) {
  const moment = qimenAuditMoment(d), message = $('#qimen-audit-prefill-msg'), button = $('#qimen-audit-prefill');
  if (d.mode === 'custom' && !d.custom) {message.className = 'inline-msg'; message.textContent = calT('还需填写日期与时间'); return;}
  button.disabled = true; message.className = 'inline-msg progress'; message.textContent = calT('正在用玄枢起局…');
  let chart;
  try {chart = await postJSON('/api/qimen', {moment});}
  catch (e) {
    if (button.isConnected) {button.disabled = false; message.className = 'inline-msg'; message.textContent = calT('预填失败：') + e.message;}
    return;
  }
  // A moment changed or a form replaced meanwhile: this chart no longer belongs to the form.
  if (qimenAuditDraft !== d || JSON.stringify(qimenAuditMoment(d)) !== JSON.stringify(moment)) {if (button.isConnected) {button.disabled = false; message.textContent = '';} return;}
  const before = d.prefill || {root: {}, palaces: {}}, prefill = {root: {}, palaces: {}};
  let filled = 0;
  const take = (fields, old, now, key, value) => {
    if (value === '') return;
    const current = fields[key] || '';
    if (current === '' || current === old[key]) {if (current !== value) filled++; fields[key] = value; now[key] = value;}
  };
  QA_ROOT.forEach(([key]) => take(d.root, before.root, prefill.root, key, qaText(key, chart[key])));
  chart.palaces.forEach(p => {
    const fields = d.palaces[p.number] || (d.palaces[p.number] = {}), now = prefill.palaces[p.number] = {};
    qaCellKeys(p.number).forEach(([key]) => take(fields, before.palaces[p.number] || {}, now, key, qaText(key, p[key])));
  });
  d.prefill = {...prefill, moment: JSON.stringify(moment)}; qimenAuditUndo = null;
  qimenAuditPrefilled = filled;
  setTimeout(() => {render(); const again = $('#qimen-audit-prefill'), msg = $('#qimen-audit-prefill-msg'); if (again) again.focus(); if (msg) announce(msg.textContent);});
}
function renderQimenAudit() {
  if (!qimenAuditDraft) {
    const inp = readInput();
    qimenAuditDraft = {mode: 'custom', custom: localMinute(), zone: deviceZone() || inp.timezone, lateZi: !!inp.late_zi_day_rollover,
      source: '', school: '', root: {}, palaces: {}, prefill: null};
  }
  const d = qimenAuditDraft;
  title(result, '奇门外部参考盘逐宫核验', '只比较用户提供的字段，不把缺失字段计入通过');
  const setup = append(result, 'div', 'qr-setup');
  // First, for a reference already written down elsewhere: JSON pasted here fills the form below rather than bypassing it.
  const json = append(setup, 'details', 'qr-json'); json.id = 'qimen-audit-json';
  append(json, 'summary', null, '已有参考盘数据？粘贴 JSON 一次填好');
  append(json, 'p', 'field-help', '包含 reference_source、reference_school、root_fields 和 palaces，每个宫写 number=1…9 和要对照的字段；可选的 moment 会填入第 1 步的时刻。填入后可在下面的表单里检查。');
  // The example is data to copy, so its values stay as written in every interface language.
  const fieldLabel = append(json, 'label', 'visually-hidden', '参考盘 JSON'); fieldLabel.htmlFor = 'qimen-audit-input';
  const field = append(json, 'textarea', 'json-code'); field.id = 'qimen-audit-input'; field.rows = 8; field.dataset.noI18n = '';
  field.value = qimenAuditJson; field.addEventListener('input', () => {qimenAuditJson = field.value;});
  field.placeholder = JSON.stringify({reference_source: '公开参考盘链接', reference_school: '时家拆补转盘', root_fields: {bureau: 3}, palaces: [{number: 1, star: '天蓬'}]}, null, 2);
  const load = append(json, 'button', 'tiny-button', '填入表单'); load.id = 'qimen-audit-load'; load.type = 'button';
  const loadMsg = append(json, 'p', 'inline-msg'); loadMsg.id = 'qimen-audit-load-msg'; loadMsg.setAttribute('role', 'status');
  if (qimenAuditLoaded) {
    json.open = true;
    loadMsg.className = 'inline-msg ok';
    loadMsg.textContent = qimenAuditLoaded.count === 1 ? calT('已填入 1 项') : calT('已填入') + ' ' + qimenAuditLoaded.count + calT(' 项');
    qimenAuditLoaded.warnings.forEach(w => append(json, 'p', 'inline-msg', w));
    qimenAuditLoaded = null;
  }
  load.addEventListener('click', () => {
    try {
      const fail = text => {throw new Error(calT(text));};
      const ref = JSON.parse(field.value);
      if (!ref || typeof ref !== 'object' || Array.isArray(ref)) fail('需要一个 JSON 对象');
      const unknown = Object.keys(ref).filter(k => !['moment', 'reference_source', 'reference_school', 'root_fields', 'palaces'].includes(k));
      if (unknown.length) throw new Error(calT('不认识的字段') + ' ' + unknown.join(', '));
      // Values are checked as the server would: yes/no fields are true or false, numbers are 1…9.
      const asText = (k, v) => {
        if (QA_BOOL.has(k)) {if (v === true || v === 'true') return 'true'; if (v === false || v === 'false') return 'false'; throw new Error(k + ' ' + calT('需为 true 或 false'));}
        if (QA_INT.has(k)) {if (!/^[1-9]$/.test(String(v).trim())) throw new Error(k + ' ' + calT('需为 1…9 的整数')); return String(Number(v));}
        if (typeof v !== 'string' && typeof v !== 'number') throw new Error(k + ' ' + calT('需为文字'));
        return String(v);
      };
      const next = {...d, root: {}, palaces: {}, prefill: null}, warnings = [];
      if (typeof ref.reference_source === 'string') next.source = ref.reference_source;
      if (typeof ref.reference_school === 'string') next.school = ref.reference_school;
      // A moment in the JSON is the moment to check: it fills step 1 instead of being dropped.
      if (ref.moment !== undefined) {
        const m = ref.moment;
        if (!m || typeof m !== 'object' || typeof m.birth_datetime !== 'string') fail('moment 需含 birth_datetime');
        const local = m.birth_datetime.trim().match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})(?::00(?:\.0+)?)?$/);
        if (!local) fail('moment 的时间需写成不带时区偏移的整分钟，如 2024-02-10T10:00');
        Object.assign(next, {mode: 'custom', custom: local[1] + 'T' + local[2], zone: typeof m.timezone === 'string' ? m.timezone : 'Asia/Shanghai', lateZi: m.late_zi_day_rollover === true});
        if (m.time_mode && m.time_mode !== 'clock') warnings.push(calT('JSON 里的时刻按太阳时排盘；这里按该时区的钟表时间起局，请核对时刻。'));
      }
      if (ref.root_fields !== undefined && (!ref.root_fields || typeof ref.root_fields !== 'object' || Array.isArray(ref.root_fields))) fail('root_fields 需为对象');
      Object.entries(ref.root_fields || {}).forEach(([k, v]) => {
        if (!QA_ROOT_KEYS.has(k)) throw new Error(calT('不认识的字段') + ' ' + k);
        if (v !== null && v !== undefined) next.root[k] = asText(k, v);
      });
      if (ref.palaces !== undefined && !Array.isArray(ref.palaces)) fail('palaces 需为列表');
      (ref.palaces || []).forEach(p => {
        const n = Number(p && p.number);
        if (!Number.isInteger(n) || n < 1 || n > 9) fail('宫位 number 需为 1…9');
        if (next.palaces[n]) throw new Error(calT('宫位重复') + ' ' + n);
        next.palaces[n] = Object.fromEntries(Object.entries(p).filter(([k, v]) => {
          if (k !== 'number' && !QA_PALACE_KEYS.has(k)) throw new Error(calT('不认识的字段') + ' ' + k);
          return k !== 'number' && v !== null && v !== undefined;
        }).map(([k, v]) => [k, asText(k, v)]));
      });
      const count = Object.keys(next.root).length + Object.values(next.palaces).reduce((t, p) => t + Object.keys(p).length, 0);
      qimenAuditDraft = next; qimenAuditLoaded = {count, warnings}; qimenAuditUndo = null;
      setTimeout(() => {render(); const msg = $('#qimen-audit-load-msg'); if (msg) announce(msg.textContent);});
    } catch (e) {loadMsg.className = 'inline-msg'; loadMsg.textContent = calT('无法填入：') + e.message;}
  });
  // 1. The moment: a chosen clock time in a zone (the usual case for a chart from elsewhere) or the birth moment.
  const when = append(setup, 'section', 'qr-step'); append(when, 'h3', 'qr-step-head', '核对哪个时刻');
  const row = append(when, 'div', 'inline-control');
  const mode = append(append(row, 'label', null, '起局时刻'), 'select'); mode.id = 'qimen-audit-mode';
  [['custom', '指定时间'], ['birth', '出生时间']].forEach(([value, text]) => {append(mode, 'option', null, text).value = value;});
  mode.value = d.mode;
  mode.addEventListener('change', () => {d.mode = mode.value; setTimeout(render);});
  if (d.mode === 'custom') {
    const at = createInput('日期与时间', 'datetime-local', d.custom, row); at.id = 'qimen-audit-when';
    at.addEventListener('input', () => {d.custom = at.value; refreshCount();});
    const zone = append(append(row, 'label', null, '时区'), 'select'); zone.id = 'qimen-audit-zone';
    copyZones(zone, d.zone); zone.addEventListener('change', () => {d.zone = zone.value; refreshCount();});
    const lateLine = append(row, 'label', 'check-line'); const late = append(lateLine, 'input'); late.type = 'checkbox'; late.id = 'qimen-audit-late-zi';
    late.checked = d.lateZi; lateLine.append(' 23:00 换日'); late.addEventListener('change', () => {d.lateZi = late.checked; refreshCount();});
    append(when, 'small', 'field-help', '按这个时区的钟表时间起局。参考盘若把 23:00 以后算作次日，勾选「23:00 换日」。');
  } else {
    append(when, 'small', 'field-help', '沿用出生资料里的时区、真太阳时和换日规则。');
    if ($('#hour_unknown').checked) append(when, 'p', 'inline-msg', '出生时辰不详：12:00 只是占位，用它起出的奇门盘没有意义。');
  }
  // 2. Where the reference came from: the request needs a citation and the school it claims.
  const from = append(setup, 'section', 'qr-step'); append(from, 'h3', 'qr-step-head', '参考盘的来源');
  const fromRow = append(from, 'div', 'inline-control qr-source');
  const source = createInput('参考来源', 'text', d.source, fromRow); source.id = 'qimen-audit-source'; source.maxLength = 512;
  source.placeholder = '书名与页码、软件与版本或公开链接'; source.addEventListener('input', () => {d.source = source.value; refreshCount();});
  const school = createInput('参考流派', 'text', d.school, fromRow); school.id = 'qimen-audit-school'; school.maxLength = 120;
  school.placeholder = '参考盘自称的流派，如 时家拆补转盘、置闰法';
  school.addEventListener('input', () => {d.school = school.value; refreshCount();});
  // 3. The chart itself: root fields, then the palaces in board order (4 9 2 / 3 5 7 / 8 1 6).
  const plate = append(setup, 'section', 'qr-step'); append(plate, 'h3', 'qr-step-head', '参考盘的盘面');
  append(plate, 'small', 'field-help', '照参考盘逐项选择，看不清或参考盘没有的项目留「—」，不参与比较。');
  const fill = append(plate, 'div', 'qr-prefill');
  const prefill = append(fill, 'button', 'tiny-button', '用玄枢当前盘预填'); prefill.type = 'button'; prefill.id = 'qimen-audit-prefill';
  prefill.addEventListener('click', () => qimenAuditPrefill(d));
  append(fill, 'small', 'field-help', '按第 1 步的时刻用玄枢起局，把空着的格子都填上，再把与参考盘不同的格子改掉。没改动的预填格子是玄枢自己的值，不参与比较，结果里另行列出；参考盘没有或看不清的项目请改回「—」。逐格对过、其余预填格子与参考盘相同时，按「其余预填格子与参考盘相同」，它们也参与比较。');
  const fillMsg = append(fill, 'p', 'inline-msg'); fillMsg.id = 'qimen-audit-prefill-msg'; fillMsg.setAttribute('role', 'status');
  if (qimenAuditPrefilled !== null) {
    fillMsg.className = 'inline-msg ok';
    fillMsg.textContent = qimenAuditPrefilled ? calT('已用玄枢的盘填入') + ' ' + qimenAuditPrefilled + calT(' 项') : calT('没有空着的格子需要预填');
    qimenAuditPrefilled = null;
  }
  // Step 1 named another moment after the prefill: its values now count as the reference's, and the note says so.
  const stalePre = append(fill, 'p', 'inline-msg', '第 1 步的时刻在预填后改过：预填的值是按原来的时刻排出的，现在当作参考盘的值参与比较；要按新的时刻对照，请再按一次「用玄枢当前盘预填」。');
  stalePre.id = 'qimen-audit-prefill-stale'; stalePre.hidden = true;
  // After checking every prefilled cell against the reference, the user can say the rest agree: they are compared too.
  const confirmPre = append(fill, 'button', 'tiny-button', '其余预填格子与参考盘相同'); confirmPre.type = 'button'; confirmPre.id = 'qimen-audit-prefill-confirm'; confirmPre.hidden = true;
  confirmPre.addEventListener('click', () => {d.prefill = null; setTimeout(() => {render(); const r = $('#qimen-audit-run:not(:disabled)') || $('#qimen-audit-prefill'); if (r) r.focus(); announce(calT('其余预填格子已算作参考盘的值，参与比较'));});});
  qaMarkers = [];
  const preRoot = key => () => {const now = qaPrefillNow(d); return now ? now.root[key] : undefined;};
  const prePalace = (n, key) => () => {const now = qaPrefillNow(d); return now ? (now.palaces[n] || {})[key] : undefined;};
  const root = append(plate, 'div', 'qr-root'); root.id = 'qimen-audit-root-form';
  QA_ROOT.forEach(([key, label, options]) => qaSelect(root, 'qimen-ref-' + key, label, options, d.root[key], v => {qaOwn(d, null, key); d.root[key] = v; refreshCount();}, null, null, preRoot(key)));
  const extraRoot = Object.keys(d.root).filter(k => !QA_ROOT.some(([key]) => key === k) && d.root[k] !== '');
  if (extraRoot.length) qaExtras(plate, d.root, extraRoot, 'field-help qr-extra-root');
  const board = append(plate, 'div', 'qr-board'); board.id = 'qimen-audit-board-form';
  [4, 9, 2, 3, 5, 7, 8, 1, 6].forEach(n => {
    const cell = append(board, 'fieldset', 'qr-cell' + (n === 5 ? ' center' : ''));
    const legend = qaPalaceName(append(cell, 'legend', 'qr-cell-head'), n, ...QA_BOARD[n]); legend.id = `qimen-ref-${n}-legend`;
    const fields = d.palaces[n] || (d.palaces[n] = {});
    // A palace with a value of the user's own stands out; one holding only prefilled values does not.
    const mark = () => cell.classList.toggle('is-filled', Object.entries(fields).some(([k, v]) => v !== '' && !qaKept(d, n, k, v)));
    const grid = append(cell, 'div', 'qr-fields');
    const shown = qaCellKeys(n);
    shown.forEach(([key, label, options]) =>
      qaSelect(grid, `qimen-ref-${n}-${key}`, label, options, fields[key], v => {qaOwn(d, n, key); fields[key] = v; refreshCount(); mark();}, null, legend.id, prePalace(n, key)));
    // The centre palace has no deity or door; such values from JSON are listed here with the other extras.
    const extra = Object.keys(fields).filter(k => !shown.some(([key]) => key === k) && fields[k] !== '');
    if (extra.length) qaExtras(cell, fields, extra, 'qr-extra');
    mark(); qaMarkers.push(mark);
  });
  const runRow = append(setup, 'div', 'qr-run');
  const run = append(runRow, 'button', 'scan-run', '核验参考盘'); run.id = 'qimen-audit-run'; run.type = 'button';
  const count = append(runRow, 'span', 'qr-count'); count.id = 'qimen-audit-count'; count.setAttribute('aria-live', 'polite');
  const clearAll = append(runRow, 'button', 'tiny-button', '清空盘面'); clearAll.id = 'qimen-audit-clear'; clearAll.type = 'button';
  clearAll.addEventListener('click', () => {qimenAuditUndo = {root: d.root, palaces: d.palaces, prefill: d.prefill}; d.root = {}; d.palaces = {}; d.prefill = null; setTimeout(() => {render(); const u = $('#qimen-audit-undo'); if (u) u.focus();});});
  // A clear can be taken back until the board is filled again.
  if (qimenAuditUndo) {
    const undo = append(runRow, 'button', 'tiny-button', '撤销清空'); undo.id = 'qimen-audit-undo'; undo.type = 'button';
    undo.addEventListener('click', () => {Object.assign(d, qimenAuditUndo); qimenAuditUndo = null; setTimeout(() => {render(); $('#qimen-audit-clear').focus();});});
  }
  const message = append(result, 'p', 'inline-msg'); message.id = 'qimen-audit-message'; message.setAttribute('role', 'alert');
  if (qimenAuditPending) {message.className = 'inline-msg progress'; message.textContent = '正在核验…';}
  else if (qimenAuditError) message.textContent = qimenAuditError;
  // The button says what is still missing instead of failing on the server; a result from other inputs says so.
  function refreshCount() {
    const payload = qimenAuditPayload(d), n = qimenAuditCount(payload), stale = $('#qimen-audit-stale');
    if (stale) stale.hidden = referenceAuditSent === JSON.stringify(payload);
    const noTime = d.mode === 'custom' && !d.custom, kept = qimenAuditKept(d).length;
    const preStale = $('#qimen-audit-prefill-stale'), preConfirm = $('#qimen-audit-prefill-confirm');
    if (preStale) preStale.hidden = !(d.prefill && !qaPrefillNow(d));
    if (preConfirm) preConfirm.hidden = !kept;
    qaMarkers.forEach(f => f());
    const missing = !n ? (kept ? '沿用预填的格子不参与比较：至少改动或选定一项' : '先在盘面上选至少一项') : noTime ? '还需填写日期与时间' : d.source.trim().length < 4 ? '还需填写参考来源（至少 4 个字）' : d.school.trim().length < 2 ? '还需填写参考流派' : '';
    count.textContent = '';
    if (n === 1) texts(count, '将比较 1 项'); else if (n) texts(count, '将比较 ', n, ' 项');
    if (kept) texts(append(count, 'span', 'qr-kept'), n ? ' · ' : '', '沿用预填、不参与比较：', kept, ' 项');
    if ((n || kept) && missing) count.append(' ');
    if (missing) append(count, 'span', 'qr-missing', missing);
    if (n) qimenAuditUndo = null;
    run.disabled = !!missing || qimenAuditPending;
    run.dataset.focusFallback = !missing || !n ? 'qimen-audit-mode' : noTime ? 'qimen-audit-when' : d.source.trim().length < 4 ? 'qimen-audit-source' : 'qimen-audit-school';
  }
  refreshCount();
  run.addEventListener('click', async () => {
    if (qimenAuditPending) return;
    const payload = qimenAuditPayload(d), kept = qimenAuditKept(d), mine = qimenAuditRun = {mode: d.mode};
    qimenAuditPending = true; qimenAuditError = ''; run.disabled = true; message.className = 'inline-msg progress'; message.textContent = '正在核验…';
    try {
      const [audit, chart] = await Promise.all([postJSON('/api/qimen-reference-audit', payload), postJSON('/api/qimen', {moment: payload.moment})]);
      if (qimenAuditRun !== mine) return;
      referenceAuditResult = {...audit, xsMode: d.mode, prefilled_unchanged: qaKeptExport(kept)}; referenceAuditChart = chart; referenceAuditSent = JSON.stringify(payload);
    } catch (e) {if (qimenAuditRun !== mine) return; qimenAuditError = calT('核验失败：') + e.message;}
    finally {if (qimenAuditRun === mine) {qimenAuditPending = false; qimenAuditRun = null;}}
    if (active !== 'qimen-audit') return;
    render();
    // After a failure the keyboard returns to the button (or the field it needs); after a result, to the result.
    const target = qimenAuditError ? ($('#qimen-audit-run:not(:disabled)') || $('#' + $('#qimen-audit-run').dataset.focusFallback)) : $('#qimen-audit-result');
    if (target) target.focus();
  });
  if (!referenceAuditResult) return;
  renderQimenAuditResult(referenceAuditResult, referenceAuditChart);
  refreshCount();
}
// The prefilled fields left unchanged go into the result and its export apart from the check, saying why.
const QA_KEPT_NOTE = '这些字段沿用玄枢预填、没有改动，是玄枢自己的值：没有发给核验，不计入 compared、matching 和 matches。';
const qaKeptExport = kept => kept.length ? {count: kept.length, note: QA_KEPT_NOTE, fields: kept} : undefined;
function renderQimenAuditResult(a, chart) {
  const out = append(result, 'section', 'qr-result'); out.id = 'qimen-audit-result'; out.tabIndex = -1;
  out.setAttribute('aria-labelledby', 'qimen-audit-result-title');
  append(out, 'h3', 'subheading', '核验结果').id = 'qimen-audit-result-title';
  const stale = append(out, 'p', 'info-inline', '表单已改动，下面仍是上次核验的结果。'); stale.id = 'qimen-audit-stale'; stale.hidden = true;
  const fields = a.fields || [];
  const summary = append(out, 'div', 'qr-summary' + (a.matches ? ' is-ok' : ' is-diff'));
  const big = append(summary, 'p', 'qr-big'); append(big, 'b', null, String(a.matching)); big.append(' / ' + a.compared);
  append(summary, 'p', 'qr-verdict', a.matches ? '全部提供字段一致' : '存在差异');
  // Prefilled fields left unchanged are XuanShu agreeing with itself: counted apart, never in the verdict.
  const kept = (a.prefilled_unchanged || {}).fields || [], keptAt = new Map(kept.map(x => [x.field, x.value]));
  if (kept.length) {
    const line = append(summary, 'p', 'qr-kept-note'); line.id = 'qimen-audit-prefilled';
    texts(append(line, 'b'), '沿用预填、不参与比较：', kept.length, ' 项');
    line.append(' ');
    append(line, 'span', null, '这些格子是玄枢自己的值，不计入上面的一致数和结论。');
  }
  const facts = append(summary, 'div', 'qr-facts');
  const ref = texts(append(facts, 'p'), '参考盘：');
  append(ref, 'span', null, a.reference_school + ' · ' + a.reference_source).dataset.noI18n = '';
  texts(append(facts, 'p'), '玄枢：', a.local_school);
  // The moment checked, with its zone, day-change rule and time system, so a printed result says what it describes.
  const m = a.moment || {};
  const when = texts(append(facts, 'p', 'qr-moment'), '起局时刻：', (m.birth_datetime || '').replace('T', ' ').slice(0, 16), ' · ', m.timezone || '', ' · ', m.late_zi_day_rollover ? '23:00 换日' : '00:00 换日');
  if (m.time_mode && m.time_mode !== 'clock') texts(when, ' · ', TIME_MODE_NAMES[m.time_mode] || m.time_mode);
  if (chart) texts(append(facts, 'p'), chart.solar_term, ' · ', chart.dun + chart.bureau + '局', ' · ', chart.yuan);
  const wrong = new Set(a.mismatches.map(x => x.field));
  // The plate follows from the bureau: a different dun or bureau explains most palace differences that follow.
  if (wrong.has('dun') || wrong.has('bureau'))
    append(out, 'p', 'feature-note', '参考盘的遁局与玄枢不同：地盘干按局数排布，天盘、星、门、神也随之而定，下面各宫的差异多半由此而来。先核对参考盘的定局方法（如拆补、置闰）和所用节气时刻。');
  const rootRows = fields.filter(x => !x.field.startsWith('palaces.')), keptRoot = kept.filter(x => !x.field.startsWith('palaces.'));
  if (rootRows.length || keptRoot.length) {
    const table = append(append(out, 'div', 'table-wrap'), 'table', 'data-table qr-root-table'); table.id = 'qimen-audit-root';
    append(table, 'caption', 'visually-hidden', '盘面字段');
    const hr = append(append(table, 'thead'), 'tr');
    ['项目', '参考盘', '玄枢', '结果'].forEach(x => {const th = append(hr, 'th', null, x); th.scope = 'col';});
    const body = append(table, 'tbody');
    rootRows.forEach(x => {
      const tr = append(body, 'tr', x.match ? 'is-ok' : 'is-diff');
      const th = append(tr, 'th', null, QA_LABELS[x.field] || x.field); th.scope = 'row';
      append(tr, 'td', null, qaValueText(x.field, x.reference)); append(tr, 'td', null, qaValueText(x.field, x.ours));
      append(tr, 'td', 'qr-mark ' + (x.match ? 'is-ok' : 'is-diff'), x.match ? '一致' : '不同');
    });
    keptRoot.forEach(x => {
      const tr = append(body, 'tr', 'is-prefill');
      const th = append(tr, 'th', null, QA_LABELS[x.field] || x.field); th.scope = 'row';
      append(tr, 'td', null, '—'); append(tr, 'td', null, qaValueText(x.field, x.value));
      append(tr, 'td', 'qr-mark is-prefill', '沿用预填');
    });
  }
  if (chart) {
    const byPalace = {};
    fields.filter(x => x.field.startsWith('palaces.')).forEach(x => {const [, n, key] = x.field.split('.'); (byPalace[n] = byPalace[n] || {})[key] = x;});
    const board = append(out, 'div', 'qr-board qr-board-result'); board.id = 'qimen-audit-board';
    [4, 9, 2, 3, 5, 7, 8, 1, 6].forEach(n => {
      const p = chart.palaces.find(x => x.number === n), seen = byPalace[n] || {};
      const rows = Object.values(seen), bad = rows.filter(x => !x.match).length;
      const cell = append(board, 'div', 'qr-cell' + (n === 5 ? ' center' : '') + (rows.length ? (bad ? ' is-diff' : ' is-ok') : ' is-none'));
      cell.id = 'qimen-audit-palace-' + n;
      const head = append(cell, 'div', 'qr-cell-head'); qaPalaceName(append(head, 'span'), n, p.trigram, p.direction);
      append(head, 'small', 'qr-cell-score', rows.length ? (bad ? '不同 ' + bad + ' / ' + rows.length : '一致 ' + rows.length + ' / ' + rows.length) : '未对照');
      const list = append(cell, 'dl', 'qr-values');
      const shown = qaCellKeys(n);
      shown.forEach(([key, label]) => {
        const x = seen[key], line = append(list, 'div', 'qr-value' + (x ? (x.match ? ' is-ok' : ' is-diff') : ''));
        append(line, 'dt', null, label);
        const dd = append(line, 'dd');
        const ours = append(dd, 'span', 'qr-ours' + (key.endsWith('_stem') ? ' ' + stemClass(p[key]) : ''), key === 'void' ? (p.void ? '空亡' : '不空') : (p[key] || '—'));
        if (key.endsWith('_stem')) ours.dataset.noI18n = '';
        if (x && x.match) append(dd, 'span', 'qr-mark is-ok', '一致');
        if (x && !x.match) texts(append(dd, 'span', 'qr-mark is-diff'), '参考', ' ', key === 'void' ? (x.reference ? '空亡' : '不空') : qaValueText(key, x.reference));
        if (!x && keptAt.has(`palaces.${n}.${key}`)) {line.classList.add('is-prefill'); append(dd, 'span', 'qr-mark is-prefill', '沿用预填');}
      });
      Object.values(seen).filter(x => !shown.some(([key]) => x.field.endsWith('.' + key))).forEach(x => {
        const key = x.field.split('.').pop(), line = append(list, 'div', 'qr-value ' + (x.match ? 'is-ok' : 'is-diff'));
        append(line, 'dt', null, QA_LABELS[key] || key);
        const dd = append(line, 'dd'); append(dd, 'span', 'qr-ours', qaValueText(key, x.ours));
        if (x.match) append(dd, 'span', 'qr-mark is-ok', '一致'); else texts(append(dd, 'span', 'qr-mark is-diff'), '参考', ' ', qaValueText(key, x.reference));
      });
    });
    append(out, 'p', 'field-help', kept.length ? '九宫是玄枢按同一时刻排出的盘；你填过的项目标出「一致」或参考盘的写法，标「沿用预填」的是没改动的预填值，与没填的项目一样只作对照，不计入结果。'
      : '九宫是玄枢按同一时刻排出的盘；你填过的项目标出「一致」或参考盘的写法，没填的项目只作对照，不计入结果。');
  }
  a.notes.forEach(x => note(out, x));
}
// Five phases → CSS class; the colours live in style.css for both themes.
registerFeature('qimen', {
  pages: {qimen: renderQimen, 'qimen-audit': renderQimenAudit},
  reset() {
    qimenResult = null; qimenFingerprint = null; qimenTicket++;
    // The 此刻 chart reads the birth form's day-change rule, so it is cast again for the new chart once the page has
    // drawn (refreshQimenNow does nothing unless the page is open on 此刻), not left empty until the minute check.
    setTimeout(refreshQimenNow);
    // A reference chart for a chosen moment does not depend on the birth; one for the birth moment does.
    if (!referenceAuditResult || referenceAuditResult.xsMode !== 'custom') {referenceAuditResult = null; referenceAuditChart = null; referenceAuditSent = null;}
    // So with a check still out: one for the birth moment is dropped, one for a chosen moment lands as usual.
    if (qimenAuditRun && qimenAuditRun.mode !== 'custom') {qimenAuditRun = null; qimenAuditPending = false;}
  },
  // The note on prefilled fields left out of the check is written in the interface language of the moment.
  exports: {qimen: ['奇门遁甲', () => qimenResult], qimen_reference_audit: ['奇门逐宫核验', () => referenceAuditResult && referenceAuditResult.prefilled_unchanged
    ? {...referenceAuditResult, prefilled_unchanged: {...referenceAuditResult.prefilled_unchanged, note: calT(QA_KEPT_NOTE)}} : referenceAuditResult]},
});
