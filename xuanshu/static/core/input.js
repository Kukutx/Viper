'use strict';
// Birth form input: time zones, the daylight-saving choice, readInput/setInput and the JSON request helper.
function ensureZone(select, zone) {
  if (select.id === 'timezone') fillTimeZones();
  if (zone && ![...select.options].some(o => o.value === zone)) append(select, 'option', null, zone).value = zone;
}
function copyZones(select, zone) {
  fillTimeZones();
  select.classList.add('zone-select');
  select.append(...[...$('#timezone').children].map(node => node.cloneNode(true)));
  ensureZone(select, zone);
  if (zone) select.value = zone;
}
// Chromium lists some zones under their old CLDR names; the list shows the current IANA name (the server takes both).
const RENAMED_ZONES = {
  'Africa/Asmera': 'Africa/Asmara', 'America/Buenos_Aires': 'America/Argentina/Buenos_Aires',
  'America/Catamarca': 'America/Argentina/Catamarca', 'America/Coral_Harbour': 'America/Atikokan',
  'America/Cordoba': 'America/Argentina/Cordoba', 'America/Godthab': 'America/Nuuk',
  'America/Indianapolis': 'America/Indiana/Indianapolis', 'America/Jujuy': 'America/Argentina/Jujuy',
  'America/Louisville': 'America/Kentucky/Louisville', 'America/Mendoza': 'America/Argentina/Mendoza',
  'Asia/Calcutta': 'Asia/Kolkata', 'Asia/Katmandu': 'Asia/Kathmandu', 'Asia/Rangoon': 'Asia/Yangon',
  'Asia/Saigon': 'Asia/Ho_Chi_Minh', 'Atlantic/Faeroe': 'Atlantic/Faroe', 'Europe/Kiev': 'Europe/Kyiv',
  'Pacific/Enderbury': 'Pacific/Kanton', 'Pacific/Ponape': 'Pacific/Pohnpei', 'Pacific/Truk': 'Pacific/Chuuk',
};
// The full list (about 420 zones, each with its current UTC offset) takes tens of milliseconds to build, so it is
// built once when first needed: on first use of the field, for a copy of it, or once start-up has finished.
let zonesFilled = false;
function fillTimeZones() {
  if (zonesFilled) return;
  zonesFilled = true;
  const tz = $('#timezone');
  let zones = [];
  try {zones = Intl.supportedValuesOf('timeZone');} catch (_) {return;}
  if (!zones.length) return;
  zones = [...new Set(zones.map(zone => RENAMED_ZONES[zone] || zone))].sort();
  // Moving the options out and back loses the selection (the last one moved would stay selected), so keep it.
  const chosen = tz.value, common = elt('optgroup'); common.label = '常用';
  common.append(...tz.children); tz.append(common); tz.value = chosen;
  const listed = new Set([...tz.options].map(o => o.value)), now = new Date(), groups = new Map();
  zones.forEach(zone => {
    if (listed.has(zone)) return;
    const region = zone.includes('/') ? zone.split('/')[0] : 'Etc';
    if (!groups.has(region)) {const group = elt('optgroup'); group.label = region; groups.set(region, group);}
    let offset = '';
    try {offset = new Intl.DateTimeFormat('en-US', {timeZone: zone, timeZoneName: 'shortOffset'}).formatToParts(now).find(part => part.type === 'timeZoneName').value.replace('GMT', 'UTC');}
    catch (_) { /* the zone name alone */ }
    append(groups.get(region), 'option', null, zone.replace(/_/g, ' ') + (offset ? ' · ' + offset : '')).value = zone;
  });
  groups.forEach(group => tz.append(group));
}
// Before the select-sizing listeners (app/view.js) measure the field, so its list opens complete.
['pointerdown', 'focusin', 'keydown'].forEach(type => document.addEventListener(type, event => {if (event.target && event.target.id === 'timezone') fillTimeZones();}, true));
whenIdle(fillTimeZones);
// Daylight saving: a clock time in the hour that repeats when the clocks go back happened twice, and one in the hour
// skipped when they go forward never showed on the clock. Either is asked about rather than guessed. The server decides
// (the browser's own zone data can be older than the server's, and they disagreed for New Zealand, Moldova and older
// years): its refusal names the two offsets the clock could have shown, the page asks which one, and the answer is sent
// with the birth time (the server reads an explicit offset as that instant). It is kept only for the clock time and
// zone it was chosen for.
// Old local mean times have offsets with seconds (Riyadh +03:06:52); they are kept, not rounded to the minute.
const offsetText = minutes => {
  const a = Math.round(Math.abs(minutes) * 60), pad = n => String(n).padStart(2, '0');
  return (minutes < 0 ? '-' : '+') + pad(Math.floor(a / 3600)) + ':' + pad(Math.floor(a % 3600 / 60)) + (a % 60 ? ':' + pad(a % 60) : '');
};
const offsetMinutes = text => {const m = /^([+-])(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(text); return m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3]) + Number(m[4] || 0) / 60) : null;};
// The server's refusal of a repeated or skipped clock time, with the two offsets it names (before and after the change).
function serverDstCase(message, local, zone) {
  const m = /(Ambiguous|nonexistent) daylight-saving[^(]*\(UTC offsets ([+-][\d:]+) or ([+-][\d:]+)\)/.exec(message || '');
  const offsets = m ? [offsetMinutes(m[2]), offsetMinutes(m[3])] : [];
  if (!m || offsets.includes(null) || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local)) return null;
  return {kind: m[1] === 'Ambiguous' ? 'repeat' : 'skip', offsets, local, zone};
}
function chosenOffset() {
  const box = $('#utc_offset');
  return box.value && box.dataset.for === $('#birth_datetime').value + '|' + $('#timezone').value ? box.value : '';
}
function showDstChoice(info) {
  const box = $('#dst-choice'); box.replaceChildren(); box.hidden = false; box.dataset.for = info.local + '|' + info.zone;
  append(box, 'p', 'dst-choice-title', info.kind === 'repeat'
    ? '这个钟表时间在当地拨回时钟时出现了两次，请选按哪一次排盘：'
    : '这个钟表时间在当地拨快时钟时被跳过了，当时的钟表上没有这一刻。请核对出生记录，或选按哪个偏移理解：').id = 'dst-choice-title';
  const row = append(box, 'div', 'dst-choice-actions');
  info.offsets.forEach((off, i) => {
    const button = append(row, 'button', 'tiny-button'); button.type = 'button'; button.id = 'dst-choice-' + i;
    if (info.kind === 'repeat') texts(button, i ? '较晚的一次' : '较早的一次', ' · UTC' + offsetText(off));
    else {
      // A skipped time read with one offset is an instant when the clock already showed the other one, so the clock
      // read the typed time moved by their difference; the date too when that is another day (Samoa skipped 30 December 2011).
      const at = new Date(Date.parse(info.local + ':00Z') + (info.offsets[1 - i] - off) * 60000).toISOString();
      const shown = (at.slice(0, 10) === info.local.slice(0, 10) ? '' : at.slice(0, 10) + ' ') + at.slice(11, 16);
      texts(button, i ? '按拨钟后的偏移' : '按拨钟前的偏移', ' UTC' + offsetText(off) + ' · ', '相当于', ' ' + shown);
    }
    button.addEventListener('click', () => {
      box.hidden = true; box.replaceChildren();
      // The choice was made for one clock time and zone; if either has changed since (a city preset, 时辰不详, a lunar
      // date), the new values are checked afresh instead.
      if ($('#birth_datetime').value !== info.local || $('#timezone').value !== info.zone) {form.requestSubmit(); return;}
      const keep = $('#utc_offset'); keep.value = offsetText(off); keep.dataset.for = info.local + '|' + info.zone;
      form.requestSubmit();
    });
  });
  append(box, 'p', 'field-help', '所选偏移只用于这一个钟表时间，改动出生时间或时区后需要重新选择。');
  $('#dst-choice-0').focus();
}
// The choice belongs to the clock time and zone it was asked for: any edit of the form takes it away (the birth
// panel's updateStaleBirthNotice runs this on every edit).
function hideStaleDstChoice() {
  const box = $('#dst-choice');
  if (!box.hidden && box.dataset.for !== $('#birth_datetime').value + '|' + $('#timezone').value) box.hidden = true;
}
function readInput() {
  return {
    birth_datetime: $('#birth_datetime').value + chosenOffset(),
    timezone: $('#timezone').value,
    gender: $('#gender').value,
    late_zi_day_rollover: $('#late_zi_day_rollover').checked,
    leap_month_second_half_as_next: $('#leap_month_second_half_as_next').checked,
    time_mode: $('#time_mode').value,
    longitude: $('#longitude').value.trim() === '' ? null : Number($('#longitude').value),
  };
}
// The birth of the chart shown (a copy), or the form's while no chart is shown: what every tool about the chart sends,
// so edits on the form not yet cast never reach a result that is matched against, and labelled as, the chart shown.
const chartBirth = () => currentInput ? {...currentInput} : readInput();
const chartHourUnknown = () => currentInput ? currentHourUnknown : $('#hour_unknown').checked;
function setInput(data) {
  // A birth time saved with the offset chosen for a daylight-saving hour puts the offset back beside the clock time.
  const offset = typeof data.birth_datetime === 'string' && /([+-]\d{2}:\d{2}(?::\d{2})?|Z)$/.exec(data.birth_datetime.slice(16));
  if (offset) data = {...data, birth_datetime: data.birth_datetime.slice(0, 16)};
  if (offset && offset[1] === 'Z') offset[1] = '+00:00';
  for (const name of ['birth_datetime', 'timezone', 'gender']) {
    const control = $('#' + name);
    if (typeof data[name] === 'string') {
      if (name === 'timezone') ensureZone(control, data[name]);
      control.value = data[name];
    }
  }
  const keep = $('#utc_offset'); keep.value = offset ? offset[1] : ''; keep.dataset.for = offset ? data.birth_datetime + '|' + data.timezone : '';
  $('#dst-choice').hidden = true;
  $('#late_zi_day_rollover').checked = !!data.late_zi_day_rollover;
  $('#leap_month_second_half_as_next').checked = data.leap_month_second_half_as_next !== false;
  $('#time_mode').value = data.time_mode || 'clock';
  $('#longitude').value = data.longitude ?? '';
  updateGeoControls();
  updateDemoBirthWarning();
  updateStaleBirthNotice();
}
// Server messages a person can act on, in the page's own words; any other message is shown as it comes.
function friendlyError(message) {
  if (/Ambiguous daylight-saving/.test(message)) return '这个钟表时间在当地拨回时钟时出现了两次，需要指明当时的 UTC 偏移。';
  if (/nonexistent daylight-saving/.test(message)) return '这个钟表时间在当地拨快时钟时被跳过了，请核对出生时间。';
  if (/Unknown IANA timezone/.test(message)) return '时区无效或为空，请在时区里重新选择。';
  if (/Supported birth years/.test(message)) return '出生年份需在 1901–2099 之间。';
  return message;
}
async function postJSON(path, body, signal) {
  const token = $('#api_token').value;
  const response = await fetch(path, {
    method: 'POST',
    headers: {'Content-Type': 'application/json', ...(token ? {'Authorization': 'Bearer ' + token} : {})},
    body: JSON.stringify(body), signal,
  });
  let data;
  try {data=await response.json();}
  catch (_) {throw new Error(`服务返回了无法解析的响应（HTTP ${response.status}），请检查服务地址或代理配置`);}
  if (!response.ok) {
    const message=data?.detail;
    const detail=typeof message==='string' ? message : (Array.isArray(message) ? message.map(x=>x.msg).join('; ') : JSON.stringify(message || data));
    if(response.status===401)throw new Error('请检查 API 访问令牌（401）：'+detail);
    if(response.status===403)throw new Error('访问被拒绝（403），请检查服务来源与权限：'+detail);
    // A message a person can act on replaces the raw one in every form; the raw text stays on the error for callers
    // that read it (the birth form opens its daylight-saving choice from it).
    const friendly=friendlyError(detail), error=new Error(friendly!==detail?friendly:`HTTP ${response.status}：${detail}`);
    error.detail=detail;
    throw error;
  }
  return data;
}
