'use strict';
// 紫微斗数: the chart, the professional view, period layers, palace detail and the transformation page.
let professionalSent = null, professionalError = null, professionalTicket = 0, professionalPending = false, professionalOnlyDiff = true, professionalRecheck = false;
let professionalHourDraft = 12;
const PF_BRANCH = {zi: '子', chou: '丑', yin: '寅', mao: '卯', chen: '辰', si: '巳', wu: '午', wei: '未', shen: '申', you: '酉', xu: '戌', hai: '亥'};
const PF_STEM = {jia: '甲', yi: '乙', bing: '丙', ding: '丁', wu: '戊', ji: '己', geng: '庚', xin: '辛', ren: '壬', gui: '癸'};
const PF_INSTALL = 'python -m pip install "iztro-py>=0.1,<1"', PF_INSTALL_SOURCE = 'python -m pip install ".[professional]"';
const PF_LAYERS = [['decadal', '大限'], ['age', '小限'], ['yearly', '流年'], ['monthly', '流月'], ['daily', '流日'], ['hourly', '流时']];
// 禄权科忌 as single characters; they stay characters in every language, like the transformation badges.
const PF_HUA = HUA_TYPES.map(t => t.slice(1)), PF_HUA_CLASS = HUA_TYPES.map(t => HUA_CLASS[t]);
const pfGet = (o, ...keys) => {if (!o || typeof o !== 'object') return undefined; for (const k of keys) if (o[k] !== undefined && o[k] !== null) return o[k]; return undefined;};
const pfText = v => typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '';
const pfBranch = v => {const s = pfText(v); return BRANCH_ORDER.includes(s) && s.length === 1 ? s : PF_BRANCH[s.replace(/Earthly$/, '')] || '';};
const pfStem = v => {const s = pfText(v); return STEM_ORDER.includes(s) && s.length === 1 ? s : PF_STEM[s.replace(/Heavenly$/, '')] || '';};
const pfCjk = s => /[一-鿿]/.test(pfText(s));
const pfPalaceName = s => pfText(s).replace(/宫$/, '');
// One palace under the names different books use (iztro-py's own aliases): 交友 / 奴仆 for 仆役, 事业 for 官禄.
const PF_PALACE_ALIAS = {交友: '仆役', 奴仆: '仆役', 事业: '官禄'};
const pfSamePalace = (a, b) => (PF_PALACE_ALIAS[a] || a) === (PF_PALACE_ALIAS[b] || b);
// iztro's time index: 0 early Zi (00:00–00:59), 1 丑 … 11 亥, 12 late Zi (23:00–23:59). The server sends 23:00 as
// early Zi on the same day, or as late Zi when the birth uses the 23:00 day change.
const PF_HOURS = ['早子时', '丑时', '寅时', '卯时', '辰时', '巳时', '午时', '未时', '申时', '酉时', '戌时', '亥时', '晚子时'];
const pfHourLabel = (h, nextDay) => String(h).padStart(2, '0') + ':00 · ' + calT(h === 23 ? (nextDay ? '子时（按次日）' : '子时（按当天）') : PF_HOURS[Math.floor((h + 1) / 2)]);
// The Zi-hour rule the server used, shown only when the chart's own hour is 23.
const pfLateZi = r => pfText(pfGet(r.time_basis, 'effective_local_reading')).slice(11, 13) !== '23' ? ''
  : ' · ' + calT(r.late_zi_rule === 'next_day' ? '23:00 换日，按次日排' : '23:00 不换日，按当天排');
const pfStars = (palace, ...keys) => {const list = pfGet(palace, ...keys); return Array.isArray(list) ? list.filter(s => s && typeof s === 'object' && pfText(s.name)) : [];};
// The four transformations as written on a star: 禄, 化禄 or lu.
const pfHua = v => {const s = pfText(v).replace(/^化/, ''); return PF_HUA.includes(s) ? s : PF_HUA[PF_HUA_CLASS.indexOf(s)] || s;};

