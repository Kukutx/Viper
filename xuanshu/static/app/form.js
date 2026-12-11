'use strict';
// The birth panel: stale-result notice, validation, submit, saved profiles, unknown hour, lunar entry, summary.
function updateStaleBirthNotice() {
  recheckFieldProblems();
  hideStaleDstChoice();  // also for values set directly (时辰不详, a lunar date) rather than typed
  const fingerprint=JSON.stringify(readInput());
  const outdatedChart=!!currentInput && fingerprint !== JSON.stringify(currentInput);
  const outdatedQimen=!!qimenResult && !!qimenFingerprint && fingerprint !== qimenFingerprint;
  const outdated=outdatedChart || outdatedQimen || dateScanStale() || importStale();
  $('#stale-birth-warning').hidden = !outdated;
  // The collapsed summary's dot means the chart on screen was cast from exactly this data.
  $('#input-panel').classList.toggle('is-current', !!currentInput && !outdatedChart);
  const importNotice = document.getElementById('import-stale'); if (importNotice) importNotice.hidden = !importStale();
  if (outdated) {
    $('#result-subtitle').textContent = '出生资料已更改：旧命盘需要重新生成';
    $('#download-json').disabled = true;
  } else if (currentInput) {
    $('#result-subtitle').textContent = currentInput.birth_datetime.replace('T',' ') + ' · ' + currentInput.timezone;
    $('#download-json').disabled = false;
  }
  // The data page offers downloads only while the export does; it redraws when that changes.
  if (active === 'json' && current && jsonDrawnStale !== $('#download-json').disabled) render();
}
for (const type of ['input','change']) {
  form.addEventListener(type, event => {
    if (event.target.id !== 'api_token') updateStaleBirthNotice();
    else if (type === 'change' && active === 'integration' && (capabilitiesError || (agentCatalog && agentCatalog.failed))) render();
    else if (type === 'change' && active === 'professional' && capabilitiesError) render();
    // The professional page's guards and its stale-result note follow every birth field as it changes.
    if (type === 'change' && active === 'professional' && event.target.id !== 'api_token') render();
  });
}
// The browser's own validation bubble ignores the colour theme and speaks the browser's language rather than the
// interface's ("Please enter a valid value. The two nearest valid values are…"). The form checks itself instead:
// each problem is written under its field in the interface language, the field is marked for screen readers and
// focused, and the message clears as soon as the value is fixed. The lunar converter's fields have their own button
// and never hold back the birth form.
const FIELD_PROBLEMS = {
  birth_datetime: {valueMissing: '请填写出生日期与时间', badInput: '日期或时间没填完整：年、月、日、时、分都要填',
    rangeUnderflow: '出生时间需在 1901 年到 2099 年之间', rangeOverflow: '出生时间需在 1901 年到 2099 年之间'},
  longitude: {valueMissing: '按太阳时计算需要出生地经度：选择出生城市，或填写经度（东经为正、西经为负）',
    badInput: '经度只能填数字，例如 104.0667', rangeUnderflow: '经度需在 -180 到 180 之间（东经为正、西经为负）',
    rangeOverflow: '经度需在 -180 到 180 之间（东经为正、西经为负）', stepMismatch: '经度最多保留 4 位小数，例如 104.0667'},
};
// In this order: a half-typed date is both missing and bad input, and the half-typed part is what to fix.
const GENERIC_PROBLEMS = {badInput: '格式不正确', valueMissing: '这一项需要填写', typeMismatch: '格式不正确',
  rangeUnderflow: '超出可填写的范围', rangeOverflow: '超出可填写的范围', stepMismatch: '数值的精度超出范围', tooLong: '内容太长'};
