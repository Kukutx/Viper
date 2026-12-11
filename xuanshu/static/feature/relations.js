'use strict';
// 合盘 and 多人: two-person and group comparison pages.
let groupResult = null, groupKey = null, groupResultKeys = [], groupChatBlock = null;
// The year of the luck and year-pillar view. A newer request (another year, or 对照关系) makes older replies stale.
// A 对照关系 run waiting for its reply keeps its members here: switching the year meanwhile asks for those
// members, not the ones of the result shown.
let groupYearTicket = 0, groupYearPending = false, groupYearError = '', groupRun = null, groupRunError = '';
// Member notes stay on this page: the current chart's and temporary members' are never stored, a saved
// profile's only after 「保存到档案」. Notes never go to the server; only the chat draft the user sends carries them.
// The current chart's default name 我 shows in the interface language until it is changed.
let groupLabelShown = '我';
let groupDraft = {useCurrent: true, currentLabel: '我', currentNote: {key: '', text: ''}, profiles: [], profileNotes: {}, extras: [], filter: 'all', focus: null,
  extra: {label: '', birth_datetime: '1990-01-01T12:00', timezone: 'Asia/Shanghai', gender: 'unspecified', hour_unknown: false},
  year: null};  // null: the civil year current when the comparison runs
const NOTE_MAX = 120;
function profileNote(entry) {return entry && typeof entry.note === 'string' ? entry.note.slice(0, NOTE_MAX) : '';}
function saveProfileNote(id, note) {
  const profiles = loadProfiles(), entry = profiles.find(x => x.id === id);
  if (!entry) return false;
  const text = note.trim().slice(0, NOTE_MAX);
  if (text) entry.note = text; else delete entry.note;
  localStorage.setItem(profileKey, JSON.stringify(profiles));
  return true;
}
// The current chart's note belongs to that birth: generating another chart starts with an empty note.
function currentNoteKey() {return 'current:' + JSON.stringify([birthOf(currentInput || {}), currentHourUnknown]);}
// One key per member, in the same order as groupMembers(), so notes follow the member rather than the position.
function groupMemberKeys() {
  const saved = loadProfiles();
  return [...(groupDraft.useCurrent && currentInput ? [currentNoteKey()] : []),
    ...groupDraft.profiles.filter(id => saved.some(x => x.id === id)).map(id => 'profile:' + id),
    ...groupDraft.extras.map(x => 'extra:' + x.id)];
}
function groupNote(key) {
  if (key.startsWith('current:')) return groupDraft.currentNote.key === key ? groupDraft.currentNote.text.trim() : '';
  if (key.startsWith('profile:')) {
    const id = key.slice(8);
    return (groupDraft.profileNotes[id] ?? profileNote(loadProfiles().find(x => x.id === id))).trim();
  }
  const extra = groupDraft.extras.find(x => 'extra:' + x.id === key);
  return extra ? (extra.note || '').trim() : '';
}
function noteInput(parent, value, label, onInput) {
  const input = append(parent, 'input', 'group-note user-text');
  input.type = 'text'; input.maxLength = NOTE_MAX; input.value = value;
  input.placeholder = '备注（选填）'; input.setAttribute('aria-label', label + '的备注');
  input.addEventListener('input', () => onInput(input.value));
  return input;
}
const GROUP_LINKS = [['all', '全部'], ['combine', '天干五合'], ['六合', '六合'], ['六冲', '六冲'], ['六害', '六害'], ['相刑', '相刑'], ['同支', '同支']];
const LINK_CLASS = {'六合': 'harmony', '六冲': 'clash', '六害': 'harm', '相刑': 'punish', '同支': 'same', combine: 'combine'};
const BIRTH_KEYS = ['birth_datetime', 'timezone', 'gender', 'late_zi_day_rollover', 'leap_month_second_half_as_next', 'time_mode', 'longitude'];
function birthOf(data) {
  const birth = {};
  BIRTH_KEYS.forEach(key => {if (data[key] !== undefined) birth[key] = data[key];});
  return birth;
}
function groupMembers() {
  const members = [], saved = loadProfiles();
  if (groupDraft.useCurrent && currentInput) members.push({label: groupDraft.currentLabel.trim() || calT('我'), birth: birthOf(currentInput), hour_unknown: currentHourUnknown});
  groupDraft.profiles.forEach(id => {
    const entry = saved.find(x => x.id === id);
    if (entry) members.push({label: entry.label.trim().slice(0, 50) || '档案', birth: birthOf(entry.data), hour_unknown: entry.hour_unknown === true});
  });
  groupDraft.extras.forEach(x => members.push({label: x.label, hour_unknown: x.hour_unknown,
    birth: {birth_datetime: x.birth_datetime, timezone: x.timezone, ...(x.gender && x.gender !== 'unspecified' ? {gender: x.gender} : {})}}));
  // Labels must be distinct: a repeated one gets the first number that no other final label uses.
  const used = new Set();
  members.forEach(m => {
    let label = m.label;
    for (let n = 2; used.has(label); n++) {const suffix = ' (' + n + ')'; label = m.label.slice(0, 50 - suffix.length) + suffix;}
    used.add(label); m.label = label;
  });
  return members;
}
function pairOf(g, i, j) {return g.pairs.find(p => (p.a === i && p.b === j) || (p.a === j && p.b === i));}
function pairHas(p, type) {
  if (type === 'all') return p.branch_links.length > 0 || !!p.day_stems.combination;
  if (type === 'combine') return !!p.day_stems.combination;
  return p.label_counts[type] > 0;
}
function pairCount(p, type) {
  // Every label counts: one branch link can carry two (寅/巳 is both 六害 and 相刑).
  if (type === 'all') return Object.values(p.label_counts).reduce((a, b) => a + b, 0) + (p.day_stems.combination ? 1 : 0);
  if (type === 'combine') return p.day_stems.combination ? 1 : 0;
  return p.label_counts[type];
}
// Plain-text copies of the relation pages, laid out for chats and notes. Names the user typed are wrapped in
// private-use marks while the text is built, so the 繁體 conversion skips them and the padding measures them.
const linkText = link => nameMap[link.a_pillar].charAt(0) + link.a_branch + '—' + nameMap[link.b_pillar].charAt(0) + link.b_branch + ' ' + link.labels.join('、');
const UNKNOWN_PILLAR_NOTE = '？：这一柱不参与比较（时辰不详；年、月、日柱则是时辰不详且出生当天交节或换日）。';
function pillarRows(people) {
  return textColumns([['', ...PILLAR_KEYS.map(k => nameMap[k]), '日主', '生肖'],
    ...people.map(([name, p]) => [name, ...PILLAR_KEYS.map(k => p.pillars[k] || '？'),
      p.day_master ? p.day_master + p.day_master_element : '？', p.zodiac || '？'])]);
}
function groupText(g) {
  const gap = '　', lines = ['玄枢 · 多人关系对照', '', '【四柱】'];
  lines.push(...pillarRows(g.members.map(m => [asName(m.label), m])));
  if (g.members.some(m => PILLAR_KEYS.some(k => !m.pillars[k]))) lines.push(UNKNOWN_PILLAR_NOTE);
  lines.push('', '【日干十神】从每一行的人看各列的人');
  lines.push(...textColumns([['', ...g.members.map(m => asName(m.label))], ...g.members.map((m, i) => [asName(m.label),
    ...g.members.map((_, j) => {
      if (i === j) return '—';
      const p = pairOf(g, i, j);
      return (p.a === i ? p.day_stems.a_sees_b : p.day_stems.b_sees_a) || '？';
    })])]));
  lines.push('', '【两两关系】');
  g.pairs.forEach(p => {
    const a = asName(p.a_label), b = asName(p.b_label);
    const stems = [a + ' → ' + b + ' ' + (p.day_stems.a_sees_b || '？'), b + ' → ' + a + ' ' + (p.day_stems.b_sees_a || '？')];
    if (p.day_stems.combination) stems.push(p.day_stems.combination);
    lines.push(a + ' ↔ ' + b, gap + '日干：' + stems.join('，'),
      gap + '生肖：' + (p.zodiac.a || '？') + ' / ' + (p.zodiac.b || '？') + (p.zodiac.labels.length ? ' ' + p.zodiac.labels.join('、') : ''),
      gap + '地支' + '（' + a + '—' + b + '）：' + (p.branch_links.map(linkText).join('；') || '无标记'));
  });
  lines.push('', '【三合】');
  if (!g.triads.length) lines.push('没有成员的年支或日支凑齐申子辰、亥卯未、寅午戌、巳酉丑。');
  g.triads.forEach(x => lines.push(x.pillar_label + '：' + x.triad + ' ' + x.element + gap + x.members.map(m => asName(m.label) + '（' + m.branch + '）').join('、')));
  const totals = g.element_overview.surface_totals, masters = g.element_overview.day_masters;
  lines.push('', '【五行】', '表面合计：' + PHASES.split('').map(e => e + ' ' + totals[e]).join(gap) + '（四柱天干地支，不含藏干）',
    '日主：' + PHASES.split('').filter(e => masters[e].length).map(e => e + ' ' + masters[e].map(asName).join('、')).join('；'),
    '各人（四柱天干地支，不含藏干）：', ...elementRows(g.members.map(m => [asName(m.label), m])));
  if (g.year_view) lines.push('', ...groupYearText(g.year_view, 'group'));
  lines.push('', ...g.notes, ...TEXT_FOOTER);
  return finishText(lines);
}
// The luck and year-pillar section of the text copy.
function luckText(l) {
  if (l.status === 'not_started') return '未起运，' + (l.start_year || (l.start_years || []).join(' 或 ')) + ' 年起运';
  if (l.status === 'beyond') return '超出所排的十二步大运';
  const starts = l.start_year ? [l.start_year] : l.start_years || [];
  return l.pillar + (l.ten_god ? ' ' + l.ten_god : '') + (starts.length ? '，' + starts.join(' 或 ') + ' 年交运' : '');
}
function groupYearText(v, prefix) {
  const gap = '　', lines = ['【' + v.year + ' ' + v.year_pillar + '年 · 大运流年】十神以各人日主看天干'];
  v.members.forEach(m => {
    const who = asName(m.label) + '（' + (GENDER_NAMES[m.gender] || '性别未填') + (m.status === 'born' ? '，' + m.age + ' 岁' : '') + '）';
    if (m.status === 'not_born') {lines.push(who + gap + '这一年尚未出生'); return;}
    const l = m.luck;
    const luck = l.status === 'needs_gender' ? '未填性别，不排大运' : l.status === 'uncertain_pillars' ? '月柱不定，大运无法确定'
      : l.status === 'depends_on_hour' ? l.options.map(luckText).join(' 或 ') + '（随时辰而定）' : luckText(l);
    const n = m.year_reading;
    const reading = n ? n.ten_god_of_stem + (yearReadingParts(n).length ? '：' + yearReadingParts(n).join('；') : '')
      + ((n.shensha || []).length ? '；神煞 ' + n.shensha.map(x => x.name).join('、') : '') : '原局有不定的柱，不比较';
    lines.push(who, gap + '大运：' + luck, gap + '流年：' + reading);
  });
  const marked = v.luck_pairs.filter(p => p.branch_labels.length || p.stem_combination);
  lines.push('大运之间：' + (marked.map(p => asName(p.a_label) + ' ' + p.a_pillar + ' ↔ ' + asName(p.b_label) + ' ' + p.b_pillar + ' '
    + [p.stem_combination, ...p.branch_labels].filter(Boolean).join('、')).join('；') || '无标记'));
  // The same fifteen years as the timeline on the page.
  const start = luckWindowFor(prefix, v.year), end = start + LUCK_SPAN - 1;
  if ((v.luck_timeline || []).length) lines.push('大运时间轴（' + start + '–' + end + '）：');
  (v.luck_timeline || []).forEach(row => lines.push(gap + asName(row.label) + '：' + luckSpanText(row, start, end)));
  return lines;
}
// One member's luck periods that touch the years start..end, for the text export.
function luckSpanText(row, start, end) {
  if (row.status === 'needs_gender') return '未填性别，不排大运';
  if (row.status !== 'ok') return '月柱不定，大运无法确定';
  if (row.born_year > end) return '尚未出生';
  const from = Math.max(start, row.born_year), parts = [], last = row.periods[row.periods.length - 1];
  if (row.periods.length && from < row.periods[0].start_years[0]) parts.push('未起运');
  const shown = row.periods.filter(p => p.end_years[p.end_years.length - 1] >= from && p.start_years[0] <= end);
  shown.forEach(p => parts.push(p.pillar + (p.ten_god ? ' ' + p.ten_god : '') + ' ' + p.start_years.join('/') + '–' + p.end_years.join('/')));
  // The years after the twelfth period are not left unmarked.
  if (last && end > last.end_years[last.end_years.length - 1]) parts.push('已排完');
  return parts.join(' → ') + (shown.some(p => p.start_years.length > 1 || p.end_years.length > 1) ? '（时辰不详，交运年有两种可能）' : '');
}
function renderGroup() {
  title(result, '多人关系', '家人、团队或朋友的四柱并排 · 只标传统标签，不打分');
  append(result, 'p', 'info-inline', '从当前命盘、本机档案和在这里临时添加的成员中选 2 到 8 人。临时成员只留在本页，刷新后消失；服务器不保存。');
  const picker = append(result, 'div', 'group-picker');
  const current = append(picker, 'div', 'group-option');
  const currentBox = append(append(current, 'label', 'check-line'), 'input'); currentBox.type = 'checkbox'; currentBox.id = 'group-current';
  currentBox.checked = groupDraft.useCurrent && !!currentInput; currentBox.disabled = !currentInput;
  currentBox.parentNode.append(currentInput ? '当前命盘' : '当前命盘（先生成命盘）');
  if (groupDraft.currentLabel === groupLabelShown) groupDraft.currentLabel = groupLabelShown = calT('我');
  const currentLabel = append(current, 'input', 'group-label user-text'); currentLabel.id = 'group-current-label'; currentLabel.hidden = !currentInput;
  currentLabel.maxLength = 50; currentLabel.value = groupDraft.currentLabel; currentLabel.setAttribute('aria-label', '当前命盘的称呼');
  currentBox.addEventListener('change', () => {groupDraft.useCurrent = currentBox.checked; render();});
  currentLabel.addEventListener('input', () => {groupDraft.currentLabel = currentLabel.value;});
  if (currentBox.checked) noteInput(current, groupDraft.currentNote.key === currentNoteKey() ? groupDraft.currentNote.text : '', '当前命盘',
    value => {groupDraft.currentNote = {key: currentNoteKey(), text: value};}).id = 'group-current-note';
  const saved = loadProfiles();
  groupDraft.profiles = groupDraft.profiles.filter(id => saved.some(x => x.id === id));
  if (saved.length) {
    append(picker, 'h4', 'subheading', '本机档案');
    const list = append(picker, 'div', 'group-profiles');
    saved.forEach(entry => {
      const item = append(list, 'div', 'group-profile-item');
      const row = append(item, 'label', 'check-line group-profile');
      const box = append(row, 'input'); box.type = 'checkbox'; box.value = entry.id; box.id = 'group-profile-' + entry.id;
      box.checked = groupDraft.profiles.includes(entry.id);
      // The name and its birth time wrap as a pair: the time moves under a name too long to share its line, and only a
      // name wider than the whole line breaks.
      const what = append(row, 'span', 'group-profile-text');
      append(what, 'span', 'user-text', entry.label);
      append(what, 'small', 'muted', String(entry.data.birth_datetime || '').replace('T', ' '));
      box.addEventListener('change', () => {
        groupDraft.profiles = box.checked ? [...groupDraft.profiles, entry.id] : groupDraft.profiles.filter(id => id !== entry.id);
        render();
      });
      const savedNote = profileNote(entry);
      if (!box.checked && !savedNote) return;
      item.classList.add('has-note');
      const editor = append(item, 'div', 'group-note-row');
      const input = noteInput(editor, groupDraft.profileNotes[entry.id] ?? savedNote, entry.label, value => {groupDraft.profileNotes[entry.id] = value;});
      input.id = 'group-note-' + entry.id;
      const save = append(editor, 'button', 'tiny-button', '保存到档案'); save.type = 'button'; save.id = 'group-note-save-' + entry.id;
      const message = append(editor, 'small', 'muted');
      message.setAttribute('role', 'status');
      save.addEventListener('click', () => {
        try {
          saveProfileNote(entry.id, input.value); delete groupDraft.profileNotes[entry.id];
          message.textContent = input.value.trim() ? '备注已保存在本机浏览器' : '备注已从档案删除';
        } catch (_) {message.textContent = '保存失败：浏览器存储不可用';}
      });
      if (savedNote) {
        const clearButton = append(editor, 'button', 'tiny-button', '删除备注'); clearButton.type = 'button'; clearButton.id = 'group-note-clear-' + entry.id;
        clearButton.addEventListener('click', () => {
          try {saveProfileNote(entry.id, ''); delete groupDraft.profileNotes[entry.id]; render();}
          catch (_) {message.textContent = '删除失败：浏览器存储不可用';}
        });
      }
    });
    append(picker, 'p', 'field-help', '备注只用于这一页和带进 AI 对话的草稿，不发给服务器；档案成员的备注点「保存到档案」后才存进本机浏览器，随档案一起删除和加密备份。');
  } else {
    append(picker, 'p', 'field-help', '还没有本机档案。在出生资料下方保存档案后，可以在这里勾选。');
  }
  append(picker, 'h4', 'subheading', '临时添加');
  groupDraft.extras.forEach((x, index) => {
    const row = append(picker, 'div', 'group-extra');
    append(row, 'span', 'user-text', x.label);
    append(row, 'small', 'muted', x.birth_datetime.replace('T', ' ') + ' · ' + x.timezone);
    if (GENDER_NAMES[x.gender]) append(row, 'small', 'muted', GENDER_NAMES[x.gender]);
    if (x.hour_unknown) append(row, 'small', 'muted', '时辰不详');
    noteInput(row, x.note || '', x.label, value => {x.note = value;}).id = 'group-extra-note-' + index;
    const remove = append(row, 'button', 'tiny-button', '移除'); remove.type = 'button';
    remove.addEventListener('click', () => {groupDraft.extras.splice(index, 1); render();});
  });
  const add = append(picker, 'div', 'inline-control group-add');
  const draft = groupDraft.extra;
  const nameInput = createInput('称呼', 'text', draft.label, add); nameInput.id = 'group-extra-label'; nameInput.maxLength = 50;
  nameInput.className = 'user-text'; nameInput.placeholder = '例如：妈妈';
  const when = createInput('公历出生日期与时间', 'datetime-local', draft.birth_datetime, add);
  when.id = 'group-extra-datetime'; when.min = '1901-01-01T00:00'; when.max = '2099-12-31T23:59';
  const zoneLabel = append(add, 'label', null, '时区');
  const zone = append(zoneLabel, 'select'); zone.id = 'group-extra-timezone';
  copyZones(zone, draft.timezone);
  const genderLabel = append(add, 'label', null, '性别（排大运用）');
  const gender = append(genderLabel, 'select'); gender.id = 'group-extra-gender';
  [['unspecified', '未填'], ...Object.entries(GENDER_NAMES)].forEach(([value, text]) => {append(gender, 'option', null, text).value = value;});
  gender.value = draft.gender;
  const unknownRow = append(add, 'label', 'check-line');
  const unknown = append(unknownRow, 'input'); unknown.type = 'checkbox'; unknown.id = 'group-extra-unknown'; unknown.checked = draft.hour_unknown;
  unknownRow.append('不知道出生时辰');
  const addButton = append(add, 'button', 'tiny-button', '添加成员'); addButton.type = 'button'; addButton.id = 'group-extra-add';
  const addError = append(picker, 'p', 'inline-msg');
  nameInput.addEventListener('input', () => {draft.label = nameInput.value;});
  when.addEventListener('input', () => {draft.birth_datetime = when.value;});
  zone.addEventListener('change', () => {draft.timezone = zone.value;});
  gender.addEventListener('change', () => {draft.gender = gender.value;});
  unknown.addEventListener('change', () => {draft.hour_unknown = unknown.checked;});
  addButton.addEventListener('click', () => {
    const label = nameInput.value.trim();
    if (!label) {addError.textContent = '先填写称呼'; return;}
    if (!when.value) {addError.textContent = '请填写出生时间'; return;}
    if (groupMembers().length >= 8) {addError.textContent = '最多 8 人'; return;}
    groupDraft.extras.push({id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), label,
      birth_datetime: when.value, timezone: zone.value, gender: gender.value, hour_unknown: unknown.checked, note: ''});
    groupDraft.extra = {...draft, label: ''};
    render();
  });
  const members = groupMembers();
  const runRow = append(result, 'div', 'inline-control group-run');
  const count = append(runRow, 'span', 'group-count');
  texts(count, '已选 ', members.length + ' / 8', ' 人');
  const run = append(runRow, 'button', null, '对照关系'); run.type = 'button'; run.id = 'group-run';
  run.disabled = members.length < 2 || members.length > 8;
  const error = append(result, 'p', 'inline-msg');
  if (members.length > 8) error.textContent = '最多 8 人，请取消一些勾选';
  else if (groupRunError) error.textContent = groupRunError;
  run.addEventListener('click', async () => {
    // Read the selection again: a label typed since the last render is not in `members` yet.
    // The note keys are taken with it, so a change made while the request runs cannot shift the notes.
    const chosen = groupMembers(), keys = groupMemberKeys();
    if (chosen.length < 2 || chosen.length > 8) {error.textContent = '请选 2 到 8 人'; return;}
    run.disabled = true; error.textContent = ''; groupRunError = '';
    groupDraft.year = takeTypedYear('group') ?? groupDraft.year ?? new Date().getFullYear();
    const ticket = ++groupYearTicket;
    groupRun = {chosen, keys};
    try {
      const reply = await postJSON('/api/group-relations', {members: chosen, year: groupDraft.year});
      if (ticket !== groupYearTicket) return;
      groupResult = reply; groupKey = JSON.stringify(chosen); groupResultKeys = keys; groupDraft.focus = null;
      groupRun = null; groupYearPending = false; groupYearError = '';
    } catch (err) {
      if (ticket !== groupYearTicket) return;
      groupRun = null; groupYearPending = false; groupRunError = '对照失败：' + err.message;
    }
    if (active === 'group') render();
  });
  if (!groupResult) {emptyPreview(result, run, ['每人四柱与日主', '关系图', '日干十神（行看列）', '两两明细', '选定年份的大运流年'], ['cards', 'table'], Boolean(groupRun)); return;}
  if (groupKey !== JSON.stringify(members)) append(result, 'p', 'feature-note', '成员已改变，下面仍是上一次的结果；点「对照关系」更新。');
  renderGroupResult(groupResult);
}
// One person as a line of a chat draft. It carries the person's own rule choices, so the model's tool call
// reproduces the result shown; birth data goes to the model only when the user sends the message.
function chatBirthLine(label, birth, hourUnknown, note) {
  const tr = text => typeof translateText === 'function' ? translateText(text) : text;
  const rules = [];
  if (birth.late_zi_day_rollover) rules.push(tr('23:00 换日'));
  if (birth.leap_month_second_half_as_next === false) rules.push(tr('闰月整月按本月'));
  if (birth.time_mode === 'mean_solar') rules.push(tr('平太阳时') + ' ' + tr('经度') + ' ' + birth.longitude);
  if (birth.time_mode === 'apparent_solar') rules.push(tr('真太阳时') + ' ' + tr('经度') + ' ' + birth.longitude);
  const gender = GENDER_NAMES[birth.gender];
  return ['- ' + label, birth.birth_datetime.slice(0, 10) + ' ' + (hourUnknown ? tr('时辰不详') : birth.birth_datetime.slice(11, 16)),
    birth.timezone, ...(gender ? [tr(gender)] : []), ...rules, ...(note ? [tr('备注：') + note] : [])].join(' · ');
}
// The members of a group result as a chat question.
function groupChatDraft(g, inputs) {
  const tr = text => typeof translateText === 'function' ? translateText(text) : text;
  const lines = g.members.map((m, i) => {
    const birth = (inputs[i] || {}).birth || {};
    // The note is the user's own words about this member, shown in the draft before anything is sent.
    const note = groupNote(groupResultKeys[i] || '').replace(/\s+/g, ' ');
    return chatBirthLine(m.label, {...birth, birth_datetime: m.birth_datetime, timezone: m.timezone}, m.hour_unknown, note);
  });
  const ask = [tr('请结合多人关系对照，帮我看看下面几位之间的关系，只解释传统标签的含义，不要打分。')];
  if (g.year_view) ask.push(tr('也请对照这一年的大运流年：') + g.year_view.year);
  // The current chart is the one the chat already uses; everyone else is another person.
  const others = g.members.filter((m, i) => !(groupResultKeys[i] || '').startsWith('current:')).map(m => m.birth_datetime.slice(0, 10));
  return {text: [...ask, ...lines].join('\n'), others};
}
// Puts a draft into the chat input and opens the chat. Anything the user had typed stays; clicking again does not
// add the same people twice, and the page's earlier block, while still in the input as it was put there, is replaced
// (another year, edited notes or corrected birth data). others are the birth dates of the people other than the user:
// a message with any of them waits for the consent tick, however the lines around them were edited.
function sendDraftToChat(draft, others, block) {
  chatThirdPartyBirths = [...new Set([...chatThirdPartyBirths, ...others])];
  if (block && chatDraft.includes(block)) chatDraft = chatDraft.replace(block, () => draft);
  else if (!chatDraft.includes(draft)) chatDraft = chatDraft.trim() ? chatDraft.trimEnd() + '\n\n' + draft : draft;
  activateTab(tabs.find(t => t.dataset.tab === 'chat'));
  const box = $('#chat-input'); if (box) {box.focus(); box.setSelectionRange(box.value.length, box.value.length);}
  return draft;
}
// A year typed but not entered when 带进 AI 对话 or 生成图片卡片 is clicked: that year is loaded first and the
// button pressed runs again once it is shown.
let askAfterYear = null;
function askWithTypedYear(prefix, shown, change, button = prefix + '-ask-ai') {
  const typed = takeTypedYear(prefix);
  if (typed === null || typed === shown) return false;
  askAfterYear = {prefix, button}; change(typed);
  return true;
}
function askAfterYearLoaded(prefix, ok) {
  if (!askAfterYear || askAfterYear.prefix !== prefix) return;
  const id = askAfterYear.button;
  askAfterYear = null;
  if (ok && active === prefix) {const button = $('#' + id); if (button && !button.disabled) {button.focus(); button.click();}}
}
// 生成图片卡片 next to 带进 AI 对话: the result as a PNG for sharing. Like that button it waits while another year
// or a new comparison loads, and a typed year is loaded first, so the card never shows a year the page has left.
function relationCardButton(after, kind, busy, typedYear) {
  const button = elt('button', 'tiny-button', '生成图片卡片'); button.type = 'button'; button.id = kind + '-card';
  button.disabled = busy;
  after.after(button);
  button.addEventListener('click', () => {if (!typedYear()) openRelationCard(kind);});
}
// The 带进 AI 对话 button with its hint; it is off until the chat service is configured, and while another year or
// a new comparison is loading (the draft would carry the year still shown).
function chatAskButton(id, page, readyText, offText, busy) {
  const ask = append(result, 'div', 'group-ask');
  const button = append(ask, 'button', 'tiny-button', '带进 AI 对话'); button.type = 'button'; button.id = id;
  // The chat status is normally read by the chat tab; a page opened straight here asks for it.
  if (chatStatus === null) {chatStatus = {pending: true}; fetchChatStatus().then(() => {if (active === page) render();});}
  const ready = Boolean(chatStatus && chatStatus.enabled === true);
  button.disabled = !ready || busy;
  append(ask, 'small', 'muted', chatStatus.pending ? '正在检查对话服务…' : ready ? readyText : offText);
  return button;
}
function renderGroupResult(g) {
  const askButton = chatAskButton('group-ask-ai', 'group', '把成员的出生资料放进对话输入框，你确认后再发送；发送前需在对话设置里勾选已获对方同意。',
    'AI 对话尚未启用，配置语言模型后可以把这些成员带进对话。', groupYearPending || Boolean(groupRun));
  askButton.addEventListener('click', () => {
    if (askWithTypedYear('group', g.year_view && g.year_view.year, groupYear)) return;
    const {text: draft, others} = groupChatDraft(g, JSON.parse(groupKey || '[]'));
    groupChatBlock = sendDraftToChat(draft, others, groupChatBlock);
  });
  relationCardButton(askButton, 'group', groupYearPending || Boolean(groupRun),
    () => askWithTypedYear('group', g.year_view && g.year_view.year, groupYear, 'group-card'));
  textExport(result, 'group-text', () => groupText(g), 'xuanshu-group.txt');
  const cards = append(result, 'div', 'group-members');
  g.members.forEach((m, i) => {
    const card = append(cards, 'article', 'group-member');
    if (groupDraft.focus === i) card.classList.add('is-focus');
    const head = append(card, 'div', 'group-member-head');
    append(head, 'span', 'group-dot ' + (m.day_master ? 'bg-' + ELEMENT_CLASS[m.day_master_element] : 'dot-unknown'));
    append(head, 'strong', 'user-text', m.label);
    const note = groupNote(groupResultKeys[i] || '');
    if (note) append(card, 'p', 'group-note-text user-text', note);
    const sub = append(card, 'small', 'muted');
    texts(sub, m.pillars.year ? ANIMAL_YEARS[BRANCH_ORDER.indexOf(m.pillars.year[1])] : '生肖不定', ' · ', '日主', ' ' + (m.day_master ? m.day_master + m.day_master_element : '?'));
    if (m.uncertain_pillars.length) append(card, 'small', 'group-uncertain', '时辰不详且当天交节或换日：带 ? 的柱不参与比较');
    const pillars = append(card, 'div', 'group-pillars');
    ['year', 'month', 'day', 'hour'].forEach(key => {
      const cell = append(pillars, 'span', 'group-pillar');
      append(cell, 'small', null, nameMap[key]);
      const text = m.pillars[key];
      if (text) {append(cell, 'b', stemClass(text[0]), text[0]); append(cell, 'b', branchClass(text[1]), text[1]);}
      else append(cell, 'b', 'muted', '?');
    });
  });

  append(result, 'h4', 'subheading', '关系图');
  const filters = append(result, 'div', 'group-filters');
  filters.setAttribute('role', 'group'); filters.setAttribute('aria-label', '按标签筛选关系线');
  GROUP_LINKS.forEach(([key, label], k) => {
    const chip = append(filters, 'button', 'filter-chip' + (key === 'all' ? '' : ' link-' + LINK_CLASS[key]), label);
    chip.type = 'button'; chip.dataset.filter = key; chip.id = 'group-filter-' + k; chip.setAttribute('aria-pressed', String(groupDraft.filter === key));
    chip.addEventListener('click', () => {groupDraft.filter = key; render();});
  });
  groupGraph(result, g);
  append(result, 'p', 'field-help', '线上的数字是该标签（或全部标签）的条数；点成员只看与他相关的线，点线打开这一对的明细。');

  append(result, 'h4', 'subheading', '日干十神（行看列）');
  const wrap = append(result, 'div', 'table-wrap');
  const table = append(wrap, 'table', 'data-table group-matrix'); table.id = 'group-matrix';
  const hr = append(append(table, 'thead'), 'tr');
  append(hr, 'th', null, '从此人看 → 对方');
  g.members.forEach(m => append(hr, 'th', 'user-text', m.label));
  const body = append(table, 'tbody');
  g.members.forEach((m, i) => {
    const tr = append(body, 'tr');
    if (groupDraft.focus === i) tr.classList.add('is-focus');
    append(tr, 'th', 'user-text', m.label);
    g.members.forEach((_, j) => {
      const td = append(tr, 'td');
      if (i === j) {append(td, 'span', 'muted', '—'); return;}
      const p = pairOf(g, i, j);
      append(td, 'span', p.day_stems.a_sees_b ? null : 'muted', (p.a === i ? p.day_stems.a_sees_b : p.day_stems.b_sees_a) || '?');
      if (p.day_stems.combination) append(td, 'small', 'relation-chip rel-harmony', p.day_stems.combination);
    });
  });

  append(result, 'h4', 'subheading', '两两明细');
  const list = append(result, 'div', 'group-pairs');
  g.pairs.forEach(p => {
    const item = append(list, 'details', 'group-pair'); item.id = `group-pair-${p.a}-${p.b}`;
    const summary = append(item, 'summary');
    append(summary, 'strong', 'user-text', p.a_label);
    summary.append(' ↔ ');
    append(summary, 'strong', 'user-text', p.b_label);
    const tags = append(summary, 'span', 'group-tags');
    if (p.day_stems.combination) append(tags, 'span', 'relation-chip link-combine', p.day_stems.combination);
    Object.entries(p.label_counts).forEach(([type, n]) => {
      if (n) texts(append(tags, 'span', 'relation-chip link-' + LINK_CLASS[type]), type, ' ', String(n));
    });
    if (!p.branch_links.length && !p.day_stems.combination) append(tags, 'span', 'muted', '无标记');
    const facts = append(item, 'div', 'meta-tags');
    const stems = append(facts, 'span');
    append(stems, 'span', 'user-text', p.a_label); stems.append(' → ');
    append(stems, 'span', 'user-text', p.b_label); texts(stems, '：', p.day_stems.a_sees_b || '?');
    const back = append(facts, 'span');
    append(back, 'span', 'user-text', p.b_label); back.append(' → ');
    append(back, 'span', 'user-text', p.a_label); texts(back, '：', p.day_stems.b_sees_a || '?');
    const zodiac = append(facts, 'span');
    texts(zodiac, '生肖', ' ', p.zodiac.a || '?', ' / ', p.zodiac.b || '?');
    p.zodiac.labels.forEach(x => zodiac.append(' · ', x));
    branchLinkTable(item, p.a_label, p.b_label, p.branch_links);
  });

  append(result, 'h4', 'subheading', '三合');
  if (!g.triads.length) append(result, 'p', 'field-help', '没有成员的年支或日支凑齐申子辰、亥卯未、寅午戌、巳酉丑。');
  g.triads.forEach(x => {
    const row = append(result, 'div', 'feature-note group-triad');
    texts(row, x.pillar_label, '：', x.triad, ' · ', x.element, ' · ');
    x.members.forEach((m, k) => {
      if (k) row.append('、');
      append(row, 'span', 'user-text', m.label);
      row.append('（' + m.branch + '）');
    });
  });

  append(result, 'h4', 'subheading', '五行分布');
  const totals = g.element_overview.surface_totals, max = Math.max(1, ...Object.values(totals));
  const grid = append(result, 'div', 'group-elements');
  PHASES.split('').forEach(element => {
    const row = append(grid, 'div', 'group-element');
    append(row, 'b', elementClass(element), element);
    const bar = append(row, 'span', 'group-bar');
    const fill = append(bar, 'span', 'bg-' + ELEMENT_CLASS[element]); fill.style.width = (totals[element] / max * 100) + '%';
    append(row, 'span', 'group-total', String(totals[element]));
    const who = append(row, 'span', 'group-who');
    const masters = g.element_overview.day_masters[element];
    if (!masters.length) append(who, 'span', 'muted', '—');
    masters.forEach((label, k) => {if (k) who.append('、'); append(who, 'span', 'user-text', label);});
  });
  append(result, 'p', 'field-help', '条形是全体成员四柱天干地支的表面五行合计（不含藏干）；右侧是日主属该五行的成员。');
  append(result, 'h4', 'subheading', '成员五行');
  elementMatrix(result, g.members.map(m => [m.label, m]), 'group-elements-matrix');
  append(result, 'p', 'field-help', ELEMENT_MATRIX_HELP);
  groupYearSection(g);
  g.notes.forEach(x => note(result, x));
}
// Another year for the same members: the members of the result shown, not the selection being edited, or
// those of a 对照关系 run still waiting for its reply (this request replaces that run's).
async function groupYear(year) {
  const show = () => {if (active === 'group') render();};
  const pendingRun = groupRun;
  if (!groupKey && !pendingRun) return;
  luckYearTyped.group = null;
  if (!pendingRun && groupResult && groupResult.year_view && groupResult.year_view.year === year && !groupYearPending) {
    if (groupYearError) {groupYearError = ''; show();}
    return;
  }
  if (!(Number.isInteger(year) && year >= 1901 && year <= 2099)) {groupYearError = '年份要在 1901 到 2099 之间'; show(); return;}
  const ticket = ++groupYearTicket;
  groupDraft.year = year; groupYearPending = true; groupYearError = ''; show();
  try {
    const reply = await postJSON('/api/group-relations', {members: pendingRun ? pendingRun.chosen : JSON.parse(groupKey), year});
    if (ticket !== groupYearTicket) return;
    groupResult = reply;
    if (pendingRun) {groupKey = JSON.stringify(pendingRun.chosen); groupResultKeys = pendingRun.keys; groupDraft.focus = null;}
  } catch (err) {
    if (ticket !== groupYearTicket) return;
    groupYearError = '换年失败：' + err.message;
    // The next 对照关系 asks for the year still shown, not the one that failed.
    if (groupResult && groupResult.year_view) groupDraft.year = groupResult.year_view.year;
  }
  groupRun = null; groupYearPending = false;
  if (active === 'group') render();
  askAfterYearLoaded('group', !groupYearError);
}
// The year pillar against one member's chart in chart notation, for the text copy: 年午 同支、相刑, 年丙 相冲,
// 补成寅午戌三合局, 落日空.
const yearReadingParts = n => [...n.branch_relations.map(r => nameMap[r.pillar].charAt(0) + r.branch + ' ' + r.labels.join('、')),
  ...n.stem_relations.map(r => nameMap[r.pillar].charAt(0) + r.stem + ' ' + r.labels.join('、')),
  ...n.branch_groups.map(x => '补成' + x.branches + (x.kind === '三合' ? '三合局' : '三会方')),
  ...n.void_of.map(v => v === 'day' ? '落日空' : '落年空')];