// The provider's palaces by branch, or null when they cannot be placed.
function pfPalaces(natal) {
  const list = pfGet(natal, 'palaces');
  if (!Array.isArray(list)) return null;
  const byBranch = {};
  list.forEach(p => {const b = pfBranch(pfGet(p, 'earthly_branch', 'earthlyBranch')); if (b && !byBranch[b]) byBranch[b] = p;});
  return Object.keys(byBranch).length === 12 ? byBranch : null;
}
// Item-by-item comparison with the native chart: palace names and stems, the major stars and their brightness,
// the birth-year transformations and where each star both engines place lands. Stars only one engine places are
// counted, not marked as differences.
function pfCompare(byBranch, z) {
  const rows = [], extra = new Set(), missing = new Set();
  const add = (kind, where, native, provider, same = native === provider) => rows.push({kind, where: [].concat(where), native, provider, same});
  const located = {};
  Object.entries(byBranch).forEach(([b, p]) => ['major_stars', 'majorStars', 'minor_stars', 'minorStars', 'adjective_stars', 'adjectiveStars']
    .forEach(k => (Array.isArray(p[k]) ? p[k] : []).forEach(s => {if (s && pfText(s.name) && !located[s.name]) located[s.name] = {branch: b, star: s};})));
  z.palaces.forEach(np => {
    const p = byBranch[np.branch], where = [np.branch, np.name];
    if (pfCjk(pfGet(p, 'name'))) {const ours = pfPalaceName(np.name), theirs = pfPalaceName(pfGet(p, 'name')); add('宫名', where, ours, theirs, pfSamePalace(ours, theirs));}
    const stem = pfStem(pfGet(p, 'heavenly_stem', 'heavenlyStem'));
    if (stem) add('宫干', where, np.stem, stem);
    const major = pfStars(p, 'major_stars', 'majorStars');
    add('主星', where, [...np.main_stars].sort().join('、') || '—', major.map(s => s.name).sort().join('、') || '—');
    major.forEach(s => {
      const theirs = pfText(s.brightness), ours = (np.star_brightness || {})[s.name];
      if (theirs && ours && np.main_stars.includes(s.name)) add('亮度', [...where, s.name], ours, theirs);
    });
  });
  // Birth-year transformations: the star each of 禄权科忌 falls on.
  const ours = Object.fromEntries((z.birth_year_transformations || []).map(t => [t.type.replace(/^化/, ''), t.star]));
  const theirs = {};
  Object.values(located).forEach(({star}) => {const h = pfHua(star.mutagen); if (PF_HUA.includes(h)) theirs[h] = star.name;});
  const nativeBranch = name => (z.palaces.find(np => np.main_stars.includes(name)) || {}).branch || (z.star_positions || {})[name];
  if (Object.keys(theirs).length) PF_HUA.forEach(h => {
    add('生年四化', '化' + h, ours[h] || '—', theirs[h] || '—');
    rows[rows.length - 1].marks = [nativeBranch(ours[h]), (located[theirs[h]] || {}).branch];
  });
  Object.entries(z.star_positions || {}).forEach(([name, branch]) => {
    if (z.palaces.some(np => np.main_stars.includes(name))) return;  // the major stars are compared above
    if (located[name]) add('辅星落宫', name, branch, located[name].branch); else missing.add(name);
  });
  Object.keys(located).forEach(name => {if (!(name in (z.star_positions || {}))) extra.add(name);});
  return {rows, extra: [...extra], missing: [...missing]};
}
// Pieces joined by a separator: a lone branch in its element colour, the rest translated one by one.
function pfPieces(parent, pieces, separator) {
  pieces.forEach((piece, k) => {if (k) parent.append(separator); ganzhiValue(parent, piece);});
  return parent;
}
function pfCopyCommand(parent, command, id, name) {
  const line = append(parent, 'div', 'pf-command');
  const code = append(line, 'code', null, command); code.dataset.noI18n = '';
  const copy = append(line, 'button', 'tiny-button', '复制'); copy.type = 'button'; copy.id = id; copy.dataset.idle = '复制';
  copy.setAttribute('aria-label', name);
  copy.addEventListener('click', () => reportCopy(copy, copy, command, code, '已复制'));
}
// Server replies are in English; the common ones are said in plain words. Kept as pieces (a sentence, then the
// provider's own words), so the sentence follows the interface language when the page is drawn again.
function pfErrorText(message) {
  if (/Optional local provider unavailable/.test(message)) return ['本机没有安装 iztro-py，没有生成任何近似盘。'];
  if (/requires gender/.test(message)) return ['专业引擎按性别定大限顺逆，请先在出生信息里选择男或女。'];
  if (/target_date must be between/.test(message)) return ['目标日期要在 1901 到 2099 年之间。'];
  const failed = /Professional Zi Wei provider calculation failed: (.*)/.exec(message);
  if (failed) return ['专业引擎计算失败，提供方的原话：', failed[1]];
  return ['专业引擎暂不可用：', message];
}
function renderProfessionalZiwei() {
  title(result, '专业紫微 · iztro-py（可选）', '第二套独立引擎的完整星盘与运限 · 与玄枢原生盘逐项对照 · 不混入原生数据');
  ensureCapabilities();
  const ready = capabilities && !capabilitiesError ? capabilities.professional_ziwei_provider_available === true : null;
  const status = append(result, 'section', 'pf-status'); status.id = 'professional-status'; status.tabIndex = -1;
  const head = append(status, 'div', 'pf-status-head');
  const recheck = () => {const b = append(head, 'button', 'tiny-button', '重新检测'); b.type = 'button'; b.id = 'professional-recheck';
    b.disabled = capabilitiesPending; b.addEventListener('click', () => {capabilities = null; professionalRecheck = true; ensureCapabilities(); render(); $('#professional-status').focus();});};
  if (capabilities === null) {status.classList.add('is-wait'); append(head, 'b', null, '正在检测本机是否装有 iztro-py…');}
  else if (capabilitiesError) {
    status.classList.add('is-fail');
    append(head, 'b', null, '无法确认本机是否装有 iztro-py');
    recheck();
    append(status, 'p', 'field-help', calT('读取服务能力失败：') + capabilitiesError + (capabilitiesError === 'HTTP 401' ? calT('，请检查 API 访问令牌。') : '。'));
  } else if (ready) {
    status.classList.add('is-ok');
    append(head, 'b', null, '本机已装有 iztro-py');
    append(head, 'span', 'pf-status-meta', 'MIT 许可证 · 独立于玄枢原生引擎 · 结果单独输出');
  } else {
    status.classList.add('is-missing');
    append(head, 'b', null, '本机还没有安装可选的 iztro-py 引擎');
    recheck();
    append(status, 'p', null, '这一页用第二套独立实现的紫微引擎重排一次，用来逐项核对玄枢的原生盘；不装它，原生功能照常可用。');
    const have = append(status, 'div', 'pf-have');
    append(have, 'b', null, '不装也已经有：');
    const list = append(have, 'ul', 'pf-have-list');
    ['十二宫、十四主星与 44 颗辅星杂曜，主星和六颗辅星的亮度', '生年四化、宫干飞化、四组十二神与虚岁小限', '大限、流年、流月、流日、流时与流曜（紫微页上方切换）'].forEach(t => append(list, 'li', null, t));
    const open = append(have, 'button', 'tiny-button', '打开原生紫微盘'); open.type = 'button'; open.id = 'professional-open-ziwei';
    open.addEventListener('click', () => {const tab = tabs.find(t => t.dataset.tab === 'ziwei'); activateTab(tab); tab.focus({preventScroll: true});});
    const steps = append(status, 'ol', 'pf-steps');
    const one = append(steps, 'li');
    append(one, 'span', null, '在运行玄枢的同一个 Python 环境里安装：');
    pfCopyCommand(one, PF_INSTALL, 'professional-copy-install', '复制安装命令');
    append(one, 'span', 'field-help', '在源码目录里也可以：');
    pfCopyCommand(one, PF_INSTALL_SOURCE, 'professional-copy-source', '复制源码目录里的安装命令');
    append(steps, 'li', null, '装好后点「重新检测」；仍显示未安装时，重启玄枢服务再检测。');
    append(status, 'p', 'field-help', '安装需要联网下载这个包；排盘计算在本机进行，不会把出生资料发给第三方。');
  }
  if (professionalRecheck && capabilities !== null) {professionalRecheck = false; announce(calT(head.querySelector('b').textContent));}

  const input = readInput(), hourUnknown = $('#hour_unknown') && $('#hour_unknown').checked;
  const genderOk = input.gender === 'male' || input.gender === 'female';
  const form = append(result, 'div', 'pf-form');
  const row = append(form, 'div', 'inline-control pf-row');
  const label = append(row, 'label', null, '目标日期（流年 / 流月 / 流日）');
  const date = append(label, 'input'); date.type = 'date'; date.id = 'professional-target'; date.value = professionalTargetDraft; date.min = '1901-01-01'; date.max = '2099-12-31';
  const hourLabel = append(row, 'label', null, '目标时刻（流时）');
  const hour = append(hourLabel, 'select'); hour.id = 'professional-hour';
  for (let h = 0; h < 24; h++) {const o = append(hour, 'option', null, pfHourLabel(h, input.late_zi_day_rollover)); o.value = String(h); o.selected = h === professionalHourDraft;}
  hour.disabled = !professionalTargetDraft;
  const quick = append(row, 'div', 'pf-quick');
  const today = append(quick, 'button', 'tiny-button', '今天'); today.type = 'button'; today.id = 'professional-today';
  const natalOnly = append(quick, 'button', 'tiny-button', '只看本命'); natalOnly.type = 'button'; natalOnly.id = 'professional-natal-only';
  natalOnly.disabled = !professionalTargetDraft;
  date.addEventListener('input', () => {professionalTargetDraft = date.value; hour.disabled = natalOnly.disabled = !date.value;});
  hour.addEventListener('change', () => {professionalHourDraft = Number(hour.value);});
  today.addEventListener('click', () => {professionalTargetDraft = date.value = localToday(); hour.disabled = natalOnly.disabled = false; date.focus();});
  natalOnly.addEventListener('click', () => {professionalTargetDraft = date.value = ''; hour.disabled = natalOnly.disabled = true; date.focus();});
  const run = append(row, 'button', null, professionalPending ? '正在计算…' : '计算专业盘'); run.id = 'professional-run'; run.type = 'button';
  run.disabled = professionalPending || ready === false || !genderOk || hourUnknown;
  if (!genderOk) {
    const guard = append(form, 'p', 'inline-msg pf-guard', '专业引擎按性别定大限顺逆，请先在出生信息里选择男或女。'); guard.id = 'professional-gender';
    const go = append(guard, 'button', 'tiny-button', '去选择性别'); go.type = 'button'; go.id = 'professional-go-gender';
    go.addEventListener('click', () => focusBirthField('gender'));
  } else if (hourUnknown) {
    append(form, 'p', 'inline-msg pf-guard', '出生时辰不详：命宫和十二宫都由时辰决定，按占位时辰排出的专业盘没有意义，请填写出生时辰后再算。').id = 'professional-hour-unknown';
  } else if (ready === false) append(form, 'p', 'field-help', '装好 iztro-py 并重新检测后才能计算。');
  if (professionalError) {const msg = texts(append(form, 'p', 'inline-msg'), ...professionalError); msg.id = 'professional-error'; msg.tabIndex = -1;}
  run.addEventListener('click', async () => {
    professionalPending = true; professionalError = null; render();
    const sent = readInput(), target = professionalTargetDraft || null, ticket = ++professionalTicket;
    let reply = null, error = null;
    try {
      reply = await postJSON('/api/ziwei-professional', {birth: sent, target_date: target, target_hour: professionalHourDraft});
    } catch (e) {
      error = e;
    }
    // A chart cast or cleared meanwhile makes this reply out of date: drop it instead of drawing it over the new state.
    if (ticket !== professionalTicket) return;
    if (error) {
      professionalError = pfErrorText(error.message);
      // A reply saying the engine is missing means the status shown is out of date.
      if (/Optional local provider unavailable/.test(error.message)) capabilities = null;
    } else {professionalResult = reply; professionalSent = sent;}
    professionalPending = false;
    if (active === 'professional') {
      render();
      // Back on the run button, or on the error when the reply has disabled it.
      const back = $('#professional-run');
      if (back && !back.disabled) back.focus(); else if ($('#professional-error')) $('#professional-error').focus();
    }
    announce(calT(professionalError ? '专业盘计算失败' : '专业盘已算好'));
  });
  if (!professionalResult) return;
  renderProfessionalResult(professionalResult);
}
function renderProfessionalResult(r) {
  const natal = r.natal || {}, horoscope = r.horoscope;
  const sameChart = !!current && JSON.stringify(professionalSent) === JSON.stringify(currentInput);
  const stale = JSON.stringify(professionalSent) !== JSON.stringify(readInput());
  const head = append(result, 'section', 'pf-result'); head.id = 'professional-result';
  append(head, 'h3', 'subheading', '专业盘结果');
  if (stale) append(head, 'p', 'info-inline', '出生资料改过了，下面是按改之前的资料算的；点「计算专业盘」重算。').id = 'professional-stale';
  const timeIndex = Number(r.time_index);
  meta(head, [r.provider + ' · ' + r.license, calT('排盘日期') + ' ' + r.effective_calendar_date,
    calT('时辰序号') + ' ' + r.time_index + (Number.isInteger(timeIndex) && PF_HOURS[timeIndex] ? ' · ' + calT(PF_HOURS[timeIndex]) : '') + pfLateZi(r),
    r.target_date ? calT('运限目标') + ' ' + r.target_date : calT('只算本命')]);
  // Basic facts the provider gives, in its own words.
  const facts = [['阳历', 'solar_date', 'solarDate'], ['农历', 'lunar_date', 'lunarDate'], ['四柱', 'chinese_date', 'chineseDate'],
    ['时辰', 'time', 'time'], ['五行局', 'five_elements_class', 'fiveElementsClass'], ['命主', 'soul', 'soul'], ['身主', 'body', 'body'],
    ['命宫地支', 'earthly_branch_of_soul_palace', 'earthlyBranchOfSoulPalace'], ['身宫地支', 'earthly_branch_of_body_palace', 'earthlyBranchOfBodyPalace'],
    ['生肖', 'zodiac', 'zodiac'], ['星座', 'sign', 'sign']]
    .map(([name, a, b]) => [name, pfText(pfGet(natal, a, b))]).filter(([, v]) => v);
  const byBranch = pfPalaces(natal);
  const majorNames = byBranch ? Object.values(byBranch).flatMap(p => pfStars(p, 'major_stars', 'majorStars').map(s => s.name)) : [];
  const comparable = !!byBranch && majorNames.some(pfCjk) && sameChart && !!current.ziwei;
  const c = comparable ? pfCompare(byBranch, current.ziwei) : null, diff = c ? c.rows.filter(x => !x.same) : [];
  const diffBranches = new Set(diff.flatMap(x => [x.where[0], ...(x.kind === '辅星落宫' ? [x.native, x.provider] : x.marks || [])]).filter(b => BRANCH_ORDER.includes(b || '-')));
  const boardWrap = byBranch ? append(head, 'div', 'pf-board-wrap') : null;
  if (boardWrap) {boardWrap.setAttribute('role', 'region'); boardWrap.setAttribute('aria-label', '专业盘十二宫图'); append(boardWrap, 'p', 'ziwei-scroll-hint', '← 左右滑动查看完整十二宫 →');}
  const board = boardWrap ? append(boardWrap, 'div', 'pf-board') : null;
  const factBox = append(board || head, facts.length ? 'dl' : 'div', 'pf-facts'); factBox.id = 'professional-facts';
  if (board) {factBox.style.gridRow = '2 / 4'; factBox.style.gridColumn = '2 / 4';}
  facts.forEach(([name, value]) => {append(factBox, 'dt', null, name); const dd = append(factBox, 'dd', null, pfBranch(value) || value); if (!pfCjk(dd.textContent)) dd.dataset.noI18n = '';});
  if (!facts.length) append(factBox, 'p', 'muted', '提供方没有给出基本信息字段。');
  if (board) {
    board.id = 'professional-board';
    BRANCH_ORDER.split('').forEach((b, index) => {
      const p = byBranch[b];
      const cell = append(board, 'div', 'pf-palace' + (pfGet(p, 'is_body_palace', 'isBodyPalace') ? ' is-shen' : '') + (pfBranch(pfGet(natal, 'earthly_branch_of_soul_palace', 'earthlyBranchOfSoulPalace')) === b ? ' is-ming' : ''));
      cell.id = 'professional-palace-' + b;
      if (diffBranches.has(b)) cell.classList.add('has-diff');
      cell.style.gridRow = String(ZIWEI_CELLS[index][0]); cell.style.gridColumn = String(ZIWEI_CELLS[index][1]);
      const top = append(cell, 'div', 'pf-palace-head');
      const name = append(top, 'b', 'pf-palace-name', pfText(pfGet(p, 'name'))); if (!pfCjk(name.textContent)) name.dataset.noI18n = '';
      if (pfGet(p, 'is_body_palace', 'isBodyPalace')) append(top, 'span', 'pf-tag', '身');
      const gz = append(top, 'span', 'pf-gz'); gz.dataset.noI18n = '';
      const stem = pfStem(pfGet(p, 'heavenly_stem', 'heavenlyStem'));
      if (stem) append(gz, 'span', stemClass(stem), stem);
      append(gz, 'span', branchClass(b), b);
      if (diffBranches.has(b)) {const mark = append(top, 'span', 'pf-diff-mark'); append(mark, 'span', null, '≠').setAttribute('aria-hidden', 'true'); append(mark, 'span', 'visually-hidden', '这一宫有与原生盘不同的项目'); tip(mark, calT('这一宫有与原生盘不同的项目'));}
      const stars = append(cell, 'div', 'pf-stars');
      const star = (s, cls) => {
        const el = append(stars, 'span', cls); const n = append(el, 'span', null, s.name); if (!pfCjk(s.name)) n.dataset.noI18n = '';
        const level = pfText(s.brightness); if (level && !brightMark(el, level)) append(el, 'small', 'pf-bright', level);
        const h = pfHua(s.mutagen); if (PF_HUA.includes(h)) append(el, 'span', 'hua hua-' + PF_HUA_CLASS[PF_HUA.indexOf(h)], h);
      };
      pfStars(p, 'major_stars', 'majorStars').forEach(s => star(s, 'pf-major'));
      pfStars(p, 'minor_stars', 'minorStars').forEach(s => star(s, 'pf-minor'));
      const adjectives = pfStars(p, 'adjective_stars', 'adjectiveStars');
      if (adjectives.length) {const adj = append(cell, 'div', 'pf-adj'); adjectives.forEach((s, k) => {if (k) adj.append(' '); const n = append(adj, 'span', null, s.name); if (!pfCjk(s.name)) n.dataset.noI18n = '';});}
      const decadal = pfGet(p, 'decadal'), range = pfGet(decadal, 'range');
      if (Array.isArray(range) && range.length === 2) texts(append(cell, 'div', 'pf-decadal'), '大限', ' ' + range[0] + '–' + range[1]);
    });
  } else if (Array.isArray(natal.palaces)) append(head, 'p', 'field-help', '提供方的宫位没有可识别的地支字段，无法排成十二宫图；完整内容见下方原始数据。');

  // Item-by-item comparison with XuanShu's own chart.
  const compare = append(result, 'section', 'pf-compare'); compare.id = 'professional-compare';
  append(compare, 'h3', 'subheading', '与玄枢原生盘逐项对照');
  if (!byBranch) append(compare, 'p', 'field-help', '宫位排不出来，无法逐项对照。');
  else if (!majorNames.some(pfCjk)) append(compare, 'p', 'field-help', '提供方输出的星名不是中文（像内部键名），无法与原生盘逐项对照；完整内容见下方原始数据。');
  else if (!sameChart || !current.ziwei) append(compare, 'p', 'field-help', '原生对照要用同一份出生资料：请先用这份资料点「生成命盘」，再计算专业盘。');
  else {
    const sum = append(compare, 'p', 'pf-compare-sum' + (diff.length ? ' has-diff' : ' is-same')); sum.id = 'professional-compare-summary';
    texts(sum, '逐项对照', ' ' + c.rows.length + ' ', '项', ' · ', '一致', ' ' + (c.rows.length - diff.length), ' · ', '不同', ' ' + diff.length);
    if (diffBranches.size) append(compare, 'p', 'field-help', '上方十二宫图里标 ≠ 的宫位有不同的项目。');
    const counts = append(compare, 'p', 'field-help');
    texts(counts, 'iztro-py 独有的星：', String(c.extra.length), ' · ', '原生独有的星：', String(c.missing.length), ' · ', '只有一方安的星不算不同。');
    if (c.extra.length || c.missing.length) {
      const more = append(compare, 'details', 'pf-only'); more.id = 'professional-only-stars';
      append(more, 'summary', null, '只有一方安的星');
      if (c.extra.length) {const p = append(more, 'p'); append(p, 'b', null, 'iztro-py 独有：'); pfPieces(append(p, 'span'), c.extra, '、');}
      if (c.missing.length) {const p = append(more, 'p'); append(p, 'b', null, '原生独有：'); pfPieces(append(p, 'span'), c.missing, '、');}
    }
    const control = append(compare, 'label', 'check-line');
    const only = append(control, 'input'); only.type = 'checkbox'; only.id = 'professional-only-diff'; only.checked = professionalOnlyDiff;
    control.append(calT('只看不同的项目'));
    only.addEventListener('change', () => {professionalOnlyDiff = only.checked; render(); const back = $('#professional-only-diff'); if (back) back.focus();});
    const shown = professionalOnlyDiff ? diff : c.rows;
    if (!shown.length) append(compare, 'p', 'pf-all-same', '全部一致：两套引擎在这些项目上的结果相同。').id = 'professional-all-same';
    else {
      const wrap = append(compare, 'div', 'table-wrap');
      const table = append(wrap, 'table', 'data-table pf-table'); table.id = 'professional-compare-table';
      const tr = append(append(table, 'thead'), 'tr');
      ['项目', '位置', '玄枢原生', 'iztro-py', '结果'].forEach(h => append(tr, 'th', null, h));
      const body = append(table, 'tbody');
      shown.forEach(x => {
        const row = append(body, 'tr', x.same ? 'is-same' : 'is-diff');
        append(row, 'th', null, x.kind);
        pfPieces(append(row, 'td'), x.where, ' · ');
        [x.native, x.provider].forEach(value => {
          const td = append(row, 'td', 'pf-value');
          if (x.kind === '亮度' && brightMark(td, value)) return;
          pfPieces(td, value.split('、'), '、');
        });
        append(row, 'td', x.same ? 'pf-ok' : 'pf-bad', x.same ? '一致' : '不同');
      });
    }
    append(compare, 'p', 'field-help', '两套引擎的流派表不同时结果也会不同（亮度的得、利、平尤其常见）；不同不代表哪一方错了，请对照所学流派的原书判断。');
  }

  // Period layers from the provider's horoscope.
  if (horoscope && typeof horoscope === 'object') {
    const sec = append(result, 'section', 'pf-horoscope'); sec.id = 'professional-horoscope';
    append(sec, 'h3', 'subheading', '运限叠加');
    texts(append(sec, 'p', 'field-help'), '运限目标', ' ' + r.target_date + ' ', pfHourLabel(Number(r.target_hour ?? professionalHourDraft), r.late_zi_rule === 'next_day'));
    const palaceList = Array.isArray(natal.palaces) ? natal.palaces : [];
    const wrap = append(sec, 'div', 'table-wrap');
    const table = append(wrap, 'table', 'data-table pf-table'); table.id = 'professional-horoscope-table';
    const tr = append(append(table, 'thead'), 'tr');
    ['运限', '干支', '命宫落在本命'].forEach(h => append(tr, 'th', null, h));
    PF_HUA.forEach(h => append(tr, 'th', null, h));
    const body = append(table, 'tbody');
    let rows = 0;
    PF_LAYERS.forEach(([key, name]) => {
      const item = horoscope[key];
      if (!item || typeof item !== 'object') return;
      rows++;
      const row = append(body, 'tr');
      append(row, 'th', null, name);
      const stem = pfStem(pfGet(item, 'heavenly_stem', 'heavenlyStem')), branch = pfBranch(pfGet(item, 'earthly_branch', 'earthlyBranch'));
      ganzhiValue(append(row, 'td'), stem && branch ? stem + branch : branch || pfText(pfGet(item, 'name')) || '—');
      const index = pfGet(item, 'index'), home = Number.isInteger(index) ? palaceList[index] : null;
      const at = append(row, 'td');
      if (home) pfPieces(at, [pfBranch(pfGet(home, 'earthly_branch', 'earthlyBranch')), pfText(pfGet(home, 'name'))].filter(Boolean), ' · ');
      else append(at, 'span', 'muted', '—');
      const mutagen = pfGet(item, 'mutagen');
      for (let k = 0; k < 4; k++) {const name = Array.isArray(mutagen) ? pfText(mutagen[k]) : ''; const td = append(row, 'td', null, name || '—'); if (name && !pfCjk(name)) td.dataset.noI18n = '';}
    });
    if (!rows) {table.remove(); append(sec, 'p', 'field-help', '提供方的运限没有可识别的层级字段；完整内容见下方原始数据。');}
  }

  const raw = append(result, 'details', 'pf-raw'); raw.id = 'professional-raw';
  append(raw, 'summary', null, '原始数据（iztro-py 原样输出）');
  const tools = append(raw, 'div', 'pf-raw-tools');
  const copy = append(tools, 'button', 'tiny-button', '复制 JSON'); copy.type = 'button'; copy.id = 'professional-copy-json';
  copy.addEventListener('click', () => copyWithFeedback(copy, () => JSON.stringify(r, null, 2), {failed: '浏览器不让复制，请用「下载 JSON」', idle: '复制 JSON'}));
  const save = withIcon(append(tools, 'button', 'tiny-button', '下载 JSON'), 'download'); save.type = 'button'; save.id = 'professional-download-json';
  save.addEventListener('click', () => downloadJSON(r, 'xuanshu-ziwei-professional.json'));
  const tree = append(raw, 'div', 'jv-tree'); tree.dataset.noI18n = '';
  raw.addEventListener('toggle', () => {if (raw.open && !tree.childNodes.length) jvNode(tree, null, r, '$', 0, null, null);});
  (r.notes || []).forEach(x => note(result, x));
}
// The reference chart is entered the way it looks: the root fields, then the nine palaces in board order with a select
// per field. Only filled fields are sent and compared; JSON stays available for pasting. The result lays XuanShu's own
// chart for the same moment over the same board and marks every compared field as matching or not.
function findPalace(z, name) {return z.palaces.find(item => item.name === name) || z.palaces.find(item => item.is_ming);}
// Transformations listed in the palace panel. On the Zi Wei board each one is a button: pointing at it or focusing it
// brings out its curve and the two palaces it joins, and a click keeps it highlighted.
let flyPinned = null;
function flyHighlight(focus) {
  const board = document.getElementById('ziwei-board');
  if (!board) return;
  board.classList.toggle('fly-focus', Boolean(focus));
  board.querySelectorAll('.ziwei-lines path.fly').forEach(p => p.classList.toggle('is-hot', Boolean(focus) && p.dataset.key === focus.key));
  board.querySelectorAll('.palace').forEach(n => n.classList.toggle('fly-end', Boolean(focus) && [focus.from, focus.to].includes(n.id)));
}
function flyList(block, cls, label, items, interactive) {
  const line = append(block, 'p', cls);
  if (!interactive || !items.length) {line.textContent = label + (items.map(x => x.text).join('；') || '—'); return line;}
  line.append(label);
  const list = append(line, 'span', 'fly-list');
  items.forEach(x => {
    const focus = {key: x.key, from: 'palace-' + x.from, to: 'palace-' + x.to};
    const item = append(list, 'button', 'fly-item fly-tone-' + (HUA_CLASS[x.type] || 'lu'), x.text); item.type = 'button';
    item.dataset.key = x.key; item.setAttribute('aria-pressed', String(Boolean(flyPinned) && flyPinned.key === x.key));
    item.addEventListener('pointerenter', () => flyHighlight(focus));
    item.addEventListener('focus', () => flyHighlight(focus));
    item.addEventListener('pointerleave', () => flyHighlight(flyPinned));
    item.addEventListener('blur', () => flyHighlight(flyPinned));
    item.addEventListener('click', () => {
      flyPinned = flyPinned && flyPinned.key === x.key ? null : {...focus, palace: selectedPalace, mode: ziweiLayer.mode};
      block.querySelectorAll('.fly-item').forEach(b => b.setAttribute('aria-pressed', String(Boolean(flyPinned) && b.dataset.key === flyPinned.key)));
      flyHighlight(flyPinned || focus);
    });
  });
  return line;
}
function renderPalacePanel(parent, palace, layer, interactive = false) {
  const block = append(parent, 'div', 'palace-panel');
  append(block, 'h4', null, `${palace.name} · ${palace.stem}${palace.branch}`);
  const z = current && current.ziwei, index = currentPalaceIndex(palace);
  const at = name => z ? z.palaces.findIndex(p => p.name === name) : -1;
  if (layer) {
    append(block, 'p', 'layer-line', `${layer.label}：本宫为${LAYER_NAMES[layer.mode]}${layer.layerName(currentPalaceIndex(palace))}`);
    // When the layer's curves coincide with this palace's own, they are drawn once, under the palace's keys.
    const own = z && !layerFlying(z, palace, layer) && palace.name === z.palaces[layer.anchor].name;
    flyList(block, 'layer-line', `${LAYER_NAMES[layer.mode]}四化（${layer.stem}干）：`, layer.hua.map(t => ({text: `${t.star}${t.type}→${t.target_palace}`,
      key: (own ? 'out|' : 'layer|') + t.star + t.type, from: layer.anchor, to: at(t.target_palace), type: t.type})), interactive);
    const flow = (layer.flow || []).filter(f => f.index === index).map(f => f.name);
    if (layer.flow) append(block, 'p', 'layer-line', `${LAYER_NAMES[layer.mode]}流曜：` + (flow.join('、') || '—'));
    if (layer.twelve) append(block, 'p', 'layer-line', `流年岁前：${layer.twelve[index][0]}；流年将前：${layer.twelve[index][1]}`);
  }
  append(block, 'p', null, '主星：' + (palace.main_stars.map(star => withBrightness(palace, star)).join('、') || '空宫（未安十四主星）'));
  append(block, 'p', null, '辅星：' + (palace.auxiliary_stars.map(star => withBrightness(palace, star)).join('、') || '—'));
  append(block, 'p', null, '生年四化：' + (palace.birth_year_transformations.map(t => `${t.star}${t.type}`).join('、') || '此宫无生年四化标记'));
  flyList(block, 'fly-out', '宫干飞化：', palace.palace_flying_transformations.map(t => ({text: `${t.star}${t.type}→${t.target_palace}${t.self_transform ? '（自化）' : ''}`,
    key: 'out|' + t.star + t.type, from: index, to: at(t.target_palace), type: t.type})), interactive);
  // The reverse view: which other palaces' stems transform a star sitting here.
  const incoming = z ? z.palaces.filter(p => p.name !== palace.name).flatMap(p => p.palace_flying_transformations
    .filter(t => t.target_palace === palace.name).map(t => ({text: `${p.name}（${p.stem}干）${t.star}${t.type}`,
      key: `in|${p.name}|${t.star}${t.type}`, from: z.palaces.indexOf(p), to: index, type: t.type}))) : [];
  if (incoming.length) flyList(block, 'fly-in', '飞入本宫：', incoming, interactive);
  else append(block, 'p', 'fly-in', '飞入本宫：').append('无其他宫位的宫干四化飞入');
  if (palace.three_harmonies_and_opposite) {
    const link = palace.three_harmonies_and_opposite;
    append(block, 'p', null, '三方四正：' + link.trine.map(x => `${x.palace}·${x.branch}`).join('、') + '；对宫 ' + link.opposite.palace + '·' + link.opposite.branch);
  }
  // 《紫微斗数全书》 notes for the stars here (static/feature/starnotes.js), fetched once per chart and palace.
  loadStarNotes(append(block, 'div', 'sn-box'), palace.name);
}
const LAYER_NAMES = {decade: '大限', small_limit: '小限', year: '流年', month: '流月', day: '流日'};
// Layer transformations get an outlined badge with a 限 / 年 prefix, so they are
// told apart from birth-year ones by shape and text, not by colour alone.
function currentPalaceIndex(palace) {return current && current.ziwei ? current.ziwei.palaces.indexOf(palace) : -1;}
function huaBadge(parent, type, layer) {
  // The layer's one-character mark (年, 限) is drawn apart from the glyph: English shows the outlined glyph alone, and
  // the glyph translates by itself (权 is 権 in Japanese).
  const badge = append(parent, 'span', 'hua hua-' + (HUA_CLASS[type] || 'lu') + (layer ? ' layer' : ''));
  if (layer) append(badge, 'span', 'hua-layer-mark', LAYER_NAMES[layer].slice(-1));
  badge.append(type.replace('化', ''));
  tip(badge, (layer ? LAYER_NAMES[layer] : '生年') + type);
  return badge;
}
// Star brightness 庙旺得利平不陷 after the star name. The level is drawn by CSS from data-level, so each
// language shows its own short form (平 alone already means a day officer elsewhere in the interface).
const BRIGHT_LEVELS = '庙旺得利平不陷';
const BRIGHT_CLASS = Object.fromEntries([...BRIGHT_LEVELS].map((level, i) => [level, ['miao', 'wang', 'de', 'li', 'ping', 'bu', 'xian'][i]]));
function brightMark(parent, level) {
  if (!BRIGHT_CLASS[level]) return null;
  const mark = append(parent, 'span', 'bright bright-' + BRIGHT_CLASS[level]);
  mark.dataset.level = level; tip(mark, '亮度：' + level);
  return mark;
}
function withBrightness(palace, star) {
  const level = (palace.star_brightness || {})[star];
  return level ? `${star}（${level}）` : star;
}
// Grid cell (row, column) of each palace index on the traditional 4×4 board.
const ZIWEI_CELLS = {5:[1,1], 6:[1,2], 7:[1,3], 8:[1,4], 4:[2,1], 9:[2,4], 3:[3,1], 10:[3,4], 2:[4,1], 1:[4,2], 0:[4,3], 11:[4,4]};
function ziweiLines(board, z, selected, live) {
  const link = selected && selected.three_harmonies_and_opposite;
  if (!link) return;
  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('class', 'ziwei-lines'); svg.setAttribute('viewBox', '0 0 400 400');
  svg.setAttribute('preserveAspectRatio', 'none'); svg.setAttribute('aria-hidden', 'true');
  const centre = name => {
    const index = z.palaces.findIndex(p => p.name === name);
    const cell = ZIWEI_CELLS[index];
    return cell ? [(cell[1] - .5) * 100, (cell[0] - .5) * 100] : null;
  };
  const from = centre(selected.name);
  const targets = [...link.trine.map(x => [x.palace, 'trine']), [link.opposite.palace, 'opposite']];
  const points = [from, ...link.trine.map(x => centre(x.palace))];
  const line = (a, b, cls) => {
    if (!a || !b) return;
    const el = document.createElementNS(svgNS, 'line');
    el.setAttribute('x1', a[0]); el.setAttribute('y1', a[1]); el.setAttribute('x2', b[0]); el.setAttribute('y2', b[1]);
    if (cls) el.setAttribute('class', cls);
    svg.append(el);
  };
  // The three harmonies form a triangle; the opposite palace gets its own line.
  line(points[0], points[1]); line(points[1], points[2]); line(points[2], points[0]);
  targets.filter(x => x[1] === 'opposite').forEach(x => line(from, centre(x[0]), 'opposite'));
  // Stem transformations fly to the palaces holding those stars. Each curve bows towards the middle of the
  // board, so it shows between the cells, and ends at the edge of the target cell.
  const curve = (startName, t, i, kind) => {
    const layer = kind === 'layer';
    const start = centre(startName), to = centre(t.target_palace);
    if (!start || !to || t.target_palace === startName) return;  // a transformation in its own palace stays a badge
    const mid = [(start[0] + to[0]) / 2, (start[1] + to[1]) / 2];
    const pull = [200 - mid[0], 200 - mid[1]];
    const length = Math.hypot(pull[0], pull[1]) || 1;
    const spread = (i - 1.5) * 9 + (layer ? 4.5 : 0);  // curves to one palace stay apart
    const control = [mid[0] + pull[0] * .7 - pull[1] / length * spread, mid[1] + pull[1] * .7 + pull[0] / length * spread];
    const edge = (point, toward) => {
      const d = [toward[0] - point[0], toward[1] - point[1]], scale = 44 / (Math.max(Math.abs(d[0]), Math.abs(d[1])) || 1);
      return [point[0] + d[0] * scale, point[1] + d[1] * scale];
    };
    const a = edge(start, control), b = edge(to, control);
    const path = document.createElementNS(svgNS, 'path');
    path.setAttribute('d', `M${a[0]} ${a[1]} Q${control[0]} ${control[1]} ${b[0]} ${b[1]}`);
    path.setAttribute('class', 'fly fly-' + (HUA_CLASS[t.type] || 'lu') + (kind === 'out' ? '' : ' ' + kind));
    path.dataset.key = kind === 'in' ? `in|${startName}|${t.star}${t.type}` : `${kind}|${t.star}${t.type}`;
    svg.append(path);
  };
  if (showFlying) {
    selected.palace_flying_transformations.forEach((t, i) => curve(selected.name, t, i, 'out'));
    // On a time layer, that layer's four transformations start from the layer's Life palace, dotted.
    if (layerFlying(z, selected, live)) live.hua.forEach((t, i) => curve(z.palaces[live.anchor].name, t, i, 'layer'));
    // Transformations flying in from other palaces stay hidden until their entry in the palace panel is pointed at.
    z.palaces.filter(p => p.name !== selected.name).forEach(p => p.palace_flying_transformations
      .filter(t => t.target_palace === selected.name).forEach((t, i) => curve(p.name, t, i, 'in')));
  }
  board.prepend(svg);
}
// Stars that carry more than one transformation across the birth year and the layers in force that moment: the
// decade inside a year, and the decade, year and month above a month or a day. Only the combination is listed.
function huaOverlaps(z, live) {
  const stemHua = stem => (z.palaces.find(p => p.stem === stem) || {palace_flying_transformations: []}).palace_flying_transformations;
  const sets = [['生年', z.birth_year_transformations]];
  if (live.mode === 'decade') sets.push(['大限', live.hua]);
  else if (live.mode === 'year') {
    // The decade needs the birth hour; with the hour unknown it is left out, as the decade layer itself is.
    if (live.currentDecade && !currentHourUnknown) sets.push(['大限', stemHua(live.currentDecade.stem)]);
    sets.push(['流年', live.hua]);
  } else if (live.horoscope && live.horoscope.layers) {
    const order = ['decade', 'year', 'month', 'day'];
    order.slice(0, order.indexOf(live.mode) + 1).forEach(key => {
      const item = live.horoscope.layers[key];
      if (item && item.available) sets.push([LAYER_NAMES[key], item.transformations]);
    });
  }
  const byStar = new Map();
  sets.forEach(([label, list]) => list.forEach(t => {
    if (!byStar.has(t.star)) byStar.set(t.star, []);
    byStar.get(t.star).push(label + t.type);
  }));
  return [...byStar].filter(([, list]) => list.length > 1).map(([star, list]) => ({star, list}));
}
// The layer's own curves, unless they would repeat the selected palace's: the layer Life palace with the layer stem.
function layerFlying(z, selected, live) {
  if (!showFlying || !live || !live.hua.length) return false;
  return !(selected.name === z.palaces[live.anchor].name && selected.stem === live.stem);
}
// Arrow keys move the selection to the palace in that direction; across the empty middle they reach the far side.
const ZIWEI_STEPS = {ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1]};
function ziweiNeighbour(index, key) {
  const step = ZIWEI_STEPS[key];
  if (!step) return null;
  let [row, col] = ZIWEI_CELLS[index];
  for (;;) {
    row += step[0]; col += step[1];
    if (row < 1 || row > 4 || col < 1 || col > 4) return null;
    const found = Object.keys(ZIWEI_CELLS).find(k => ZIWEI_CELLS[k][0] === row && ZIWEI_CELLS[k][1] === col);
    if (found !== undefined) return Number(found);
  }
}
// Badge text in the palace a transformation flies into; a self-transformation stays in its own palace.
const FLY_MARKS = {'化禄': ['禄入', '自化禄'], '化权': ['权入', '自化权'], '化科': ['科入', '自化科'], '化忌': ['忌入', '自化忌']};
let showFlying = true;
// Today's lunar year, asked again once the device's date has moved on. A failed lookup is not retried in a loop, but
// is once the date or the access token has changed (a 401 before the token was entered).
let todayLunarYear = null, todayLunarPending = false, todayLunarFor = '', todayLunarFailed = '';
function ensureTodayLunarYear() {
  const day = localToday(), attempt = day + '|' + $('#api_token').value;
  if ((todayLunarYear !== null && todayLunarFor === day) || todayLunarPending || todayLunarFailed === attempt) return;
  todayLunarPending = true;
  postJSON('/api/calendar', {start_date: day, days: 1}).then(data => {todayLunarYear = data.days[0].lunar.year; todayLunarFor = day; todayLunarFailed = '';})
    .catch(() => {todayLunarFailed = attempt;})  // keep the last year known, or the estimate below
    .finally(() => {
      // Redraw only once nothing is pending, so a tool waiting for the year (annual, timeline) can run itself.
      todayLunarPending = false;
      if ((active === 'ziwei' && ziweiLayer.mode === 'year' && ziweiLayer.year === null) || (active === 'calendar' && lunarInverseDraft && lunarInverseDraft.guessed)
        || (active === 'annual' && annualDraft === null) || (active === 'timeline' && timelineDraft.start_lunar_year === null)) render();
    });
}
function defaultLunarYear() {
  if (todayLunarYear !== null) return todayLunarYear;
  const today = new Date();  // estimate until the engine answers: New Year falls between 21 January and 20 February
  return today.getFullYear() - (today.getMonth() === 0 || (today.getMonth() === 1 && today.getDate() < 20) ? 1 : 0);
}
// Everything a layer needs comes from the natal chart itself: palace i sits on
// branch i, every heavenly stem owns at least one palace (五虎遁), and that
// palace's flying transformations are the stem's 四化 with their positions.
// 流曜 of the decade and year layers from the layer's stem and branch, with the tables app/ziwei_horoscope.py uses
// (the browser smoke test compares the two); the month and day layers take theirs from the server.
function ziweiLayerInfo(z) {
  const mode = ziweiLayer.mode;
  if (mode === 'natal') return null;
  const mingIndex = z.palaces.findIndex(p => p.is_ming);
  const names = Array.from({length: 12}, (_, k) => z.palaces[(mingIndex - k + 12) % 12].name);
  const birthYear = z.lunar_date && z.lunar_date.year;
  const year = Math.min(2099, Math.max(1901, ziweiLayer.year || defaultLunarYear()));
  const age = birthYear ? year - birthYear + 1 : null;
  const decades = z.palaces.filter(p => p.decade).sort((a, b) => a.decade.start_age - b.decade.start_age);
  const currentDecade = age ? decades.find(p => age >= p.decade.start_age && age <= p.decade.end_age) || null : null;
  const smallLimit = age ? z.palaces.find(p => (p.small_limit_nominal_ages || []).includes(age)) || null : null;
  let anchor, stem, label, flow, twelve = null;
  if (mode === 'month' || mode === 'day') {
    if (currentHourUnknown) return {mode, unavailable: '流月、流日按出生时辰定斗君；时辰不详时无法确定。'};
    const h = ziweiHoroscope();
    if (h.error) return {mode, unavailable: '运限计算失败：' + h.error};
    if (h.pending) return {mode, pending: true, unavailable: '正在计算运限…', horoscope: h.stale || null};
    const item = h.layers[mode];
    if (!item.available) return {mode, horoscope: h, unavailable: item.reason};
    const at = BRANCH_ORDER.indexOf(item.ming_branch);
    const stemOwner = z.palaces.find(p => p.stem === item.stem);
    const marks = ['decade', 'year'].concat(mode === 'day' ? ['month'] : []).filter(key => h.layers[key].available)
      .map(key => ({index: BRANCH_ORDER.indexOf(h.layers[key].ming_branch), text: LAYER_NAMES[key]}));
    return {mode, anchor: at, stem: item.stem, label: item.label, horoscope: h, marks, age: h.nominal_age,
      flow: item.stars.map(f => ({name: f.name, index: BRANCH_ORDER.indexOf(f.branch)})),
      hua: stemOwner ? stemOwner.palace_flying_transformations : [], layerName: index => names[(at - index + 12) % 12]};
  }
  if (mode === 'decade') {
    if (currentHourUnknown) return {mode, unavailable: '大限从命宫起，需要出生时辰；时辰不详时无法确定。'};
    if (!decades.length) return {mode, unavailable: '大限需要性别来定顺行或逆行，请在出生资料里选择性别后重新生成命盘。'};
    const start = ziweiLayer.decade !== null ? ziweiLayer.decade : (currentDecade || decades[0]).decade.start_age;
    const palace = decades.find(p => p.decade.start_age === start) || decades[0];
    anchor = z.palaces.indexOf(palace); stem = palace.stem; flow = flowStars(palace.stem, palace.branch, 'decade');
    label = `大限 ${palace.decade.start_age}–${palace.decade.end_age} 岁 · ${palace.stem}${palace.branch}`;
  } else {
    stem = STEM_ORDER[((year - 4) % 10 + 10) % 10];
    const branch = BRANCH_ORDER[((year - 4) % 12 + 12) % 12];
    anchor = BRANCH_ORDER.indexOf(branch); flow = flowStars(stem, branch, 'year'); twelve = yearTwelve(branch);
    label = `${year} ${stem}${branch}年` + (age && age > 0 ? ` · 虚岁 ${age}` : '');
  }
  const stemPalace = z.palaces.find(p => p.stem === stem);
  return {mode, anchor, stem, label, year, age, decades, currentDecade, smallLimit, flow, twelve,
    hua: stemPalace ? stemPalace.palace_flying_transformations : [],
    layerName: index => names[(anchor - index + 12) % 12]};
}
function ziweiHoroscope() {
  const request = {birth: currentInput, target_date: ziweiLayer.date || localToday(), hour_unknown: currentHourUnknown};
  const key = JSON.stringify(request);
  if (horoscopeKey !== key) {
    horoscopeKey = key; horoscopeError = '';
    postJSON('/api/ziwei-horoscope', request)
      .then(data => {
        if (horoscopeKey !== key) return;
        horoscopeResult = data; horoscopeResultKey = key;
        // The highlighted palace follows the new layer's 命宫 once it is known.
        const item = data.layers[ziweiLayer.mode];
        if (item && item.available && current) selectedPalace = current.ziwei.palaces[BRANCH_ORDER.indexOf(item.ming_branch)].name;
      })
      .catch(err => {if (horoscopeKey === key) horoscopeError = err.message;})
      .finally(() => {if (horoscopeKey === key && active === 'ziwei') render();});
  }
  if (horoscopeError) return {error: horoscopeError};
  return horoscopeResultKey === key ? horoscopeResult : {pending: true, stale: horoscopeResult};
}
// Every layer in force on the chosen date, one line each: where its 命宫 sits and its stem's 四化.
function renderHoroscopeStack(h) {
  const stack = append(result, 'div', 'layer-stack'); stack.id = 'ziwei-layer-stack';
  append(stack, 'h4', null, '这一天的运限');
  ['decade', 'small_limit', 'year', 'month', 'day'].forEach(key => {
    const item = h.layers[key];
    const row = append(stack, 'div', 'layer-stack-row' + (key === ziweiLayer.mode ? ' active' : ''));
    append(row, 'b', null, LAYER_NAMES[key]);
    if (!item.available) {append(row, 'span', 'muted', item.reason); return;}
    if (item.ming_natal_palace) texts(append(row, 'span'), '命宫在', ' ' + item.ming_branch, ' · ', '本命', ' ' + item.ming_natal_palace);
    else texts(append(row, 'span'), '命宫在', ' ' + item.ming_branch);
    const hua = append(row, 'span', 'layer-stack-hua');
    hua.append(item.stem + '：');
    item.transformations.forEach(t => {const s = append(hua, 'span'); s.append(t.star); huaBadge(s, t.type, key);});
  });
}
// Every layer in force, side by side: what each layer calls each palace and which of its 四化 land there.
// Month and day layers come from the horoscope engine; the decade and year layers from the chart itself.
function layerColumns(z, live) {
  const ming = z.palaces.findIndex(p => p.is_ming);
  const names = Array.from({length: 12}, (_, k) => z.palaces[(ming - k + 12) % 12].name);
  const hua = stem => {
    const owner = z.palaces.find(p => p.stem === stem);  // a stem's 四化 do not depend on which palace carries it
    return owner ? owner.palace_flying_transformations.map(t => ({type: t.type, star: t.star, index: BRANCH_ORDER.indexOf(t.target_branch)})) : [];
  };
  const layer = (key, anchor, stem) => ({key, label: LAYER_NAMES[key], anchor, name: index => names[(anchor - index + 12) % 12], hua: hua(stem)});
  const columns = [{key: 'natal', label: '本命', anchor: ming, name: index => z.palaces[index].name,
    hua: z.palaces.flatMap((p, index) => p.birth_year_transformations.map(t => ({type: t.type, star: t.star, index})))}];
  if (live.horoscope) {
    ['decade', 'small_limit', 'year', 'month', 'day'].forEach(key => {
      const item = live.horoscope.layers[key];
      if (item && item.available) columns.push(layer(key, BRANCH_ORDER.indexOf(item.ming_branch), item.stem));
    });
  } else if (live.mode === 'decade') {
    columns.push(layer('decade', live.anchor, live.stem));
  } else {
    if (live.currentDecade) columns.push(layer('decade', z.palaces.indexOf(live.currentDecade), live.currentDecade.stem));
    if (live.smallLimit) columns.push(layer('small_limit', z.palaces.indexOf(live.smallLimit), live.smallLimit.stem));
    columns.push(layer('year', live.anchor, live.stem));
  }
  return columns;
}
function renderLayerTable(z, live) {
  // Palace names and star positions move with the hour, so the table needs a known birth hour.
  if (currentHourUnknown) {append(result, 'p', 'field-help', '时辰不详时，各宫名称和星曜位置会随时辰变化，不列各层宫位对照表。'); return;}
  const columns = layerColumns(z, live);
  const ming = z.palaces.findIndex(p => p.is_ming);
  const rows = Array.from({length: 12}, (_, k) => (ming - k + 12) % 12);  // natal order from 命宫
  const box = append(result, 'details', 'layer-table-box'); box.id = 'ziwei-layer-table';
  const summary = append(box, 'summary');
  append(summary, 'b', null, '各层宫位对照表'); append(summary, 'span', 'muted', live.label);
  append(box, 'p', 'field-help', '每一行是盘上的同一个宫位：各列写它在这一层叫什么宫，以及这一层的四化有哪几颗落在这里；高亮的格子是各层的命宫。点行首的干支，盘上就选中那一宫。');
  const table = append(append(box, 'div', 'table-wrap'), 'table', 'data-table layer-table');
  const head = append(append(table, 'thead'), 'tr');
  append(head, 'th', null, '宫干支').scope = 'col';
  columns.forEach(c => {append(head, 'th', c.key === live.mode ? 'active' : null, c.label).scope = 'col';});
  const body = append(table, 'tbody');
  const cellHua = (c, index) => c.hua.filter(t => t.index === index);
  rows.forEach(index => {
    const p = z.palaces[index], chosen = p.name === selectedPalace;
    const tr = append(body, 'tr', chosen ? 'selected' : null);
    const th = append(tr, 'th'); th.scope = 'row';
    const pick = append(th, 'button', 'layer-table-pick', p.stem + p.branch); pick.type = 'button'; pick.id = 'layer-table-pick-' + index;
    pick.setAttribute('aria-pressed', String(chosen)); tip(pick, p.name);
    pick.addEventListener('click', () => {selectedPalace = p.name; render();});
    columns.forEach(c => {
      const td = append(tr, 'td', [c.anchor === index ? 'layer-ming' : '', c.key === live.mode ? 'active' : ''].join(' ').trim() || null);
      append(td, 'span', 'layer-table-name', c.name(index).replace(/宫$/, ''));
      cellHua(c, index).forEach(t => {
        const item = append(td, 'span', 'layer-table-hua'); item.append(t.star);
        const badge = append(item, 'span', 'hua hua-' + (HUA_CLASS[t.type] || 'lu') + (c.key === 'natal' ? '' : ' layer'), t.type.replace('化', ''));
        tip(badge, (c.key === 'natal' ? '生年' : c.label) + t.type);
      });
    });
  });
  // Tab-separated, so it pastes into a spreadsheet as a table, in the interface language.
  const copy = append(box, 'button', 'tiny-button', '复制表格'); copy.type = 'button'; copy.id = 'ziwei-layer-table-copy';
  copy.addEventListener('click', async () => {
    const T = text => typeof translateText === 'function' ? translateText(text) : text;
    const lines = [['宫干支'].concat(columns.map(c => c.label))].concat(rows.map(index => [z.palaces[index].stem + z.palaces[index].branch]
      .concat(columns.map(c => [c.name(index)].concat(cellHua(c, index).map(t => t.star + t.type)).join(' ')))));
    const tsv = lines.map(cells => cells.map(T).join('\t')).join('\n');
    copy.textContent = await copyToClipboard(tsv) ? '已复制表格' : '复制失败，请手动选中表格';
  });
}
function setZiweiLayer(z, change) {
  Object.assign(ziweiLayer, change);
  const info = ziweiLayerInfo(z);
  // The highlighted palace follows the layer's own 命宫, so the 三方四正 lines move with it.
  const anchor = info && !info.unavailable ? z.palaces[info.anchor] : z.palaces.find(p => p.is_ming);
  if (anchor) selectedPalace = anchor.name;
  render();
}
function renderZiweiLayerBar(z, layer) {
  const bar = append(result, 'div', 'layer-bar');
  const modes = append(bar, 'div', 'layer-modes');
  modes.setAttribute('role', 'group'); modes.setAttribute('aria-label', '运限层');
  [['natal', '本命'], ['decade', '大限'], ['year', '流年'], ['month', '流月'], ['day', '流日']].forEach(([mode, text]) => {
    const button = append(modes, 'button', 'layer-btn' + (ziweiLayer.mode === mode ? ' active' : ''), text);
    button.type = 'button'; button.id = 'ziwei-layer-' + mode;
    button.setAttribute('aria-pressed', String(ziweiLayer.mode === mode));
    button.addEventListener('click', () => setZiweiLayer(z, {mode}));
  });
  if (!layer) {append(bar, 'small', 'layer-hint', '切到大限、流年、流月或流日，宫名、四化和三方四正会按那一层重新标注。'); return;}
  if (layer.mode === 'month' || layer.mode === 'day') {renderDateLayerStep(bar, z, layer); return;}
  if (layer.unavailable) {append(bar, 'small', 'layer-hint', layer.unavailable); return;}
  const step = append(bar, 'div', 'layer-step');
  const move = delta => {
    if (layer.mode === 'decade') {
      const list = layer.decades;
      const index = list.indexOf(z.palaces[layer.anchor]);
      const next = list[Math.min(list.length - 1, Math.max(0, index + delta))];
      setZiweiLayer(z, {decade: next.decade.start_age});
    } else setZiweiLayer(z, {year: Math.min(2099, Math.max(1901, layer.year + delta))});
  };
  const prev = append(step, 'button', 'tiny-button layer-arrow'); prev.append(icon('chevron-left')); prev.type = 'button'; prev.id = 'ziwei-layer-prev';
  prev.setAttribute('aria-label', layer.mode === 'decade' ? '上一个大限' : '上一年');
  prev.disabled = layer.mode === 'decade' ? layer.decades.indexOf(z.palaces[layer.anchor]) <= 0 : layer.year <= 1901;
  prev.addEventListener('click', () => move(-1));
  append(step, 'b', 'layer-label', layer.label);
  const next = append(step, 'button', 'tiny-button layer-arrow'); next.append(icon('chevron-right')); next.type = 'button'; next.id = 'ziwei-layer-next';
  next.setAttribute('aria-label', layer.mode === 'decade' ? '下一个大限' : '下一年');
  next.disabled = layer.mode === 'decade' ? layer.decades.indexOf(z.palaces[layer.anchor]) >= layer.decades.length - 1 : layer.year >= 2099;
  next.addEventListener('click', () => move(1));
  const now = append(step, 'button', 'tiny-button', layer.mode === 'decade' ? '当前大限' : '今年'); now.type = 'button'; now.id = 'ziwei-layer-now';
  now.addEventListener('click', () => setZiweiLayer(z, layer.mode === 'decade' ? {decade: null, year: null} : {year: null}));
}
// 流月 / 流日: pick any date, step by the engine's month segments or by one day.
function renderDateLayerStep(bar, z, layer) {
  const step = append(bar, 'div', 'layer-step');
  const nav = layer.horoscope ? layer.horoscope.navigation : null;
  const month = layer.mode === 'month';
  const target = (month ? ['previous_month', 'next_month'] : ['previous_day', 'next_day']).map(key => nav && nav[key]);
  const birthDay = currentInput.birth_datetime.slice(0, 10);
  const prev = append(step, 'button', 'tiny-button layer-arrow'); prev.append(icon('chevron-left')); prev.type = 'button'; prev.id = 'ziwei-layer-prev';
  prev.setAttribute('aria-label', month ? '上一个流月' : '前一天');
  prev.disabled = !target[0] || target[0] < birthDay;
  prev.addEventListener('click', () => setZiweiLayer(z, {date: target[0]}));
  const picker = append(step, 'input', 'layer-date'); picker.type = 'date'; picker.id = 'ziwei-layer-date';
  picker.setAttribute('aria-label', month ? '流月日期' : '流日日期');
  picker.min = birthDay > '1901-02-19' ? birthDay : '1901-02-19'; picker.max = '2099-12-31';
  picker.value = ziweiLayer.date || localToday();
  picker.addEventListener('change', () => {if (picker.value) setZiweiLayer(z, {date: picker.value});});
  const next = append(step, 'button', 'tiny-button layer-arrow'); next.append(icon('chevron-right')); next.type = 'button'; next.id = 'ziwei-layer-next';
  next.setAttribute('aria-label', month ? '下一个流月' : '后一天');
  next.disabled = !target[1];
  next.addEventListener('click', () => setZiweiLayer(z, {date: target[1]}));
  const now = append(step, 'button', 'tiny-button', month ? '本月' : '今天'); now.type = 'button'; now.id = 'ziwei-layer-now';
  now.addEventListener('click', () => setZiweiLayer(z, {date: null}));
  if (layer.unavailable) append(bar, 'small', 'layer-hint', layer.unavailable);
  else append(bar, 'b', 'layer-label', layer.label);
}
// One palace's contents, drawn in its board cell and again, for the selected palace, under the compact phone board.
// Stars carrying a transformation are marked, so the compact cell can keep them while it leaves the other minor stars out.
function palaceContent(node, p, index, {z, live, stacked, selected}) {
  const head = append(node, 'div', 'palace-head');
  append(head, 'b', null, p.name.replace('宫', '')); append(head, 'span', 'palace-ganzhi', p.stem + p.branch);
  if (live) {
    const tag = append(node, 'div', 'palace-layer');
    // A narrow palace breaks the tag after its dot (Annual· / Siblings), not inside a word.
    append(tag, 'span', null, LAYER_NAMES[live.mode]); tag.append('·', document.createElement('wbr')); append(tag, 'span', null, live.layerName(index).replace('宫', ''));
  }
  const holders = {};
  const birthHua = star => p.birth_year_transformations.filter(t => t.star === star).forEach(t => {
    huaBadge(holders[star], t.type); holders[star].classList.add('has-hua');
  });
  const layerHua = star => {
    if (!live) return;
    live.hua.filter(t => t.star === star).forEach(t => {huaBadge(holders[star], t.type, live.mode); holders[star].classList.add('has-hua');});
    if (stacked.has(star)) {holders[star].classList.add('hua-stack'); tip(holders[star], '四化叠加：' + stacked.get(star).join('、'));}
  };
  const stars = append(node, 'div', 'star-primary');
  if (!p.main_stars.length) append(stars, 'span', 'star', '—');
  const bright = p.star_brightness || {};
  p.main_stars.forEach(star => {
    holders[star] = append(stars, 'span', 'star', star);
    brightMark(holders[star], bright[star]);
    birthHua(star);
    layerHua(star);
  });
  const aux = append(node, 'div', 'star-secondary');
  p.auxiliary_stars.forEach((star, i) => {
    if (i) append(aux, 'span', 'star-sep', ' · ');
    holders[star] = append(aux, 'span', 'star', star);
    brightMark(holders[star], bright[star]);
    birthHua(star);
    layerHua(star);
  });
  // The layer's own 流曜, outlined like its 四化: 禄 and the 羊陀 pair get their own colours.
  const flow = live && live.flow ? live.flow.filter(f => f.index === index) : [];
  if (flow.length) {
    const line = append(node, 'div', 'star-flow');
    flow.forEach(f => append(line, 'span', 'flow-star' + (/[禄]$/.test(f.name) ? ' flow-lu' : /[羊陀]$/.test(f.name) ? ' flow-sha' : ''), f.name));
  }
  const cycles = p.natal_cycles || {};
  // On the 流年 layer that year's 岁前 takes the place of the natal one.
  const suiqian = live && live.twelve ? live.twelve[index][0] : cycles.natal_suiqian;
  // 长生 and 博士 need a gender; 岁前 follows the year branch alone, so it shows either way.
  const gendered = [cycles.changsheng, cycles.boshi].filter(Boolean);
  if (gendered.length || suiqian) {
    // Each name is its own text, so a one-character stage (养, 死) translates as a word.
    const line = append(node, 'div', 'palace-cycles');
    const names = gendered.map(name => [name, null]).concat(suiqian ? [[suiqian, live && live.twelve ? 'layer-cycle' : null]] : []);
    names.forEach(([name, cls], i) => {if (i) line.append(' · '); append(line, 'span', cls, name);});
  }
  const foot = append(node, 'div', 'palace-foot');
  const marks = append(foot, 'span');
  if (p.is_ming) append(marks, 'span', 'palace-mark', '命');
  if (p.is_shen) append(marks, 'span', 'palace-mark shen-mark', '身');
  if (live && live.mode === 'year' && live.currentDecade === p) append(marks, 'span', 'palace-mark layer-mark', '大限');
  if (live && live.mode === 'year' && live.smallLimit === p) append(marks, 'span', 'palace-mark layer-mark', '小限');
  if (live && live.marks) live.marks.filter(m => m.index === index).forEach(m => append(marks, 'span', 'palace-mark layer-mark', m.text));
  if (showFlying) selected.palace_flying_transformations.filter(t => t.target_palace === p.name).forEach(t => {
    const mark = elt('span', 'palace-mark fly-mark fly-' + (HUA_CLASS[t.type] || 'lu'), FLY_MARKS[t.type][t.self_transform ? 1 : 0]);
    tip(mark, `${selected.name}：${t.star}${t.type}→${p.name}${t.self_transform ? '（自化）' : ''}`);
    marks.append(mark);
  });
  if (p.decade) append(foot, 'span', 'decade', `${p.decade.start_age}–${p.decade.end_age}岁`);
  return node;
}
// The full board on a phone, chosen with the button above the compact one; it lasts until pressed again.
let ziweiFullBoard = false;
function renderZiwei(z) {
  title(result, '紫微十二宫', '点击宫位：高亮三方四正并查看宫干飞化；上方切换本命、大限、流年、流月、流日');
  meta(result, [`命宫 ${z.ming_palace}`, `身宫 ${z.shen_palace}`, z.five_elements_bureau, `命主 ${z.ming_master}`, `身主 ${z.shen_master}`, z.transformation_school]);
  ensureTodayLunarYear();
  const layer = ziweiLayerInfo(z);
  renderZiweiLayerBar(z, layer);
  if (layer && layer.horoscope && !layer.pending) renderHoroscopeStack(layer.horoscope);
  const live = layer && !layer.unavailable ? layer : null;
  const stacked = new Map(live ? huaOverlaps(z, live).map(o => [o.star, o.list]) : []);
  const selected = findPalace(z, selectedPalace);
  const related = new Set();
  if (selected.three_harmonies_and_opposite) {
    selected.three_harmonies_and_opposite.trine.forEach(x => related.add(x.palace));
    related.add(selected.three_harmonies_and_opposite.opposite.palace);
  }
  // On a phone the board is compact (palace name, main stars and transformation badges, one tap per palace) and the
  // selected palace is drawn in full under it; the full board, swiped sideways, is one press away.
  const wrap = append(result, 'div', 'ziwei-wrap' + (ziweiFullBoard ? ' is-full' : ''));
  const view = append(wrap, 'div', 'ziwei-view');
  append(view, 'p', 'ziwei-compact-hint', '轻点宫位，下方显示该宫的全部星曜');
  const full = append(view, 'button', 'tiny-button ziwei-view-toggle', '完整宫盘（左右滑动）'); full.type = 'button'; full.id = 'ziwei-view-toggle';
  full.setAttribute('aria-pressed', String(ziweiFullBoard));
  full.addEventListener('click', () => {ziweiFullBoard = !ziweiFullBoard; render();});
  append(wrap, 'p', 'ziwei-scroll-hint', '← 左右滑动查看完整十二宫 →');
  const board = append(wrap, 'div', 'ziwei-board' + (live ? ' layered' : ''));
  board.id = 'ziwei-board';
  const cell = {z, live, stacked, selected};
  z.palaces.forEach((p, index) => {
    const node = append(board, 'button', 'palace palace-btn' + (p.is_ming ? ' ming' : '') + (p.is_shen ? ' shen' : '')
      + (selected.name === p.name ? ' selected' : '') + (related.has(p.name) ? ' sanfang' : '') + (live && index === live.anchor ? ' layer-anchor' : ''));
    node.type = 'button'; node.id = 'palace-' + index;
    node.style.gridRow = String(ZIWEI_CELLS[index][0]);
    node.style.gridColumn = String(ZIWEI_CELLS[index][1]);
    node.setAttribute('aria-label', `查看${p.name}飞化`);
    node.setAttribute('aria-pressed', String(selected.name === p.name));
    // One tab stop for the board: Tab reaches the selected palace and the arrow keys move between palaces.
    node.tabIndex = selected.name === p.name ? 0 : -1;
    node.setAttribute('aria-keyshortcuts', 'ArrowUp ArrowDown ArrowLeft ArrowRight');
    palaceContent(node, p, index, cell);
    if (p.small_limit_nominal_ages) tip(node, '小限虚岁：' + p.small_limit_nominal_ages.slice(0, 6).join('、') + '…');
    node.addEventListener('click', () => {selectedPalace = p.name; render();});
    node.addEventListener('keydown', event => {
      const next = ziweiNeighbour(index, event.key);
      if (next === null) return;
      event.preventDefault();
      selectedPalace = z.palaces[next].name; render();
      // On a narrow screen the board scrolls sideways: bring the new palace into view without jumping the page.
      const target = document.getElementById('palace-' + next);
      if (target) {target.focus({preventScroll: true}); target.scrollIntoView({block: 'nearest', inline: 'nearest'});}
    });
  });
  // The selected palace in full, shown only under the compact board: every star, the cycles, the ages and the marks.
  const zoom = append(wrap, 'section', 'ziwei-zoom' + (selected.is_ming ? ' ming' : ''));
  zoom.id = 'ziwei-zoom'; zoom.setAttribute('aria-label', '所选宫位');
  const selectedIndex = z.palaces.indexOf(selected);
  palaceContent(zoom, selected, selectedIndex, cell);
  if (selected.small_limit_nominal_ages) texts(append(zoom, 'p', 'ziwei-zoom-line'), '小限虚岁：', selected.small_limit_nominal_ages.slice(0, 6).join('、') + '…');
  const more = withIcon(append(zoom, 'button', 'tiny-button ziwei-zoom-more', '本宫飞化与古籍注解'), 'chevron-down'); more.type = 'button'; more.id = 'ziwei-zoom-more';
  more.addEventListener('click', () => {
    const head = result.querySelector('.palace-panel h4');
    if (!head) return;
    head.tabIndex = -1; head.focus({preventScroll: true});
    head.scrollIntoView({block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'});
  });
  ziweiLines(board, z, selected, live);
  const center = append(board, 'div', 'board-center see-through');
  taijiMark(center, 'center-symbol');
  append(center, 'div', 'center-title', '紫 微 斗 数');
  append(center, 'div', 'center-sub', z.year_pillar + ' · ' + z.five_elements_bureau);
  append(center, 'div', 'center-sub', `命主 ${z.ming_master} · 身主 ${z.shen_master}`);
  append(center, 'div', 'center-sub', `${z.star_counts.main} 主星 · ${z.star_counts.auxiliary} 辅星 · 生年四化`);
  if (live) append(center, 'div', 'center-layer', live.label + ' · ' + live.stem + '干四化');
  const legend = append(result, 'div', 'hua-legend');
  ['化禄', '化权', '化科', '化忌'].forEach(type => {const s = append(legend, 'span'); huaBadge(s, type); s.append(' ' + type);});
  if (live) {const s = append(legend, 'span'); huaBadge(s, '化禄', live.mode); s.append(' 描边：' + LAYER_NAMES[live.mode] + '四化');}
  const brightLegend = append(legend, 'span', 'bright-legend');
  brightMark(brightLegend, BRIGHT_LEVELS[0]); append(brightLegend, 'span', null, '亮度：庙旺得利平不陷，由强到弱');
  const tri = append(legend, 'span', 'legend-lines', '虚线：所选宫位的三方；实线：对宫');
  tri.style.marginLeft = 'auto';
  const fly = append(legend, 'button', 'filter-chip fly-toggle', '飞化连线'); fly.type = 'button'; fly.id = 'ziwei-fly-toggle';
  fly.setAttribute('aria-pressed', String(showFlying));
  tip(fly, '彩色曲线：所选宫位的宫干四化飞入哪一宫');
  if (layerFlying(z, selected, live)) append(legend, 'span', 'legend-lines', '点线：' + LAYER_NAMES[live.mode] + '四化飞入的宫位');
  fly.addEventListener('click', () => {showFlying = !showFlying; if (!showFlying) flyPinned = null; render();});
  if (live) {
    const line = append(result, 'p', 'hua-overlap');
    append(line, 'span', 'hua-overlap-label', '四化叠加：');
    const overlaps = huaOverlaps(z, live);
    if (!overlaps.length) line.append('生年与各层四化没有两项落在同一颗星');
    overlaps.forEach(o => {
      const item = append(line, 'span', 'hua-overlap-item');
      append(item, 'b', null, o.star); item.append('（' + o.list.join('、') + '）');
    });
  }
  // A highlight kept from a click lasts while the same palace and layer stay selected.
  if (flyPinned && (!showFlying || flyPinned.palace !== selected.name || flyPinned.mode !== ziweiLayer.mode)) flyPinned = null;
  renderPalacePanel(result, selected, live, showFlying);  // with the curves hidden the entries are plain text
  if (flyPinned && !result.querySelector('.fly-item[aria-pressed="true"]')) flyPinned = null;
  flyHighlight(flyPinned);
  if (live) renderLayerTable(z, live);
  if (live) note(result, '运限层按公开的传统规则标注：大限按五行局起运、阳男阴女顺行，四化取大限宫干；流年命宫取当年地支所在宫，四化取年干；小限按虚岁；流月按斗君（从流年命宫逆数到生月、再顺数到生时为正月）逐月顺行，四化取月干；流日从流月命宫起初一逐日顺行，四化取日干。各层按本层干支安魁钺昌曲禄羊陀马鸾喜十颗流曜（大限称运曜），流年另安年解，并以当年地支起岁前、将前十二神。不预测具体事件。');
  note(result, `部分排盘：现含 ${z.star_counts.main} 主星与 ${z.star_counts.auxiliary} 颗选定辅/杂曜、四组十二神（部分依性别）、主星与昌曲火铃羊陀的庙旺利陷、运限流曜及经度时制选择；不含全流派。所有展示均不等于命运预测。`);
}
// 宫干飞化 for the whole chart: each palace's stem and where its four transformations land, as a palace-per-row table
// or as a palace × palace matrix with 自化 on the diagonal. A palace picked in either shows its detail below.
let transformView = 'table';
function renderTransform(z) {
  title(result, '生年四化 / 宫干飞化', '《全书》系公开十干四化表 · 流派差异需核对');
  // Near the lunar new year an unknown hour can change the year stem itself, and with it every palace stem (五虎遁).
  if (currentHourUnknown && lunarYearOpen(current.bazi, z)) {
    append(result, 'p', 'field-help', '命盘时辰不详，出生当天又在农历年的交界：日子随时辰而定，生年天干可能不同，四化星、各宫宫干和宫干飞化都随时辰而变，暂不列出。');
    note(result, '四化是星曜的传统标识，不是新增星曜；宫干飞化仅列出四化星所在宫，尚未实施完整飞星断法。');
    return;
  }
  if (currentHourUnknown) append(result, 'p', 'field-help', '命盘时辰不详：四化星由生年天干决定，不随时辰变；但它们落在哪一宫、各宫的宫干和宫干飞化都按 12:00 占位时辰排出，会随时辰而变。');
  const cards = append(result, 'div', 'transform-grid');
  z.birth_year_transformations.forEach(item => {
    const box = append(cards, 'div', 'transform-card hua-card-' + (HUA_CLASS[item.type] || 'lu'));
    const type = append(box, 'div', 'transform-type'); huaBadge(type, item.type); type.append(' ' + item.type);
    append(box, 'div', 'transform-star', item.star);
    append(box, 'div', 'transform-palace', item.palace_name + ' · ' + item.palace);
  });
  const order = PALACE_NAMES.map(name => z.palaces.find(p => p.name === name)).filter(Boolean);
  const selected = findPalace(z, selectedPalace).name;
  append(result, 'h4', 'subheading', '十二宫宫干四化总表');
  const tags = append(result, 'div', 'meta-tags');
  append(tags, 'span', null, z.transformation_school);
  texts(append(tags, 'span'), '自化', ' ×', order.reduce((n, p) => n + p.palace_flying_transformations.filter(t => t.self_transform).length, 0));
  const views = append(result, 'div', 'layer-modes fh-views');
  views.setAttribute('role', 'group'); views.setAttribute('aria-label', '显示方式');
  [['table', '按宫列表'], ['matrix', '宫位矩阵']].forEach(([key, name]) => {
    const button = append(views, 'button', 'layer-btn' + (transformView === key ? ' active' : ''), name);
    button.type = 'button'; button.id = 'transform-view-' + key; button.setAttribute('aria-pressed', String(transformView === key));
    button.addEventListener('click', () => {transformView = key; render();});
  });
  const wrap = append(result, 'div', 'fh-wrap');
  const table = append(wrap, 'table', transformView === 'table' ? 'fh-table' : 'fh-matrix'); table.id = 'transform-' + transformView;
  append(table, 'caption', 'visually-hidden', '十二宫宫干四化总表');
  const head = append(append(table, 'thead'), 'tr');
  const corner = append(head, 'th', 'fh-corner', transformView === 'table' ? '宫干支' : '宫干 → 落宫'); corner.scope = 'col';
  // The row header picks the palace shown in the detail below.
  const rowHead = (tr, p, i) => {
    const th = append(tr, 'th', 'fh-palace'); th.scope = 'row';
    const pick = append(th, 'button', 'fh-pick'); pick.type = 'button'; pick.id = 'transform-pick-' + i;
    pick.setAttribute('aria-pressed', String(p.name === selected));
    append(pick, 'span', 'fh-palace-name', p.name);
    const gz = append(pick, 'span', 'fh-gz'); gz.dataset.noI18n = '';
    append(gz, 'span', stemClass(p.stem), p.stem); append(gz, 'span', branchClass(p.branch), p.branch);
    pick.addEventListener('click', () => {selectedPalace = p.name; render();});
  };
  const body = append(table, 'tbody');
  if (transformView === 'table') {
    // The badge's own title says 生年; these are palace-stem transformations, and the header already names the type.
    HUA_TYPES.forEach(type => {const th = append(head, 'th', 'fh-type fh-' + HUA_CLASS[type]); th.scope = 'col'; huaBadge(th, type).removeAttribute('data-tip'); th.append(' ' + type);});
    order.forEach((p, i) => {
      const tr = append(body, 'tr', p.name === selected ? 'is-focus' : null);
      rowHead(tr, p, i);
      HUA_TYPES.forEach(type => {
        const t = p.palace_flying_transformations.find(x => x.type === type), td = append(tr, 'td', 'fh-cell' + (t && t.self_transform ? ' is-self' : ''));
        if (!t) {td.textContent = '—'; return;}
        append(td, 'b', 'fh-star', t.star); append(td, 'span', 'fh-arrow', '→'); append(td, 'span', 'fh-target', t.target_palace || '—');
        if (t.self_transform) append(td, 'small', 'fh-self', '自化');
      });
    });
    append(result, 'p', 'field-help', '一行一宫，按命宫、兄弟宫……父母宫的顺序；每格是该宫宫干化出的星和它所在的宫。星就在本宫时标「自化」。点宫名在下方查看该宫详情。');
  } else {
    order.forEach(q => {
      const th = append(head, 'th', 'fh-col' + (q.name === selected ? ' is-focus' : '')); th.scope = 'col';
      append(th, 'span', 'fh-palace-name', q.name);
      const n = order.reduce((m, p) => m + p.palace_flying_transformations.filter(t => t.target_palace === q.name).length, 0);
      texts(append(th, 'small', 'fh-count'), '×', n);
    });
    order.forEach((p, i) => {
      const tr = append(body, 'tr', p.name === selected ? 'is-focus' : null);
      rowHead(tr, p, i);
      order.forEach(q => {
        const td = append(tr, 'td', (p === q ? 'is-diag' : '') + (q.name === selected ? ' is-focus-col' : ''));
        const here = p.palace_flying_transformations.filter(t => t.target_palace === q.name);
        here.forEach(t => {
          const line = append(td, 'span', 'fh-hua'); tip(huaBadge(line, t.type), `${p.name}（${p.stem}干）${t.star}${t.type}→${q.name}`);
          append(line, 'span', null, t.star);
        });
        if (p === q && here.length) append(td, 'span', 'visually-hidden', '自化');
      });
    });
    append(result, 'p', 'field-help', '一行是宫干所在的宫，一列是四化星所在的宫；对角线上的格子是自化。列头的 ×N 是落入该宫的宫干四化条数。所选宫位的行和列加框。');
  }
  append(result, 'h4', 'subheading', '十二宫宫干飞化查询');
  const row = append(result, 'div', 'inline-control');
  const label = append(row, 'label', null, '选择宫位');
  const picker = append(label, 'select', null);
  order.forEach(p => {const opt = append(picker, 'option', null, p.name + ' · ' + p.stem + p.branch); opt.value = p.name;});
  picker.value = selected;
  picker.addEventListener('change', () => {selectedPalace = picker.value; render();});
  const open = append(row, 'button', 'tiny-button', '在紫微盘上看飞化线'); open.type = 'button'; open.id = 'transform-to-ziwei';
  // The board opens with the flying lines on, whatever was chosen there before, and the keyboard lands on the palace.
  open.addEventListener('click', () => {
    selectedPalace = selected; showFlying = true; flyPinned = null;
    activateTab(tabs.find(t => t.dataset.tab === 'ziwei'));
    const node = $('#palace-' + z.palaces.findIndex(p => p.name === selected));
    if (node) node.focus();
    announce(calT('紫微盘已打开宫干飞化：') + calT(selected));
  });
  renderPalacePanel(result, findPalace(z, selectedPalace));
  note(result, '四化是星曜的传统标识，不是新增星曜；宫干飞化仅列出四化星所在宫，尚未实施完整飞星断法。');
}
// 透明的文化解释: what the chart shows, field by field, in two cards that open the pages with the full detail. With
// the hour unknown nothing that depends on it is stated as known: the pillars the day could change are marked, and
// the Zi Wei palaces, all placed from the hour, are left out.
function renderReading(reading) {
  title(result, '透明的文化解释', '计算字段 → 传统标签 → 适用范围');
  const b = current.bazi, z = current.ziwei, counts = chartElementCounts(b), unsettled = counts.unsettled;
  const grid = append(result, 'div', 'reading-grid');
  const card = (id, heading, tab, label, before) => {
    const box = append(grid, 'section', 'reading-card'); box.id = id;
    const head = append(box, 'div', 'reading-head'); append(head, 'h4', null, heading);
    const go = append(head, 'button', 'reading-go', label); go.type = 'button'; go.id = id + '-open';
    go.addEventListener('click', () => {if (before) before(); openTab(tab);});
    return box;
  };
  // Keyboard focus goes to the tab of the page opened, rather than falling back to the start of the document.
  const openTab = name => {const tab = tabs.find(t => t.dataset.tab === name); activateTab(tab); tab.focus({preventScroll: true});};
  // A labelled row whose value is built from separate nodes, so that fixed words and chart values translate apart.
  const row = (box, label) => {const line = append(box, 'div', 'reading-row'); append(line, 'span', 'reading-label', label); return append(line, 'span', 'reading-value');};
  const bazi = card('reading-bazi', '八字四柱', 'bazi', '打开四柱八字');
  const pillars = append(bazi, 'div', 'reading-pillars');
  PILLAR_KEYS.forEach(key => {
    const cell = append(pillars, 'div', 'reading-pillar' + (key === 'day' && counts.master ? ' is-master' : '')), p = b.pillars[key];
    append(cell, 'small', null, nameMap[key]);
    const text = append(cell, 'b', 'reading-gz'); text.dataset.noI18n = '';
    if (unsettled.has(key)) {text.textContent = '?'; append(cell, 'small', 'muted', key === 'hour' ? '时辰不详' : '随时辰而定');}
    else {append(text, 'span', stemClass(p.stem), p.stem); append(text, 'span', branchClass(p.branch), p.branch);}
  });
  const master = row(bazi, '日主');
  if (counts.master) {append(master, 'b', elementClass(b.day_master_element), b.day_master + ' · ' + b.day_master_element); append(master, 'span', 'muted', '十神都以日主为参照，不是对个人特征的科学判断。');}
  else append(master, 'span', 'muted', '日柱随时辰而定，日主未定，十神暂不标注。');
  const phases = row(bazi, '明干与地支本气');
  // With every pillar open nothing is counted, which reads better said than as five zeros.
  if (PHASES.split('').every(e => !counts.surface[e])) append(phases, 'span', 'muted', '四柱都不计入');
  else PHASES.split('').forEach(e => {const chip = append(phases, 'span', 'reading-chip'); append(chip, 'b', elementClass(e), e); chip.append(' ' + counts.surface[e]);});
  if (currentHourUnknown) append(bazi, 'p', 'field-help', wuxingUnsettledNote(unsettled));
  const ziwei = card('reading-ziwei', '紫微斗数', 'ziwei', '打开紫微斗数', () => {selectedPalace = '命宫';});
  const yearOpen = lunarYearOpen(b, z);
  const hua = (box, withPalace) => {
    const value = row(box, '生年四化');
    if (yearOpen) {
      append(value, 'span', 'muted', '随时辰而定');
      append(box, 'p', 'field-help', '出生当天在农历年的交界，日子随时辰而定，生年天干可能不同，四化星暂不列出。');
      return;
    }
    z.birth_year_transformations.forEach(t => {
      const chip = append(value, 'span', 'reading-chip reading-hua-' + HUA_CLASS[t.type]);
      append(chip, 'b', null, t.star); append(chip, 'span', null, t.type);
      if (withPalace) append(chip, 'small', null, t.palace_name);
    });
  };
  if (currentHourUnknown) {
    append(ziwei, 'p', 'field-help', yearOpen ? '紫微的命宫、身宫、五行局和十二宫星曜都由出生时辰排定，时辰不详时不列。'
      : '紫微的命宫、身宫、五行局和十二宫星曜都由出生时辰排定，时辰不详时不列；下面只有按农历生年定的四化星和身主。');
    hua(ziwei, false);
    // 身主 follows the lunar year's branch, so it is known whenever the lunar year is.
    if (!yearOpen) append(row(ziwei, '身主'), 'b', null, z.shen_master);
    append(ziwei, 'p', 'field-help', z.transformation_school);
  } else {
    const palace = flag => z.palaces.find(p => p[flag]);
    [['命宫', palace('is_ming')], ['身宫', palace('is_shen')]].forEach(([label, p]) => {
      const value = row(ziwei, label);
      append(value, 'b', null, p.name + ' · ' + p.stem + p.branch);
      if (!p.main_stars.length) append(value, 'span', 'muted', '空宫');
      p.main_stars.forEach(star => {const chip = append(value, 'span', 'reading-chip'); append(chip, 'b', null, star); brightMark(chip, (p.star_brightness || {})[star]);});
    });
    append(row(ziwei, '五行局'), 'b', null, z.five_elements_bureau);
    hua(ziwei, true);
    append(row(ziwei, '命主'), 'b', null, z.ming_master);
    append(row(ziwei, '身主'), 'b', null, z.shen_master);
    append(ziwei, 'p', 'field-help', z.transformation_school);
  }
  // Where to go next from here, among the pages that read this same chart (left out of print, being only buttons).
  const nav = append(result, 'nav', 'reading-nav'); nav.setAttribute('aria-label', '接着看');
  append(nav, 'h4', 'subheading', '接着看');
  const next = append(nav, 'div', 'reading-next');
  [['dayun', '大运十年干支', '十步大运与起运年龄'], ['today', '今日历法', '今天的四柱与命盘的关系'], ['annual', '指定农历年干四化', '今年的四化落在哪些宫'], ['pair', '双人对照', '与另一个人的命盘对照']]
    .filter(([tab]) => !(tab === 'annual' && currentHourUnknown))
    .forEach(([tab, name, what]) => {
      const go = append(next, 'button', 'reading-link'); go.type = 'button'; go.id = 'reading-next-' + tab;
      append(go, 'b', null, name); append(go, 'small', null, what);
      go.addEventListener('click', () => openTab(tab));
    });
  append(result, 'h4', 'subheading', '规则限制');
  reading.limitations.forEach(x => append(result, 'div', 'feature-note', x));
}
registerFeature('ziwei', {
  pages: {professional: renderProfessionalZiwei},
  chartPages: {
    ziwei: () => {if (currentHourUnknown) renderHourUnknown(result); renderZiwei(current.ziwei);},
    transform: () => renderTransform(current.ziwei), reading: () => renderReading(current.reading),
  },
  reset() {
    professionalResult = null; professionalSent = null; professionalError = null; professionalTicket++; professionalPending = false;
    horoscopeResult = null; horoscopeKey = null; horoscopeError = ''; horoscopeResultKey = null;
    selectedPalace = '命宫'; ziweiLayer.decade = null;
  },
  exports: {ziwei_professional: ['专业紫微', () => professionalResult], ziwei_horoscope: ['紫微运限', () => horoscopeResult]},
});