const checkedFields = () => [...form.elements].filter(el => el.willValidate && !el.closest('#lunar-entry'));
function fieldProblem(el) {
  if (el.validity.valid) return '';
  const kind = Object.keys(GENERIC_PROBLEMS).find(key => el.validity[key]) || 'badInput';
  return (FIELD_PROBLEMS[el.id] || {})[kind] || GENERIC_PROBLEMS[kind];
}
function showFieldProblem(el, text) {
  const id = el.id + '-problem';
  let note = document.getElementById(id);
  const described = (el.getAttribute('aria-describedby') || '').split(' ').filter(x => x && x !== id);
  if (!text) {
    if (note) note.remove();
    el.removeAttribute('aria-invalid');
    if (described.length) el.setAttribute('aria-describedby', described.join(' ')); else el.removeAttribute('aria-describedby');
    return;
  }
  if (!note) {note = elt('p', 'field-problem'); note.id = id; el.after(note);}
  note.textContent = text;
  el.setAttribute('aria-invalid', 'true');
  el.setAttribute('aria-describedby', [...described, id].join(' '));
}
form.noValidate = true;
form.addEventListener('submit', event => {
  const bad = checkedFields().filter(el => !el.validity.valid);
  checkedFields().forEach(el => showFieldProblem(el, fieldProblem(el)));
  if (!bad.length) return;
  // Runs before the casting handler below (a capture listener on the form itself goes first) and stops it.
  event.preventDefault(); event.stopImmediatePropagation();
  // An error from an earlier cast no longer applies to what is on the form now.
  $('#error').hidden = true; $('#dst-choice').hidden = true;
  setBirthPanelCollapsed(false);
  const first = bad[0], section = first.closest('details');
  if (section) section.open = true;
  first.focus();
  // Emptied first, so the same words said again (Enter pressed twice in the same field) are read again.
  announce(''); requestAnimationFrame(() => announce(fieldProblem(first)));
}, true);
// Every field already marked is checked again whenever the birth data changes: typed, filled by a city choice (which
// also drops or brings back the need for a longitude), by the lunar converter or from a saved profile. Nothing is
// marked on leaving a field: the note it adds would push the 生成命盘 button down under a pointer on its way to it.
function recheckFieldProblems() {
  form.querySelectorAll('[aria-invalid=true]').forEach(el => showFieldProblem(el, fieldProblem(el)));
}
for (const type of ['input', 'change']) form.addEventListener(type, recheckFieldProblems);
// Enter in the lunar fields converts the lunar date (as the button beside them does) instead of casting a chart from
// the Gregorian date above, which those fields do not change.
$('#lunar-entry').addEventListener('keydown', event => {
  if (event.key !== 'Enter' || !(event.target instanceof HTMLInputElement) || event.isComposing) return;
  event.preventDefault();
  $('#lunar-fill').click();
});
// One cast at a time: the same birth asked again while it is on its way waits for that reply, another birth replaces
// it (the older request is aborted), so the chart shown is always the one asked for last, whichever reply lands first.
const castSlot = requestSlot();
form.addEventListener('submit', async event => {
  event.preventDefault();
  const data = readInput(), hourUnknown = $('#hour_unknown').checked, key = JSON.stringify([data, hourUnknown]);
  if (castSlot.pending === key) return;
  const run = $('#run-btn'); const error = $('#error');
  error.hidden = true;
  const local = $('#birth_datetime').value, zone = $('#timezone').value, guessed = !chosenOffset();
  $('#dst-choice').hidden = true;
  run.disabled = true; run.setAttribute('aria-busy', 'true'); run.querySelector('span').textContent = '正在计算…';
  try {
    const reply = await castSlot.run(key, signal => Promise.all([
      postJSON('/api/combined', data, signal), postJSON('/api/analyze', data, signal),
    ]));
    if (reply === STALE) return;
    const [chart, reading] = reply;
    current = {...chart, reading}; currentInput = data; document.body.classList.add('has-chart');
    Object.values(chartSlots).forEach(slot => slot.reset());
    consultResult=null;consultCursor=null;consultRunKey=null;
    // A pasted-chart check belongs to the chart it ran on, unless this cast is the one its rule or hour asked for.
    if (!importRecheck) {importResult = null; importBirth = null; importHourPick = null; importFocusAfter = false;}
    pairResult = null; pairZiweiResult = null; annualResult = null; timelineResult=null; timeResult = null; timeRun = null; timeLongitude = ''; windowResult = null; reportResult = null; deepResult=null; qualityResult = null;
    dayunResult=null;dayunKey=null;dayunError='';autoOpened=new Set();boundaryResult=null;qimenResult=null;qimenFingerprint=null;qimenTicket++;professionalResult=null;professionalSent=null;professionalError=null;professionalTicket++;professionalPending=false;if (!referenceAuditResult || referenceAuditResult.xsMode !== 'custom') {referenceAuditResult=null;referenceAuditChart=null;referenceAuditSent=null;}
    ruleMatrixResult = null; ruleMatrixKey = ''; ruleMatrixError = ''; groupResult = null; groupKey = null;
    // A group reply still on its way belongs to the previous chart.
    ++groupYearTicket; groupYearPending = false; groupYearError = ''; groupRun = null; groupRunError = ''; luckYearTyped = {};
    ++pairYearTicket; pairYearPending = false; pairYearError = ''; pairRunning = false; pairRunError = '';
    horoscopeResult = null; horoscopeKey = null; horoscopeError = ''; horoscopeResultKey = null;
    selectedPalace = '命宫'; ziweiLayer.decade = null; currentHourUnknown = hourUnknown;
    $('#result-subtitle').textContent = data.birth_datetime.replace('T',' ') + ' · ' + data.timezone;
    $('#download-json').disabled = false;
    updateStaleBirthNotice();
    if (active === 'chat' && event.submitter && event.submitter.id === 'run-btn') activateTab(tabs.find(t => t.dataset.tab === 'bazi'));
    else render();
    announce('命盘已生成：' + data.birth_datetime.replace('T', ' '));
    if (compactScreen && compactScreen.matches) {setBirthPanelCollapsed(true); $('#workspace').scrollIntoView({block: 'start'});}
  } catch (err) {
    importRecheck = false; importFocusAfter = false;
    // The message or question sits in the form, so a folded form opens to show it.
    setBirthPanelCollapsed(false);
    // A repeated or skipped clock time: ask which offset the clock showed, then cast again with it.
    const asked = guessed && serverDstCase(err.detail, local, zone);
    if (asked && $('#birth_datetime').value === local && $('#timezone').value === zone) showDstChoice(asked);
    else {error.textContent = '计算失败：' + friendlyError(err.message); error.hidden = false; announce(error.textContent);}
  }
  // A newer cast still out keeps the button busy.
  finally {if (castSlot.pending === null) {run.disabled = false; run.removeAttribute('aria-busy'); run.querySelector('span').textContent = '生成命盘';}}
});
$('#download-json').addEventListener('click', () => {
  if (!current || (currentInput && JSON.stringify(readInput()) !== JSON.stringify(currentInput))) return;
  // The file name never carries the birth date: a downloads folder or a shared file list would show it.
  downloadJSON(jsonData(), 'xuanshu-chart.json');
});
function loadProfiles() {
  try {
    const data = JSON.parse(localStorage.getItem(profileKey) || '[]');
    return Array.isArray(data) ? data.filter(x => x && typeof x.id === 'string' && typeof x.label === 'string' && x.data && typeof x.data === 'object').slice(0,20) : [];
  } catch (_) {return [];}
}
function setFeedback(text) {$('#profile-feedback').textContent = text;}
function showProfiles() {
  const select = $('#profiles'); const currentID = select.value;
  select.replaceChildren();
  const list = loadProfiles();
  $('#load-profile').disabled = $('#remove-profile').disabled = !list.length;
  if (!list.length) {const op = append(select, 'option', null, '暂无本地档案'); op.value = ''; return;}
  list.forEach(x => {const op = append(select, 'option', 'user-text', x.label); op.value = x.id;});
  if (list.some(x => x.id === currentID)) select.value = currentID;
}
$('#save-profile').addEventListener('click', () => {
  const label = $('#profile_name').value.trim();
  if (!label) {setFeedback('先填写档案标签'); return;}
  const profiles = loadProfiles();
  if (profiles.length >= 20) {setFeedback('最多保存 20 条，请先删除旧档案'); return;}
  const id = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2,10);
  profiles.push({id, label, data: readInput(), hour_unknown: $('#hour_unknown').checked});
  try {localStorage.setItem(profileKey, JSON.stringify(profiles)); showProfiles(); $('#profiles').value = id; setFeedback('仅保存在当前浏览器。');}
  catch (_) {setFeedback('保存失败：当前浏览器无法使用本地存储');}
});
$('#load-profile').addEventListener('click', () => {
  const entry = loadProfiles().find(x => x.id === $('#profiles').value);
  if (!entry) {setFeedback('请选择有效档案'); return;}
  setInput(entry.data); $('#hour_unknown').checked = entry.hour_unknown === true; updateHourUnknown();
  setFeedback('已载入档案，正在计算。'); form.requestSubmit();
});
$('#remove-profile').addEventListener('click', async () => {
  const chosen = $('#profiles').value;
  if (!chosen) {setFeedback('请选择要删除的档案'); return;}
  if (!await xsConfirm('删除所选档案？它在本机保存的对话、记忆和人生事件也会一起删除。', {confirmLabel: '删除', danger: true})) return;
  try {localStorage.setItem(profileKey, JSON.stringify(loadProfiles().filter(x => x.id !== chosen))); showProfiles(); purgeChatStores(); setFeedback('已从本机浏览器删除所选档案及其对话、记忆和人生事件。'); if (active === 'chat') render();}
  catch (_) {setFeedback('删除失败：浏览器存储不可用');}
});
showProfiles();