// One luck case in a card row: the pillar, its ten god and the year it begins in.
function luckLine(parent, l, prefix) {
  const row = append(parent, 'div', 'group-year-row');
  append(row, 'span', 'pillar-stage-label', prefix);
  if (l.status === 'not_started') {
    const begins = l.start_year ? [l.start_year] : l.start_years || [];
    const line = append(row, 'span', 'muted');
    texts(line, '未起运', ' · ', '起运年', ' ' + begins.join(' / '));
    if (begins.length > 1) texts(line, ' ', '（随时辰而定）');
    return row;
  }
  if (l.status === 'beyond') {append(row, 'span', 'muted', '超出所排的十二步大运'); return row;}
  const pillar = append(row, 'span', 'group-year-pillar');
  append(pillar, 'b', stemClass(l.pillar[0]), l.pillar[0]); append(pillar, 'b', branchClass(l.pillar[1]), l.pillar[1]);
  if (l.ten_god) append(row, 'span', 'group-year-god', l.ten_god);
  const when = append(row, 'small', 'muted');
  const starts = l.start_year ? [l.start_year] : l.start_years || [];
  if (starts.length) texts(when, '交运年', ' ' + starts.join(' / '));
  if (starts.length > 1) texts(when, ' ', '（随时辰而定）');
  if (l.changes_this_year) append(row, 'span', 'luck-change', '当年交运');
  return row;
}
function groupYearSection(g) {
  const v = g.year_view;
  luckYearSection(v, {prefix: 'group', year: groupYearPending || groupRun || !v ? groupDraft.year ?? new Date().getFullYear() : v.year, pending: groupYearPending, error: groupYearError,
    people: g.members, change: groupYear, rerun: '点「对照关系」重新计算后可以看这一部分。'});
}
// The first year shown on each luck timeline, kept while the open year stays inside the fifteen years.
// luckTimelineYear is the open year the window was last placed for: moving the window by hand is kept until
// another year is opened.
const luckTimelineStart = {}, luckTimelineYear = {};
const LUCK_SPAN = 15, LUCK_LAST_START = 2099 - LUCK_SPAN + 1;
function luckWindow(year, start) {
  if (start === undefined || year < start || year >= start + LUCK_SPAN) start = year - 4;
  return Math.max(1901, Math.min(LUCK_LAST_START, start));
}
function luckWindowFor(prefix, year) {
  if (luckTimelineYear[prefix] !== year || luckTimelineStart[prefix] === undefined) {
    luckTimelineStart[prefix] = luckWindow(year, luckTimelineStart[prefix]); luckTimelineYear[prefix] = year;
  }
  return luckTimelineStart[prefix];
}
// The same window read without moving it, for the image card: drawing it must not change the page.
function luckWindowShown(prefix, year) {
  return luckTimelineYear[prefix] === year && luckTimelineStart[prefix] !== undefined ? luckTimelineStart[prefix]
    : luckWindow(year, luckTimelineStart[prefix]);
}
// What one member's luck is in a year: a period, a change that depends on the unknown hour, before the first
// period, or not yet born.
function luckAt(row, year) {
  if (year < row.born_year) return {kind: 'unborn'};
  const periods = row.periods;
  for (let k = 0; k < periods.length; k++) {
    const p = periods[k], starts = p.start_years;
    if (starts.length > 1 && year >= starts[0] && year < starts[starts.length - 1]) return {kind: 'maybe', before: periods[k - 1] || null, after: p};
    if (year >= starts[starts.length - 1] && year <= p.end_years[0]) return {kind: 'period', period: p, first: year === starts[starts.length - 1]};
  }
  if (periods.length && year < periods[0].start_years[0]) return {kind: 'not_started'};
  // With an unknown hour the twelfth period may end a year later: that year is still in it or past the list.
  const last = periods[periods.length - 1];
  if (last && year > last.end_years[0] && year <= last.end_years[last.end_years.length - 1]) return {kind: 'maybe', before: last, after: null};
  return {kind: 'beyond'};
}
// Each member's luck periods across fifteen years, so the changes line up at a glance; a year opens its cards.
function luckTimeline(box, v, prefix, change) {
  const rows = v.luck_timeline || [];
  if (!rows.length) return;
  append(box, 'h4', 'subheading', '大运时间轴');
  const wrap = append(box, 'div', 'luck-timeline-box'); wrap.id = prefix + '-timeline';
  const draw = () => {
    wrap.replaceChildren();
    const start = luckWindowFor(prefix, v.year);
    const years = Array.from({length: LUCK_SPAN}, (_, k) => start + k);
    const nav = append(wrap, 'div', 'inline-control luck-timeline-nav');
    const back = withIcon(append(nav, 'button', 'tiny-button', '早五年'), 'chevron-left', true); back.type = 'button'; back.id = prefix + '-timeline-back';
    const forward = withIcon(append(nav, 'button', 'tiny-button', '晚五年'), 'chevron-right'); forward.type = 'button'; forward.id = prefix + '-timeline-forward';
    texts(append(nav, 'span', 'muted luck-timeline-range'), years[0] + '–' + years[years.length - 1]);
    back.disabled = start <= 1901; forward.disabled = start >= LUCK_LAST_START;
    // Moving the window keeps the open year; it only shows other years, so nothing is requested. Focus stays on
    // the button pressed, or moves to the other one when the window reached the end of the range.
    const shift = step => {
      luckTimelineStart[prefix] = Math.max(1901, Math.min(LUCK_LAST_START, start + step)); draw();
      const [pressed, other] = (step < 0 ? ['-timeline-back', '-timeline-forward'] : ['-timeline-forward', '-timeline-back']).map(id => wrap.querySelector('#' + prefix + id));
      (pressed.disabled ? other : pressed).focus();
      const copy = document.getElementById(prefix + '-text');  // the text preview lists the same years
      if (copy && copy.xsFill) copy.xsFill();
    };
    back.addEventListener('click', () => shift(-5));
    forward.addEventListener('click', () => shift(5));
    const table = append(append(wrap, 'div', 'table-wrap luck-timeline-wrap'), 'table', 'luck-timeline');
    const head = append(append(table, 'thead'), 'tr');
    append(head, 'th', 'luck-timeline-who', '成员').scope = 'col';
    years.forEach(year => {
      const th = append(head, 'th', year === v.year ? 'tl-selected' : null); th.scope = 'col';
      const pick = append(th, 'button', 'tl-year', String(year)); pick.type = 'button'; pick.id = prefix + '-timeline-year-' + year;
      pick.setAttribute('aria-pressed', String(year === v.year));
      pick.addEventListener('click', () => change(year));
    });
    const body = append(table, 'tbody');
    rows.forEach(row => {
      const tr = append(body, 'tr');
      const who = append(tr, 'th', 'luck-timeline-who user-text', row.label); who.scope = 'row';
      if (row.status !== 'ok') {
        const td = append(tr, 'td', 'tl-cell tl-note', row.status === 'needs_gender' ? '未填性别，不排大运' : '时辰不详且当天交节，大运无法确定');
        td.colSpan = LUCK_SPAN; return;
      }
      // A label sits in the first cell of a run and may run on over the following cells of the same run, so long
      // translated ten-god names keep every year column the same width.
      const same = (a, b) => a.kind === b.kind && a.period === b.period;
      const label = (td, k, at) => {
        let run = 1;
        while (k + run < years.length && same(luckAt(row, years[k + run]), at)) run++;
        const box = append(td, 'span', 'tl-label'); box.style.width = `calc(${run * 100}% + ${run * 2 - 10}px)`;
        return box;
      };
      years.forEach((year, k) => {
        const at = luckAt(row, year), td = append(tr, 'td', 'tl-cell');
        if (year === v.year) td.classList.add('tl-selected');
        td.addEventListener('click', () => change(year));
        if (at.kind === 'unborn') {td.classList.add('tl-empty'); tip(td, '尚未出生'); return;}
        if (at.kind === 'not_started' || at.kind === 'beyond') {
          td.classList.add('tl-empty');
          tip(td, at.kind === 'not_started' ? '未起运' : '已排完');
          if (k === 0 || luckAt(row, year - 1).kind !== at.kind) append(label(td, k, at), 'small', 'tl-god', at.kind === 'not_started' ? '未起运' : '已排完');
          return;
        }
        if (at.kind === 'maybe') {
          td.classList.add('tl-maybe'); append(td, 'small', null, '?');
          tip(td, (at.before ? at.before.pillar : '未起运') + ' / ' + (at.after ? at.after.pillar : '已排完') + ' · 时辰不详，交运年随时辰而定');
          return;
        }
        const p = at.period;
        td.classList.add('tl-' + ELEMENT_CLASS[STEM_ELEMENTS[STEM_ORDER.indexOf(p.pillar[0])]]);
        if (at.first) td.classList.add('tl-change');
        tip(td, p.pillar + (p.ten_god ? ' ' + p.ten_god : '') + ' · ' + p.start_years.join('/') + '–' + p.end_years.join('/'));
        // The pillar is written where a period begins, and again at the left edge for one already running.
        if (at.first || k === 0 || luckAt(row, year - 1).kind !== 'period') {
          const box = label(td, k, at), cell = append(box, 'span', 'tl-pillar');
          append(cell, 'b', stemClass(p.pillar[0]), p.pillar[0]); append(cell, 'b', branchClass(p.pillar[1]), p.pillar[1]);
          if (p.ten_god) append(box, 'small', 'tl-god', p.ten_god);
        }
      });
    });
  };
  draw();
  append(box, 'p', 'field-help', '一行一人、一格一年：颜色是大运天干的五行，粗边是交运的那一年，「?」是时辰不详时可能交运的年份。点年份或格子就切到那一年。');
}
// Each person's luck pillar and the year pillar of one year, with a year switcher; shared by the group and pair pages.
// people[i] carries the day master of v.members[i] for the card's colour dot.
// shownYear is the year the controls count from: the one asked for while a request runs, else the one shown.
function luckYearSection(v, {prefix, year: shownYear, pending, error, people, change, rerun}) {
  const box = append(result, 'section', 'group-year'); box.id = prefix + '-year';
  append(box, 'h4', 'subheading', '大运流年对照');
  const nav = append(box, 'div', 'inline-control group-year-nav');
  const year = shownYear;
  const prev = withIcon(append(nav, 'button', 'tiny-button', '上一年'), 'chevron-left', true); prev.type = 'button'; prev.id = prefix + '-year-prev';
  const label = append(nav, 'label', 'group-year-label', '公历年');
  const input = append(label, 'input'); input.type = 'number'; input.id = prefix + '-year-input';
  input.min = '1901'; input.max = '2099'; input.step = '1'; input.value = luckYearTyped[prefix] ?? String(year); input.inputMode = 'numeric';
  const next = withIcon(append(nav, 'button', 'tiny-button', '下一年'), 'chevron-right'); next.type = 'button'; next.id = prefix + '-year-next';
  const today = append(nav, 'button', 'tiny-button', '今年'); today.type = 'button'; today.id = prefix + '-year-today';
  prev.disabled = year <= 1901; next.disabled = year >= 2099;
  // A step that reaches 1901 or 2099 disables the button it was made with; keyboard focus moves to the year field.
  prev.dataset.focusFallback = next.dataset.focusFallback = prefix + '-year-input';
  // A year typed but not entered yet is where the steps count from.
  prev.addEventListener('click', () => change((takeTypedYear(prefix) ?? year) - 1));
  next.addEventListener('click', () => change((takeTypedYear(prefix) ?? year) + 1));
  today.addEventListener('click', () => change(new Date().getFullYear()));
  // Rendering removes this field, and a removed field that still holds a typed value fires another change as it
  // loses focus; running the request after the event keeps that second render from starting inside the first.
  // A field removed by that render (or by a reply arriving while the user types) is not a request.
  input.addEventListener('input', () => {luckYearTyped[prefix] = input.value;});
  // A button pressed as the field loses focus (对照关系, 下一年…) acts on its own: committing the typed year here
  // would redraw the page between press and release and swallow that click. The run buttons take the typed year.
  input.addEventListener('change', () => {
    const value = Number(input.value);
    setTimeout(() => {if (input.isConnected && !pressedButton) {luckYearTyped[prefix] = null; change(value);}});
  });
  const status = append(nav, 'span', 'group-year-status muted'); status.setAttribute('role', 'status');
  if (pending) status.textContent = '正在换年…';
  if (error) append(box, 'p', 'inline-msg', error);
  if (!v) {append(box, 'p', 'field-help', rerun); return;}
  const head = append(box, 'p', 'group-year-title');
  texts(head, String(v.year) + ' ', '流年', ' ');
  append(head, 'b', stemClass(v.year_pillar[0]), v.year_pillar[0]); append(head, 'b', branchClass(v.year_pillar[1]), v.year_pillar[1]);
  texts(head, ' · ', ANIMAL_YEARS[BRANCH_ORDER.indexOf(v.year_pillar[1])]);
  append(box, 'p', 'field-help', '每张卡片是这一年里此人所在的大运和流年：十神以本人日主看天干；流年下面的小字是与本人原局地支的关系（冲月是与月柱六冲，合、刑、害同理，同是同支；日空、年空是落在旬空），悬停可看全文。年龄是这一年里满的周岁。');
  luckTimeline(box, v, prefix, change);
  const cards = append(box, 'div', 'group-year-cards');
  v.members.forEach((m, i) => {
    const card = append(cards, 'article', 'group-year-card'); card.id = prefix + '-year-card-' + i;
    const member = people[i];
    const top = append(card, 'div', 'group-member-head');
    append(top, 'span', 'group-dot ' + (member.day_master ? 'bg-' + ELEMENT_CLASS[member.day_master_element] : 'dot-unknown'));
    append(top, 'strong', 'user-text', m.label);
    const sub = append(top, 'small', 'muted');
    texts(sub, GENDER_NAMES[m.gender] || '性别未填');
    if (m.status === 'not_born') {append(card, 'p', 'muted', '这一年尚未出生'); return;}
    texts(sub, ' · ', '年龄', ' ' + m.age);
    const l = m.luck;
    if (l.status === 'needs_gender') append(append(card, 'div', 'group-year-row'), 'span', 'muted', '未填性别，不排大运');
    else if (l.status === 'uncertain_pillars') append(append(card, 'div', 'group-year-row'), 'span', 'group-uncertain', '时辰不详且当天交节，月柱不定，大运无法确定');
    else if (l.status === 'depends_on_hour') {
      l.options.forEach((option, k) => luckLine(card, option, k ? '或' : '大运'));
      append(card, 'small', 'group-uncertain', '时辰不详：出生当天早晚不同，大运也不同');
    } else luckLine(card, l, '大运');
    const n = m.year_reading;
    const yearRow = append(card, 'div', 'group-year-row');
    append(yearRow, 'span', 'pillar-stage-label', '流年');
    if (!n) {append(yearRow, 'span', 'muted', '原局有不定的柱，不与流年比较'); return;}
    append(yearRow, 'span', 'group-year-god', n.ten_god_of_stem);
    tip(yearRow, natalText(n));
    natalMarks(yearRow, n);
    if (!natalMarkList(n).length && !n.branch_groups.length) append(yearRow, 'small', 'muted', '与原局地支无冲合');
    // Words in separate text nodes, so each translates on its own: 月柱 辛 丙辛合水, 补成 巳午未 三会方.
    if (n.stem_relations.length || n.branch_groups.length) {
      const more = append(card, 'div', 'group-year-extra');
      n.stem_relations.forEach(r => texts(append(more, 'span', 'relation-chip'), nameMap[r.pillar], ' ' + r.stem + ' ', r.labels.join('、')));
      n.branch_groups.forEach(x => texts(append(more, 'span', 'relation-chip'), '补成', ' ' + x.branches + ' ', x.kind === '三合' ? '三合局' : '三会方'));
    }
    if ((n.shensha || []).length) {
      const sha = append(card, 'div', 'pillar-shensha');
      append(sha, 'span', 'pillar-stage-label', '神煞');
      n.shensha.forEach(x => {const tag = append(sha, 'span', 'shensha-tag', x.name); tip(tag, shenshaBasis(x));});
    }
  });
  append(box, 'h4', 'subheading', '大运之间');
  const marked = v.luck_pairs.filter(p => p.branch_labels.length || p.stem_combination);
  const list = append(box, 'div', 'group-year-links'); list.id = prefix + '-year-links';
  marked.forEach(p => {
    const row = append(list, 'div', 'group-year-link');
    [[p.a_label, p.a_pillar], [p.b_label, p.b_pillar]].forEach(([who, pillar], k) => {
      if (k) row.append(' ↔ ');
      append(row, 'strong', 'user-text', who);
      const cell = append(row, 'span', 'group-year-pillar');
      append(cell, 'b', stemClass(pillar[0]), pillar[0]); append(cell, 'b', branchClass(pillar[1]), pillar[1]);
    });
    const tags = append(row, 'span', 'group-tags');
    if (p.stem_combination) append(tags, 'span', 'relation-chip link-combine', p.stem_combination);
    p.branch_labels.forEach(x => append(tags, 'span', 'relation-chip link-' + LINK_CLASS[x], x));
  });
  if (!v.luck_pairs.length) append(list, 'p', 'field-help', '这一年少于两位成员排出了大运，没有可比较的大运。');
  else if (!marked.length) append(list, 'p', 'field-help', '这一年成员的大运之间没有天干五合或地支冲合刑害。');
  if (v.members.some(m => m.status === 'born' && !m.luck.pillar)) append(box, 'p', 'field-help', '未填性别、未起运或大运随时辰而定的成员不参与大运之间的比较。');
  v.notes.forEach(x => note(box, x));
}
// Every labelled branch link between two charts, one row per pair of pillars.
function branchLinkTable(parent, aLabel, bLabel, links) {
  if (!links.length) return null;
  const t = append(append(parent, 'div', 'table-wrap'), 'table', 'data-table');
  const h = append(append(t, 'thead'), 'tr');
  append(h, 'th', 'user-text', aLabel); append(h, 'th', null, '地支');
  append(h, 'th', 'user-text', bLabel); append(h, 'th', null, '地支'); append(h, 'th', null, '标签');
  const tb = append(t, 'tbody');
  links.forEach(link => {
    const tr = append(tb, 'tr');
    append(tr, 'td', null, link.a_label); append(append(tr, 'td'), 'b', branchClass(link.a_branch), link.a_branch);
    append(tr, 'td', null, link.b_label); append(append(tr, 'td'), 'b', branchClass(link.b_branch), link.b_branch);
    const tags = append(tr, 'td');
    link.labels.forEach(x => append(tags, 'span', 'relation-chip link-' + LINK_CLASS[x], x));
  });
  return t;
}
function groupGraph(parent, g) {
  const n = g.members.length, size = 360, c = size / 2, radius = n === 2 ? 110 : 128;
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${size} ${size}`); svg.setAttribute('class', 'group-graph'); svg.id = 'group-graph';
  svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', '成员关系图');
  const at = i => {
    const angle = -Math.PI / 2 + 2 * Math.PI * i / n + (n === 2 ? Math.PI / 2 : 0);
    return [c + radius * Math.cos(angle), c + radius * Math.sin(angle)];
  };
  const make = (tag, attrs, parentNode = svg) => {
    const node = document.createElementNS(SVG_NS, tag);
    Object.entries(attrs).forEach(([k, v]) => node.setAttribute(k, v));
    parentNode.append(node);
    return node;
  };
  const filter = groupDraft.filter, focus = groupDraft.focus;
  g.pairs.forEach(p => {
    const [x1, y1] = at(p.a), [x2, y2] = at(p.b);
    const has = pairHas(p, filter), touches = focus === null || p.a === focus || p.b === focus;
    const types = Object.keys(LINK_CLASS).filter(type => type === 'combine' ? !!p.day_stems.combination : p.label_counts[type] > 0);
    const edge = make('g', {class: 'group-edge' + (has && touches ? '' : ' is-dim') + types.map(type => ' link-' + LINK_CLASS[type]).join('')});
    edge.dataset.pair = p.a + '-' + p.b;
    make('line', {x1, y1, x2, y2, class: 'edge-line' + (filter !== 'all' ? ' link-' + LINK_CLASS[filter] : ''), 'stroke-width': has ? 1.5 + Math.min(pairCount(p, filter), 6) * 0.5 : 1}, edge);
    make('line', {x1, y1, x2, y2, class: 'edge-hit'}, edge);
    const count = pairCount(p, filter);
    if (has) {
      const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
      make('circle', {cx: mx, cy: my, r: 9, class: 'edge-badge'}, edge);
      const label = make('text', {x: mx, y: my + 4, 'text-anchor': 'middle', class: 'edge-count'}, edge);
      label.textContent = String(count);
    }
    tip(edge, p.a_label + ' ↔ ' + p.b_label);
    edge.addEventListener('click', () => {
      const item = document.getElementById(`group-pair-${p.a}-${p.b}`);
      if (item) {item.open = true; item.scrollIntoView({block: 'center', behavior: 'smooth'});}
    });
  });
  g.members.forEach((m, i) => {
    const [x, y] = at(i);
    const node = make('g', {id: 'group-node-' + i, class: 'group-node' + (focus === i ? ' is-focus' : ''), tabindex: 0, role: 'button',
      'aria-pressed': String(focus === i), 'aria-label': m.label});
    make('circle', {cx: x, cy: y, r: 27, class: 'node-disc ' + (m.day_master ? 'node-' + ELEMENT_CLASS[m.day_master_element] : 'node-unknown')}, node);
    const stem = make('text', {x, y: y + 6, 'text-anchor': 'middle', class: 'node-stem'}, node);
    stem.textContent = m.day_master || '?';
    const name = make('text', {x, y: y + (y > c ? 46 : -36), 'text-anchor': 'middle', class: 'node-name user-text'}, node);
    name.textContent = m.label.length > 6 ? m.label.slice(0, 6) + '…' : m.label;
    const toggle = () => {groupDraft.focus = groupDraft.focus === i ? null : i; render();};
    node.addEventListener('click', toggle);
    node.addEventListener('keydown', event => {if (event.key === 'Enter' || event.key === ' ') {event.preventDefault(); toggle();}});
  });
  append(parent, 'div', 'group-graph-wrap').append(svg);
}
// Reverse lookup: four pillars -> every matching birth interval in 1901–2099.
function pairText() {
  const r = pairResult, z = pairZiweiResult;
  const lines = ['玄枢 · 双人合盘对照', '', '【四柱】', ...pillarRows([['A', r.person_a], ['B', r.person_b]])];
  if ([r.person_a, r.person_b].some(p => PILLAR_KEYS.some(k => !p.pillars[k]))) lines.push(UNKNOWN_PILLAR_NOTE);
  const stems = ['A → B ' + (r.day_stems.a_sees_b || '？'), 'B → A ' + (r.day_stems.b_sees_a || '？')];
  if (r.day_stems.combination) stems.push(r.day_stems.combination);
  lines.push('日干：' + stems.join('，'),
    '生肖：' + (r.zodiac.a || '？') + ' / ' + (r.zodiac.b || '？') + (r.zodiac.labels.length ? ' ' + r.zodiac.labels.join('、') : ''),
    '地支' + '（A—B）：' + (r.branch_links.map(linkText).join('；') || '无标记'));
  lines.push('', '【五行】四柱天干地支，不含藏干', ...elementRows([['A', r.person_a], ['B', r.person_b]]));
  if (z) {
    const land = z.ming_shen_landings;
    const where = x => x.palace_in_other_chart + '（' + [x.branch, ...(x.main_stars_there.length ? [x.main_stars_there.join('、')] : [])].join(' · ') + '）';
    lines.push('', '【紫微宫位叠盘】', `A 命宫落在 B 的${where(land.person_a_ming_in_b)}`, `B 命宫落在 A 的${where(land.person_b_ming_in_a)}`,
      `A 身宫落在 B 的${where(land.person_a_shen_in_b)}`, `B 身宫落在 A 的${where(land.person_b_shen_in_a)}`);
    lines.push(...textColumns([['地支', 'A 宫位', 'A 主星', 'B 宫位', 'B 主星'], ...z.palace_grid.map(row => [row.branch,
      row.person_a_palace, row.person_a_main_stars.join('、') || '—', row.person_b_palace, row.person_b_main_stars.join('、') || '—'])]));
    lines.push('四化入对方盘：');
    [['A → B', z.transformations_a_into_b], ['B → A', z.transformations_b_into_a]].forEach(([label, rows]) => lines.push('　' + `${label}（${rows[0].source_year_stem}年干）` + '：'
      + rows.map(t => t.star + t.type + ' ' + (t.target_palace ? t.target_palace + '（' + t.target_branch + '）' : '对方盘未安此星')).join('；')));
  } else lines.push('', PAIR_ZIWEI_NEEDS_HOURS);
  if (r.year_view) lines.push('', ...groupYearText(r.year_view, 'pair'));
  lines.push('', ...r.notes, ...(z ? z.limitations : []), ...TEXT_FOOTER);
  return finishText(lines);
}
const PAIR_ZIWEI_NEEDS_HOURS = '紫微宫位叠盘需要两人的出生时辰，有一方时辰不详时不列出。';
// A placeholder noon is not a birth hour: the hour pillar is left out, and Zi Wei needs both hours.
function pairBody() {
  const b = pairDraft.hour_unknown && pairDraft.birth_datetime ? pairDraft.birth_datetime.slice(0, 10) + 'T12:00' : pairDraft.birth_datetime;
  return {person_a: chartBirth(), person_b: {birth_datetime: b, timezone: pairDraft.timezone, gender: pairDraft.gender || 'unspecified'},
    person_a_hour_unknown: chartHourUnknown(), person_b_hour_unknown: !!pairDraft.hour_unknown};
}
function renderPair() {
  title(result, '双人合盘对照', '八字四柱对照 + 紫微宫位叠盘 · 只做结构对照，不评分关系好坏');
  append(result, 'p', 'info-inline', 'A 使用出生资料里的信息；B 在下方单独填写。对照数据不会自动保存。');
  const row = append(result, 'div', 'inline-control');
  const date = createInput('B · 公历出生日期与时间', 'datetime-local', pairDraft.birth_datetime, row);
  date.id = 'pair_datetime'; date.min = '1901-01-01T00:00'; date.max = '2099-12-31T23:59';
  const label = append(row, 'label', null, 'B · 时区');
  const zone = append(label, 'select'); zone.id = 'pair_timezone';
  copyZones(zone, pairDraft.timezone);
  const genderLabel = append(row, 'label', null, 'B · 性别（排大运用）');
  const gender = append(genderLabel, 'select'); gender.id = 'pair_gender';
  [['unspecified', '未填'], ...Object.entries(GENDER_NAMES)].forEach(([value, text]) => {append(gender, 'option', null, text).value = value;});
  gender.value = pairDraft.gender || 'unspecified';
  const unknownRow = append(row, 'label', 'check-line');
  const unknown = append(unknownRow, 'input'); unknown.type = 'checkbox'; unknown.id = 'pair_hour_unknown'; unknown.checked = !!pairDraft.hour_unknown;
  unknownRow.append('B 不知道出生时辰');
  // B's details survive a visit to another tab, like the other drafts on the page.
  date.addEventListener('input', () => {pairDraft.birth_datetime = date.value;});
  zone.addEventListener('change', () => {pairDraft.timezone = zone.value;});
  gender.addEventListener('change', () => {pairDraft.gender = gender.value;});
  unknown.addEventListener('change', () => {
    pairDraft.hour_unknown = unknown.checked;
    if (unknown.checked && date.value) pairDraft.birth_datetime = date.value = date.value.slice(0, 10) + 'T12:00';
  });
  const run = append(row, 'button', null, '比较两人命盘'); run.type = 'button'; run.id = 'pair-run';
  run.disabled = pairRunning;
  const error = append(result, 'p', 'inline-msg', pairRunError);
  run.addEventListener('click', async () => {
    pairDraft = {birth_datetime: date.value, timezone: zone.value, gender: gender.value, hour_unknown: unknown.checked, year: pairDraft.year};
    if (!pairDraft.birth_datetime) {error.textContent = '请填写 B 的出生时间'; return;}
    run.disabled = true; error.textContent = ''; pairRunError = '';
    pairDraft.year = takeTypedYear('pair') ?? pairDraft.year ?? new Date().getFullYear();
    const ticket = ++pairYearTicket;
    pairRunning = true;
    try {
      const body = pairBody(), key = JSON.stringify(body);
      const skipZiwei = body.person_a_hour_unknown || body.person_b_hour_unknown;
      // Only the BaZi comparison takes the year; the Zi Wei overlay has no year view.
      const [reply, ziwei] = await Promise.all([postJSON('/api/pair', {...body, year: pairDraft.year}), skipZiwei ? null : postJSON('/api/ziwei-pair', body)]);
      if (ticket !== pairYearTicket) return;
      pairResult = reply; pairZiweiResult = ziwei; pairKey = key; pairRunning = false; pairYearError = '';
      // The year was switched while this ran: fetch that year for the new pair.
      if (reply.year_view && reply.year_view.year !== pairDraft.year) {pairYearPending = false; pairYear(pairDraft.year); return;}
      pairYearPending = false;
    } catch (err) {
      if (ticket !== pairYearTicket) return;
      pairRunning = false; pairYearPending = false; pairRunError = '比较失败：' + err.message;
    }
    if (active === 'pair') render();
  });
  if (!pairResult) {
    emptyPreview(result, run, ['两人日干互看的十神', '生肖', '四柱同位地支', '地支两两关系', '两人五行', '选定年份的大运流年', '紫微宫位叠盘'], ['table'], pairRunning);
    return;
  }
  if (pairKey !== JSON.stringify(pairBody())) append(result, 'p', 'feature-note', 'A 或 B 的资料已改变，下面仍是上一次的结果；点「比较两人命盘」更新。');
  const r = pairResult;
  meta(result, [`A 日主 ${r.person_a.day_master || '?'}`, `B 日主 ${r.person_b.day_master || '?'}`, '不提供匹配分数']);
  // The day-stem ten god both ways, the five combination and the zodiac pair, as on the group page.
  const facts = append(result, 'div', 'meta-tags pair-facts'); facts.id = 'pair-facts';
  texts(append(facts, 'span'), 'A → B', '：', r.day_stems.a_sees_b || '?');
  texts(append(facts, 'span'), 'B → A', '：', r.day_stems.b_sees_a || '?');
  if (r.day_stems.combination) append(facts, 'span', 'relation-chip link-combine', r.day_stems.combination);
  const zodiac = append(facts, 'span');
  texts(zodiac, '生肖', ' ', r.zodiac.a || '?', ' / ', r.zodiac.b || '?');
  r.zodiac.labels.forEach(x => zodiac.append(' · ', x));
  const askButton = chatAskButton('pair-ask-ai', 'pair', '把两人的出生资料放进对话输入框，你确认后再发送；发送前需在对话设置里勾选已获对方同意。',
    'AI 对话尚未启用，配置语言模型后可以把两人带进对话。', pairYearPending || pairRunning);
  askButton.addEventListener('click', () => {
    if (askWithTypedYear('pair', r.year_view && r.year_view.year, pairYear)) return;
    const {text: draft, others} = pairChatDraft(r, JSON.parse(pairKey || '{}'));
    pairChatBlock = sendDraftToChat(draft, others, pairChatBlock);
  });
  relationCardButton(askButton, 'pair', pairYearPending || pairRunning,
    () => askWithTypedYear('pair', r.year_view && r.year_view.year, pairYear, 'pair-card'));
  textExport(result, 'pair-text', pairText, 'xuanshu-pair.txt');
  const table = append(append(result, 'div', 'table-wrap'), 'table', 'data-table'); table.id = 'pair-pillars';
  const hr = append(append(table, 'thead'), 'tr');
  ['位置', 'A 四柱', 'B 四柱', '同位地支'].forEach(text => append(hr, 'th', null, text));
  const tbody = append(table, 'tbody');
  r.comparisons.forEach(row => {
    const tr = append(tbody, 'tr');
    append(tr, 'td', null, row.label);
    append(tr, 'td', row.person_a ? null : 'muted', row.person_a || '?');
    append(tr, 'td', row.person_b ? null : 'muted', row.person_b || '?');
    const tags = append(tr, 'td');
    if (row.labels.length) row.labels.forEach(x => append(tags, 'span', 'relation-chip link-' + LINK_CLASS[x], x));
    else append(tags, 'span', 'muted', row.person_a && row.person_b ? '无标记' : row.branch_relation);
  });
  append(result, 'h4', 'subheading', '四柱地支两两关系');
  const counts = append(result, 'div', 'group-tags');
  Object.entries(r.label_counts).forEach(([type, n]) => {if (n) texts(append(counts, 'span', 'relation-chip link-' + LINK_CLASS[type]), type, ' ', String(n));});
  if (!branchLinkTable(result, 'A', 'B', r.branch_links)) append(counts, 'span', 'muted', '无标记');
  else append(result, 'p', 'field-help', '每一行是 A 的一柱地支与 B 的一柱地支，包括不同位置的柱：同支、六合、六冲、六害、相刑。');
  append(result, 'h4', 'subheading', '两人五行');
  elementMatrix(result, [['A', r.person_a], ['B', r.person_b]], 'pair-elements');
  append(result, 'p', 'field-help', ELEMENT_MATRIX_HELP);
  luckYearSection(r.year_view, {prefix: 'pair', year: pairYearPending || pairRunning || !r.year_view ? pairDraft.year ?? new Date().getFullYear() : r.year_view.year,
    pending: pairYearPending, error: pairYearError,
    people: [r.person_a, r.person_b], change: pairYear, rerun: '点「比较两人命盘」重新计算后可以看这一部分。'});
  r.notes.forEach(x => note(result, x));
  if (pairZiweiResult) renderZiweiPair(pairZiweiResult);
  else append(result, 'p', 'feature-note', PAIR_ZIWEI_NEEDS_HOURS);
}
// The two people of a pair result as a chat question, from the request the result belongs to.
function pairChatDraft(r, body) {
  const tr = text => typeof translateText === 'function' ? translateText(text) : text;
  const lines = [chatBirthLine('A', body.person_a, body.person_a_hour_unknown), chatBirthLine('B', body.person_b, body.person_b_hour_unknown)];
  const ask = [tr('请结合双人对照，帮我看看下面两位之间的关系，只解释传统标签的含义，不要打分。')];
  if (r.year_view) ask.push(tr('也请对照这一年的大运流年：') + r.year_view.year);
  // A is the current chart, which the chat already uses; B is the other person.
  return {text: [...ask, ...lines].join('\n'), others: [body.person_b.birth_datetime.slice(0, 10)]};
}
// Another year for the same two people: the request of the result shown, not the form being edited. While
// 比较两人命盘 runs, only the year asked for changes; that run's reply fetches it for the new pair.
async function pairYear(year) {
  // Called from a run's reply too, so another tab being open is not redrawn (it would lose what is typed there).
  const show = () => {if (active === 'pair') render();};
  if (!pairKey && !pairRunning) return;
  luckYearTyped.pair = null;
  if (!pairRunning && pairResult && pairResult.year_view && pairResult.year_view.year === year && !pairYearPending) {
    if (pairYearError) {pairYearError = ''; show();}
    return;
  }
  if (!(Number.isInteger(year) && year >= 1901 && year <= 2099)) {pairYearError = '年份要在 1901 到 2099 之间'; show(); return;}
  if (pairRunning) {pairDraft.year = year; pairYearPending = true; pairYearError = ''; show(); return;}
  const ticket = ++pairYearTicket;
  pairDraft.year = year; pairYearPending = true; pairYearError = ''; show();
  try {
    const reply = await postJSON('/api/pair', {...JSON.parse(pairKey), year});
    if (ticket !== pairYearTicket) return;
    pairResult = reply;
  } catch (err) {
    if (ticket !== pairYearTicket) return;
    pairYearError = '换年失败：' + err.message;
    // The next 比较两人命盘 asks for the year still shown, not the one that failed.
    if (pairResult && pairResult.year_view) pairDraft.year = pairResult.year_view.year;
  }
  pairYearPending = false;
  if (active === 'pair') render();
  askAfterYearLoaded('pair', !pairYearError);
}
function renderZiweiPair(z) {
  append(result, 'h4', 'subheading', '紫微宫位叠盘');
  const land = z.ming_shen_landings;
  const where = x => `${x.palace_in_other_chart}（${x.branch}${x.main_stars_there.length ? ' · ' + x.main_stars_there.join('、') : ''}）`;
  meta(result, [`A 命宫落在 B 的${where(land.person_a_ming_in_b)}`, `B 命宫落在 A 的${where(land.person_b_ming_in_a)}`,
    `A 身宫落在 B 的${where(land.person_a_shen_in_b)}`, `B 身宫落在 A 的${where(land.person_b_shen_in_a)}`]);
  const grid = append(append(result, 'div', 'table-wrap'), 'table', 'data-table'); grid.id = 'ziwei-pair-grid';
  const gh = append(append(grid, 'thead'), 'tr');
  ['地支', 'A 宫位', 'A 主星', 'B 宫位', 'B 主星'].forEach(text => append(gh, 'th', null, text));
  const gb = append(grid, 'tbody');
  z.palace_grid.forEach(r => {
    const tr = append(gb, 'tr');
    [r.branch, r.person_a_palace, r.person_a_main_stars.join('、') || '—', r.person_b_palace, r.person_b_main_stars.join('、') || '—']
      .forEach(text => append(tr, 'td', null, text));
  });
  const tt = append(append(result, 'div', 'table-wrap'), 'table', 'data-table'); tt.id = 'ziwei-pair-transformations';
  const th = append(append(tt, 'thead'), 'tr');
  ['方向', '四化', '星曜', '落入对方宫位'].forEach(text => append(th, 'th', null, text));
  const tb = append(tt, 'tbody');
  [['A → B', z.transformations_a_into_b], ['B → A', z.transformations_b_into_a]].forEach(([label, rows]) => rows.forEach(t => {
    const tr = append(tb, 'tr');
    [`${label}（${t.source_year_stem}年干）`, t.type, t.star, t.target_palace ? `${t.target_palace} · ${t.target_branch}` : '对方盘未安此星']
      .forEach(text => append(tr, 'td', null, text));
  }));
  z.limitations.forEach(x => note(result, x));
}
// One named lunar year at a time: step through the years, see where that year's stem puts 禄权科忌 among the natal
// palaces beside the birth-year four, and open the full year layer on the Zi Wei board.
registerFeature('pair', {
  pages: {pair: renderPair},
  // A reply still on its way belongs to the previous chart.
  reset() {pairResult = null; pairZiweiResult = null; ++pairYearTicket; pairYearPending = false; pairYearError = ''; pairRunning = false; pairRunError = '';},
  exports: {pair: ['双人对照', () => pairResult], ziwei_pair: ['紫微叠盘', () => pairZiweiResult]},
});
registerFeature('group', {
  pages: {group: renderGroup},
  reset() {groupResult = null; groupKey = null; ++groupYearTicket; groupYearPending = false; groupYearError = ''; groupRun = null; groupRunError = '';},
  exports: {group_relations: ['多人关系', () => groupResult]},
});