// Unknown birth hour: cast the same day once per double hour and show what changes.
const HOUR_SAMPLES = [['早子', '00:30'], ['丑', '02:00'], ['寅', '04:00'], ['卯', '06:00'], ['辰', '08:00'], ['巳', '10:00'],
  ['午', '12:00'], ['未', '14:00'], ['申', '16:00'], ['酉', '18:00'], ['戌', '20:00'], ['亥', '22:00'], ['晚子', '23:30']];
// Clock time whose effective (solar-time) reading is `time` on `day`; shift is effective minus clock, in minutes.
function clockFor(day, time, shift) {
  const [y, m, d] = day.split('-').map(Number), [hh, mm] = time.split(':').map(Number);
  const at = new Date(Date.UTC(y, m - 1, d, hh, mm) - Math.round(shift) * 60000);
  const pad = n => String(n).padStart(2, '0');
  return `${at.getUTCFullYear()}-${pad(at.getUTCMonth() + 1)}-${pad(at.getUTCDate())}T${pad(at.getUTCHours())}:${pad(at.getUTCMinutes())}`;
}
async function loadHourCandidates(key) {
  const base = currentInput;
  const day = base.birth_datetime.slice(0, 10);
  const shift = (current.bazi.time_basis && current.bazi.time_basis.effective_shift_minutes) || 0;
  const rows = await Promise.all(HOUR_SAMPLES.map(async ([label, time]) => {
    const when = clockFor(day, time, shift);
    const chart = await postJSON('/api/combined', {...base, birth_datetime: when});
    const z = chart.ziwei, b = chart.bazi;
    const ming = z.palaces.find(p => p.is_ming);
    // Label each row from the hour the engine actually assigned, not from the sample.
    const branch = b.pillars.hour.branch;
    const name = branch === '子' ? (label === '晚子' ? '晚子' : '早子') : branch;
    return {label: name, time: when.slice(0, 10) === day ? when.slice(11) : when.replace('T', ' '), pillars: b.pillars,
      ming: z.ming_palace, shen: z.shen_palace, bureau: z.five_elements_bureau, ming_stars: ming ? ming.main_stars : []};
  }));
  hourCandidates = {key, rows};
}
function renderHourUnknown(parent) {
  const box = append(parent, 'section', 'hour-unknown');
  append(box, 'h4', null, '时辰不详：哪些部分不受时辰影响');
  const key = JSON.stringify(currentInput);
  if (!hourCandidates || hourCandidates.key !== key) {
    append(box, 'p', 'field-help', '下面的命盘按 12:00 占位。比较十二个时辰，可以看出哪些柱位和宫位在整天里都不变，哪些需要先确定时辰。');
    const run = append(box, 'button', 'tiny-button', '比较十二个时辰'); run.type = 'button'; run.id = 'hour-compare';
    const message = append(box, 'p', 'inline-msg');
    run.addEventListener('click', async () => {
      run.disabled = true; message.className = 'inline-msg progress'; message.textContent = '正在逐个时辰排盘…';
      try {await loadHourCandidates(key); render(); announce('十二时辰对照已生成');}
      catch (e) {message.className = 'inline-msg'; message.textContent = '比较失败：' + e.message; run.disabled = false;}
    });
    return;
  }
  const rows = hourCandidates.rows;
  const stable = append(box, 'div', 'stable-list');
  [['year', '年柱'], ['month', '月柱'], ['day', '日柱']].forEach(([key, name]) => {
    const values = [...new Set(rows.map(r => r.pillars[key].stem + r.pillars[key].branch))];
    append(stable, 'span', 'stable-tag ' + (values.length === 1 ? 'stable' : 'changing'),
      name + ' ' + values.join(' / ') + (values.length === 1 ? ' · 全天不变' : ' · 随时辰变化'));
  });
  const bureaus = [...new Set(rows.map(r => r.bureau))];
  append(stable, 'span', 'stable-tag changing', '时柱、紫微命宫 · 随时辰变化');
  append(stable, 'span', 'stable-tag ' + (bureaus.length === 1 ? 'stable' : 'changing'), '五行局 ' + bureaus.join(' / ') + (bureaus.length === 1 ? ' · 全天不变' : ' · 随时辰变化'));
  const table = append(append(box, 'div', 'table-wrap'), 'table', 'data-table');
  const head = append(append(table, 'thead'), 'tr');
  ['时辰', '钟表时间', '时柱', '日柱', '紫微命宫', '命宫主星', '身宫', '五行局'].forEach(x => append(head, 'th', null, x));
  const body = append(table, 'tbody');
  rows.forEach(r => {
    const tr = append(body, 'tr');
    [r.label, r.time, r.pillars.hour.stem + r.pillars.hour.branch, r.pillars.day.stem + r.pillars.day.branch, r.ming,
      r.ming_stars.join('、') || '空宫', r.shen, r.bureau].forEach((x, i) => append(tr, 'td', i === 2 ? 'pillar-cell' : null, x));
  });
  append(box, 'p', 'field-help', '想缩小范围，可以在「AI 对话」里讲几件确定发生过的大事，或用「生时边界地图」查看精确的切换时刻。');
}
function fillSelect(select, items) {
  items.forEach(([value, text]) => {const op = append(select, 'option', null, text); op.value = value;});
}
fillSelect($('#lunar_month'), LUNAR_MONTHS.map((name, i) => [String(i + 1), name]));
fillSelect($('#lunar_day'), LUNAR_DAYS.map((name, i) => [String(i + 1), name]));
fillSelect($('#lunar_hour'), LUNAR_HOURS);
$('#lunar_hour').value = '12:00';
// A conversion fills the birth date only if the date was not typed over while it was on its way.
const lunarSlot = requestSlot();
$('#lunar-fill').addEventListener('click', async () => {
  const message = $('#lunar-msg'); const button = $('#lunar-fill');
  const request = {lunar_year: Number($('#lunar_year').value), lunar_month: Number($('#lunar_month').value),
    lunar_day: Number($('#lunar_day').value), is_leap_month: $('#lunar_leap').checked};
  const before = $('#birth_datetime').value;
  button.disabled = true; message.className = 'inline-msg progress'; message.textContent = '正在换算…';
  try {
    const data = await lunarSlot.run(JSON.stringify(request), signal => postJSON('/api/lunar-to-gregorian', request, signal));
    if (data === STALE) return;
    if ($('#birth_datetime').value !== before) {message.className = 'inline-msg'; message.textContent = '换算期间出生时间已改动，没有填入；需要时请再换算一次。'; return;}
    const hour = $('#lunar_hour').value;
    $('#birth_datetime').value = data.gregorian_date + 'T' + (hour || '12:00');
    $('#hour_unknown').checked = !hour;
    updateHourUnknown(); updateDemoBirthWarning(); updateBirthSummary(); updateStaleBirthNotice();
    message.className = 'inline-msg ok';
    message.textContent = '已填入公历 ' + data.gregorian_date + (hour ? ' ' + hour : '（时辰不详，按 12:00 占位）') + '，点「生成命盘」计算。';
  } catch (e) {message.className = 'inline-msg'; message.textContent = '换算失败：' + e.message;}
  finally {if (lunarSlot.pending === null) button.disabled = false;}
});
function updateHourUnknown() {$('#hour-unknown-help').hidden = !$('#hour_unknown').checked;}
$('#hour_unknown').addEventListener('change', () => {
  const box = $('#birth_datetime');
  if ($('#hour_unknown').checked && box.value) box.value = box.value.slice(0, 10) + 'T12:00';
  updateHourUnknown(); updateBirthSummary(); updateStaleBirthNotice();
});

// Solar-time modes need a longitude; keep the rules panel open and summarised so
// a non-default rule is never hidden from view.
function updateGeoControls(){
  const mode=$('#time_mode').value;
  $('#longitude').required=mode!=='clock';
  const panel=$('#advanced-rules');
  panel.classList.toggle('solar-active',mode!=='clock');
  if(mode!=='clock')panel.open=true;
  const parts=[mode==='clock'?'当地钟表时间':TIME_MODE_NAMES[mode]];
  if($('#late_zi_day_rollover').checked)parts.push('23:00 换日');
  parts.push($('#leap_month_second_half_as_next').checked?'闰月顺延':'闰月不顺延');
  $('#advanced-rules-summary').textContent=parts.join(' · ');
  updateBirthSummary();
}
for(const id of ['#time_mode','#late_zi_day_rollover','#leap_month_second_half_as_next'])$(id).addEventListener('change',updateGeoControls);
// The form folds into a one-line summary: on a small screen after each cast so the workspace is reachable, on a wide
// screen when the user folds it, and the workspace then takes the full width.
function updateBirthSummary(){
  const input=readInput(), pieces=[];
  pieces.push($('#hour_unknown').checked?[input.birth_datetime.slice(0,10),'时辰不详']:[input.birth_datetime.replace('T',' ')]);
  // The city's own (Chinese) name, so the translator renders it in whatever language is chosen now.
  if($('#birth_city').value)pieces.push([$('#birth_city').value]);
  pieces.push([input.timezone],[GENDER_NAMES[input.gender]||'不指定顺逆']);
  // A rule that differs from the defaults (clock time, no 23:00 rollover, leap month follows on) changes the chart.
  const mode=$('#time_mode').value;
  if(mode!=='clock')pieces.push([TIME_MODE_NAMES[mode]]);
  if($('#late_zi_day_rollover').checked)pieces.push(['23:00 换日']);
  if(!$('#leap_month_second_half_as_next').checked)pieces.push(['闰月不顺延']);
  const box=$('#birth-summary-text');box.replaceChildren();
  pieces.flat().forEach((text,i)=>{if(i)box.append(' · ');box.append(text);});
}
function setBirthPanelCollapsed(collapsed){
  $('#input-panel').classList.toggle('collapsed',collapsed);
  $('#input-panel').parentElement.classList.toggle('birth-collapsed',collapsed);
  const toggle=$('#birth-summary-toggle');
  toggle.textContent=collapsed?'修改出生信息':'收起';
  toggle.setAttribute('aria-expanded',String(!collapsed));
}
$('#birth-summary-toggle').addEventListener('click',()=>{
  const collapsed=!$('#input-panel').classList.contains('collapsed');
  setBirthPanelCollapsed(collapsed);
  if(!collapsed)$('#birth_datetime').focus();
});
for(const type of ['input','change'])form.addEventListener(type,updateBirthSummary);
document.addEventListener('xuanshu-language',updateBirthSummary);
// A link to a birth field opens the folded form first, so the focus lands on something visible.
function focusBirthField(id){
  setBirthPanelCollapsed(false);
  const field=$('#'+id);field.scrollIntoView({block:'center'});field.focus();
}
const compactScreen=window.matchMedia?window.matchMedia('(max-width: 860px)'):null;
setBirthPanelCollapsed(!!(compactScreen&&compactScreen.matches));
updateGeoControls();
$('#print-view').addEventListener('click',()=>window.print());

