'use strict';
// 分享: the share card, the relation card and the cross-check summary.
// Share card: a PNG drawn on a local canvas, or the same chart as text. Nothing is
// uploaded; birth date, time and gender stay off unless the user ticks them.
const shareOptions = {date: false, time: false, gender: false, bazi: true, ziwei: true};
let shareView = 'image', shareRefresh = null;
// A language whose table was still loading when the dialog opened redraws the card and the text chart.
document.addEventListener('xuanshu-language', () => {const dialog = $('#share-dialog'); if (dialog && dialog.open && shareRefresh) shareRefresh();});
const GENDER_CHART = {male: '乾造', female: '坤造'};
// The text chart uses the notation other chart software prints (labelled pillars, 命宫在…,
// 宫名：主星亮度), so it pastes into notes and chats and back into 外部命盘导入核对.
function shareChartText() {
  const b = current.bazi, z = current.ziwei, gap = '　';
  const lines = ['玄枢命盘 · 本地确定性计算'];
  const facts = [];
  if (shareOptions.date) facts.push(currentInput.birth_datetime.slice(0, 10));
  if (shareOptions.time && !currentHourUnknown) facts.push(currentInput.birth_datetime.slice(11, 16) + '（' + currentInput.timezone + '）');
  const gender = shareOptions.gender ? GENDER_CHART[currentInput.gender] : '';
  if (gender) facts.push(gender);
  if (currentHourUnknown) facts.push('时辰不详');
  if (facts.length) lines.push(facts.join(gap));
  if (shareOptions.bazi) {
    // A noon placeholder is not a real hour pillar, so nothing derived from it is listed.
    const keys = currentHourUnknown ? PILLAR_KEYS.slice(0, 3) : PILLAR_KEYS;
    const rows = [['干支', p => p.text], ['十神', p => p.ten_god_of_stem], ['藏干', p => p.hidden_stems.map(h => h.stem).join('')],
      ['纳音', p => p.na_yin], ['星运', p => p.growth_stage], ['自坐', p => p.self_stage], ['旬空', p => p.xun_kong]]
      .map(([label, value]) => [label + '：', PILLAR_KEYS.map(k => keys.includes(k) ? value(b.pillars[k]) : '—')]);
    rows.unshift(['　　　', PILLAR_KEYS.map(k => nameMap[k])]);
    // A table under 年柱 月柱 日柱 时柱; full-width padding keeps the columns aligned in any CJK font.
    const widths = PILLAR_KEYS.map((_, i) => Math.max(...rows.map(([, cells]) => cells[i].length)));
    lines.push('', '【四柱八字】');
    rows.forEach(([label, cells]) => lines.push(label + cells.map((c, i) => i < 3 ? c.padEnd(widths[i], '　') : c).join(gap)));
    const voids = keys.filter(k => (b.pillars[k].void_of || []).length)
      .map(k => nameMap[k] + b.pillars[k].branch + '（' + b.pillars[k].void_of.map(v => v === 'day' ? '日空' : '年空').join('、') + '）');
    lines.push('空亡：' + (voids.join('，') || '四柱地支不落日空、年空'), '日主：' + b.day_master + b.day_master_element);
    // Each relation names its pillars (年月 = year and month), since the same pair of stems can meet twice.
    const links = baziLinks(b), short = key => nameMap[key].charAt(0);
    // A three-harmony or seasonal group stays when the known pillars complete it by themselves.
    const known = x => x.kind === 'group' ? [...x.branches].every(br => keys.some(k => b.pillars[k].branch === br))
      : x.pillars.every(k => keys.includes(k));
    const listed = items => items.filter(known).sort((x, y) => x.from - y.from || x.to - y.to)
      .map(x => keys.filter(k => x.pillars.includes(k)).map(short).join('') + ' ' + x.label).join(gap);
    if (listed(links.stems)) lines.push('天干关系：' + listed(links.stems));
    if (listed(links.branches)) lines.push('地支关系：' + listed(links.branches));
    const stars = keys.filter(k => (b.pillars[k].shensha || []).length).map(k => nameMap[k] + ' ' + b.pillars[k].shensha.map(x => x.name).join('、'));
    if (shenshaUnsettled(b)) lines.push('神煞：随时辰而定');
    else if (stars.length) lines.push('神煞：' + stars.join('｜'));
    // Luck decades need the gender for their direction; the calendar years would give away the birth year.
    if (gender) {
      if (luckKey !== luckKeyNow()) {ensureLuck(); lines.push('大运：正在排…');}
      else if (luckData) {
        lines.push(['大运', luckData.direction === 'forward' ? '顺排' : '逆排'].join('：'));
        const rows = luckData.periods.map(p => {
          const n = p.natal_interactions;
          const cells = ['起运 ' + String(Math.round(p.approx_start_age_years)).padStart(2, ' '), p.pillar, n.ten_god_of_stem, '星运' + n.growth_stage];
          if (shareOptions.date) cells.push(p.approx_start_local.slice(0, 4) + '–' + (Number(p.approx_end_local_exclusive.slice(0, 4)) - 1));
          return [cells, natalMarkList(n).map(([text]) => text)];
        });
        const width = Math.max(...rows.map(([cells]) => cells[3].length));
        rows.forEach(([cells, marks]) => {cells[3] = cells[3].padEnd(width, '　'); lines.push('　' + cells.concat(marks).join(gap));});
      }
    }
  }
  if (shareOptions.ziwei && currentHourUnknown) lines.push('', '紫微斗数需要出生时辰，时辰不详时不列出。');
  else if (shareOptions.ziwei) {
    const ming = z.palaces.find(p => p.is_ming), shen = z.palaces.find(p => p.is_shen);
    lines.push('', '【紫微斗数】', ['命宫在' + ming.stem + ming.branch, '身宫在' + shen.name, z.five_elements_bureau,
      '命主' + z.ming_master, '身主' + z.shen_master].join('，'));
    lines.push('生年四化：' + z.birth_year_transformations.map(t => t.star + t.type).join(gap));
    const graded = (p, stars) => stars.map(s => s + ((p.star_brightness || {})[s] || '')).join(' ');
    PALACE_NAMES.map(name => z.palaces.find(p => p.name === name)).filter(Boolean).forEach(p => {
      let line = p.name + '（' + [p.stem + p.branch].concat(p.is_shen ? ['身宫'] : []).join('，') + '）：' + (graded(p, p.main_stars) || '空宫');
      if (p.auxiliary_stars.length) line += '｜' + graded(p, p.auxiliary_stars);
      // Decade direction follows gender, so the ages are listed only when gender is shown.
      if (gender && p.decade) line += '｜' + '大限' + ' ' + p.decade.start_age + '–' + p.decade.end_age;
      lines.push(line);
    });
    // The copied text leaves the page, so it carries the engine's limits with it.
    lines.push('注：紫微为部分排盘，含十四主星与选定的辅星、杂曜，不是全流派专业盘；四化表与亮度表因流派而异。');
  }
  const modes = TIME_MODE_NAMES;
  lines.push('', '排盘规则：' + [currentInput.late_zi_day_rollover ? '23:00 换日' : '00:00 换日',
    currentInput.leap_month_second_half_as_next ? '闰月后半月按下月' : '闰月整月按本月',
    modes[currentInput.time_mode] || modes.clock].join(gap));
  lines.push('传统文化符号，未经科学预测效力验证，不作医疗、投资、法律等决策依据。', 'XuanShu · 开源 · 确定性计算，可复现');
  const text = lines.join('\n');
  return typeof uiLang !== 'undefined' && uiLang === 'zh-TW' && typeof toTraditional === 'function' ? toTraditional(text) : text;
}
function drawShareCard(canvas) {
  const T = text => typeof translateText === 'function' ? translateText(text) : text;
  const css = getComputedStyle(document.documentElement);
  const token = name => css.getPropertyValue(name).trim();
  const W = 1080, PAD = 72;
  const b = current.bazi, z = current.ziwei;
  const ziwei = shareOptions.ziwei && !currentHourUnknown;  // palaces depend on the hour
  const H = 400 + (shareOptions.bazi ? 420 : 0) + (ziwei ? 480 : 0);
  canvas.width = W; canvas.height = H;
  const g = canvas.getContext('2d');
  const sans = "'Noto Sans SC','PingFang SC','Microsoft YaHei',sans-serif", serif = "'Noto Serif SC','Songti SC','STSong',serif";
  g.fillStyle = token('--panel'); g.fillRect(0, 0, W, H);
  const glow = g.createRadialGradient(W * .85, 0, 0, W * .85, 0, W * .9);
  glow.addColorStop(0, token('--accent-soft')); glow.addColorStop(1, 'transparent');
  g.fillStyle = glow; g.fillRect(0, 0, W, H);
  g.strokeStyle = token('--accent-line'); g.lineWidth = 2; g.strokeRect(24, 24, W - 48, H - 48);
  const text = (value, x, y, size, color, font = sans, align = 'left', weight = '400', maxWidth = W - PAD - x) => {
    g.font = `${weight} ${size}px ${font}`;
    while (size > 12 && g.measureText(value).width > maxWidth) {size -= 1; g.font = `${weight} ${size}px ${font}`;}
    g.fillStyle = color; g.textAlign = align; g.fillText(value, x, y);
  };
  text('玄枢', PAD, 132, 56, token('--gold'), serif, 'left', '600');
  text('XUANSHU', PAD + 128, 128, 22, token('--gold'), sans, 'left', '600');
  text(T('命盘卡片 · 本地确定性计算'), W - PAD, 128, 24, token('--muted'), sans, 'right', '400', W - PAD * 2 - 330);
  const facts = [];
  if (shareOptions.date) facts.push(currentInput.birth_datetime.slice(0, 10));
  if (shareOptions.time && !currentHourUnknown) facts.push(currentInput.birth_datetime.slice(11, 16) + ' ' + currentInput.timezone);
  if (shareOptions.gender && GENDER_CHART[currentInput.gender]) facts.push(T(GENDER_CHART[currentInput.gender]));
  if (currentHourUnknown) facts.push(T('时辰不详'));
  else facts.push(T(z.five_elements_bureau), T('命主') + ' ' + T(z.ming_master), T('身主') + ' ' + T(z.shen_master));
  text(facts.join('  ·  '), PAD, 196, 26, token('--text2'));
  let y = 250;
  const color = element => token('--' + (ELEMENT_CLASS[element] || 'gold'));
  if (shareOptions.bazi) {
    text(T('四柱八字'), PAD, y + 34, 28, token('--gold2'), sans, 'left', '600');
    const colW = (W - PAD * 2) / 4;
    [['year', '年柱'], ['month', '月柱'], ['day', '日柱'], ['hour', '时柱']].forEach(([key, label], i) => {
      const p = b.pillars[key], cx = PAD + colW * i + colW / 2;
      const hidden = key === 'hour' && currentHourUnknown;  // a noon placeholder is not a real hour pillar
      g.fillStyle = token('--panel2'); g.strokeStyle = key === 'day' ? token('--gold') : token('--border');
      g.lineWidth = key === 'day' ? 3 : 1.5;
      g.beginPath(); (g.roundRect ? g.roundRect.bind(g) : g.rect.bind(g))(PAD + colW * i + 8, y + 60, colW - 16, 300, 14); g.fill(); g.stroke();
      text(T(label), cx, y + 100, 22, token('--muted'), sans, 'center', '400', colW - 28);
      text(hidden ? T('时辰不详') : T(p.ten_god_of_stem), cx, y + 136, 22, token('--gold'), sans, 'center', '400', colW - 28);
      text(hidden ? '?' : p.stem, cx, y + 224, 82, hidden ? token('--faint') : color(p.stem_element), serif, 'center', '600');
      text(hidden ? '?' : p.branch, cx, y + 318, 82, hidden ? token('--faint') : color(p.branch_element), serif, 'center', '600');
    });
    y += 420;
  }
  if (ziwei) {
    text(T('紫微斗数'), PAD, y + 34, 28, token('--gold2'), sans, 'left', '600');
    const ming = z.palaces.find(p => p.is_ming), shen = z.palaces.find(p => p.is_shen);
    const stars = palace => palace.main_stars.map(star => {
      const level = (palace.star_brightness || {})[star];
      return T(star) + (level ? T('（' + level + '）') : '');
    }).join(' ') || T('空宫');
    const rows = [
      [T('命宫'), ming.stem + ming.branch + '  ' + stars(ming)],
      [T('身宫'), shen.stem + shen.branch + '  ' + T(shen.name) + '  ' + stars(shen)],
      [T('生年四化'), z.birth_year_transformations.map(t => T(t.star) + ' ' + T(t.type))],
      [T('五行局'), T(z.five_elements_bureau) + '  ·  ' + b.day_master + ' ' + T('日主')],
    ];
    let ry = y + 92;
    // English star and bureau names are set in the sans face; the Chinese serif's Latin letters are often Times.
    const rowFont = document.documentElement.lang.startsWith('en') ? sans : serif;
    rows.forEach(([label, value]) => {
      text(label, PAD, ry, 20, token('--muted'));
      // A list that would not fit on one line at a readable size continues on a second line.
      let lines = Array.isArray(value) ? [value.join('  ·  ')] : [value];
      g.font = `600 26px ${rowFont}`;
      if (Array.isArray(value) && g.measureText(lines[0]).width > W - PAD * 2) {
        const half = Math.ceil(value.length / 2);
        lines = [value.slice(0, half).join('  ·  '), value.slice(half).join('  ·  ')];
      }
      lines.forEach((line, n) => text(line, PAD, ry + 38 + n * 40, 32, token('--text'), rowFont, 'left', '600'));
      ry += 84 + (lines.length - 1) * 40;
    });
    y += 480;
  }
  g.strokeStyle = token('--border'); g.lineWidth = 1; g.beginPath(); g.moveTo(PAD, H - 140); g.lineTo(W - PAD, H - 140); g.stroke();
  text(T('传统文化符号，未经科学预测效力验证，不作医疗、投资、法律等决策依据。'), PAD, H - 96, 22, token('--muted'));
  text('XuanShu · open source · deterministic, reproducible', PAD, H - 58, 22, token('--gold'));
}
function openShareCard() {
  if (!current) {form.requestSubmit(); return;}
  let dialog = $('#share-dialog');
  if (!dialog) {
    dialog = elt('dialog', 'share-dialog'); dialog.id = 'share-dialog';
    dialog.setAttribute('aria-labelledby', 'share-title');
    document.body.append(dialog);
  }
  dialog.replaceChildren();
  const head = append(dialog, 'div', 'share-head');
  append(head, 'h3', null, '分享卡片').id = 'share-title';
  const close = append(head, 'button', 'tiny-button', '关闭'); close.type = 'button'; close.id = 'share-close';
  close.addEventListener('click', () => dialog.close());
  const views = append(dialog, 'div', 'share-views');
  views.setAttribute('role', 'group'); views.setAttribute('aria-label', '分享格式');
  const viewButtons = [['image', '图片卡片'], ['text', '文字盘']].map(([key, label]) => {
    const chip = append(views, 'button', 'filter-chip', label); chip.type = 'button'; chip.id = 'share-view-' + key; chip.dataset.view = key;
    chip.addEventListener('click', () => {shareView = key; refresh();});
    return chip;
  });
  const options = append(dialog, 'div', 'share-options');
  const canvas = append(dialog, 'canvas', 'share-canvas'); canvas.id = 'share-canvas';
  canvas.setAttribute('role', 'img'); canvas.setAttribute('aria-label', '命盘卡片预览');
  const textBox = append(dialog, 'pre', 'share-text'); textBox.id = 'share-text'; textBox.tabIndex = 0;
  textBox.setAttribute('aria-labelledby', 'share-view-text');
  const gendered = Boolean(GENDER_CHART[currentInput.gender]);
  [['date', '显示出生日期'], ['time', '显示出生时间与时区'], ['gender', '显示乾造 / 坤造'], ['bazi', '四柱八字'], ['ziwei', '紫微命盘']].forEach(([key, label]) => {
    const line = append(options, 'label', 'check-line');
    const box = append(line, 'input'); box.type = 'checkbox'; box.id = 'share-' + key; box.checked = shareOptions[key];
    if ((currentHourUnknown && (key === 'ziwei' || key === 'time')) || (key === 'gender' && !gendered)) {box.checked = false; box.disabled = true;}
    line.append(' ' + label);
    box.addEventListener('change', () => {shareOptions[key] = box.checked; refresh();});
  });
  const help = append(dialog, 'p', 'field-help');
  const actions = append(dialog, 'div', 'profile-actions share-actions');
  const save = append(actions, 'button', 'primary-btn', '下载 PNG'); save.type = 'button'; save.id = 'share-download';
  save.addEventListener('click', () => canvas.toBlob(blob => {if (blob) downloadBlob(blob, 'xuanshu-card.png');}, 'image/png'));
  // The system share sheet (phones, some desktops). The PNG is prepared ahead of the click,
  // because browsers allow navigator.share only while the click still counts as a user gesture.
  let cardFile = null, cardVersion = 0;
  const systemShare = typeof navigator.share === 'function' && typeof navigator.canShare === 'function';
  const share = systemShare ? append(actions, 'button', 'tiny-button', '分享到…') : null;
  if (share) {
    share.type = 'button'; share.id = 'share-system';
    share.addEventListener('click', async () => {
      const file = cardFile;
      if (!file || !navigator.canShare({files: [file]})) {share.textContent = '此浏览器不能分享图片，请下载 PNG'; return;}
      try {await navigator.share({files: [file], title: '玄枢命盘'});}
      catch (e) {if (e.name !== 'AbortError') share.textContent = '分享失败，请下载 PNG';}
    });
  }
  const copy = append(actions, 'button', 'primary-btn', '复制文字盘'); copy.type = 'button'; copy.id = 'share-copy-text';
  copy.addEventListener('click', () => copyPre(textBox, copy, '已复制文字盘'));
  const saveText = append(actions, 'button', 'tiny-button', '下载 TXT'); saveText.type = 'button'; saveText.id = 'share-download-text';
  saveText.addEventListener('click', () => downloadBlob(new Blob([textBox.textContent + '\n'], {type: 'text/plain;charset=utf-8'}), 'xuanshu-chart.txt'));
  function refresh() {
    const image = shareView === 'image';
    viewButtons.forEach(chip => chip.setAttribute('aria-pressed', String(chip.dataset.view === shareView)));
    canvas.hidden = !image; textBox.hidden = image;
    save.hidden = !image; if (share) share.hidden = !image;
    copy.hidden = image; saveText.hidden = image;
    copy.textContent = '复制文字盘'; if (share) share.textContent = '分享到…';
    help.textContent = image
      ? '卡片只在这台设备上生成，不上传。注意：四柱本身大致能反推出生日期与时辰（约 60 年一轮），介意的话只保留紫微部分。'
      : '文字盘用通行的命盘写法，可以贴到笔记、聊天或其他排盘软件，也能粘回「外部命盘导入核对」逐项比对。大限年龄会透露性别，只在勾选乾造 / 坤造时列出。';
    drawShareCard(canvas);
    textBox.textContent = shareChartText();
    if (share) {
      const version = ++cardVersion; cardFile = null; share.disabled = true;
      canvas.toBlob(blob => {
        if (!blob || version !== cardVersion) return;
        cardFile = new File([blob], 'xuanshu-card.png', {type: 'image/png'}); share.disabled = false;
      }, 'image/png');
    }
  }
  shareRefresh = refresh;
  refresh();
  if (dialog.showModal) dialog.showModal(); else dialog.setAttribute('open', '');
}
$('#share-card').addEventListener('click', openShareCard);

// Relation card: the group or pair result as a PNG drawn on a local canvas. It shows the names as typed, the
// four pillars, the labels between each pair and, with a year, the luck timeline; never birth dates, times or
// notes. Nothing is uploaded.
function relationCardData(kind) {
  if (kind === 'pair') {
    const r = pairResult;
    return {kind, title: '双人对照卡片', file: 'xuanshu-pair.png', people: [{...r.person_a, label: 'A'}, {...r.person_b, label: 'B'}],
      pairs: [{a: 0, b: 1, day_stems: r.day_stems, label_counts: r.label_counts}], year_view: r.year_view, tags: ['A', 'B'], named: false};
  }
  const g = groupResult;
  // Only so many pairs fit: those the page is looking at (the member picked, the label filtered) come first.
  const filter = groupDraft.filter, focus = groupDraft.focus;
  const rank = p => (focus === null || p.a === focus || p.b === focus ? 0 : 2) + (filter === 'all' || pairHas(p, filter) ? 0 : 1);
  const pairs = g.pairs.map((p, i) => [rank(p), i, p]).sort((x, y) => x[0] - y[0] || x[1] - y[1]).map(x => x[2]);
  // Each member is numbered, so pairs and timeline rows stay apart even when long names are cut short.
  return {kind, title: '多人关系卡片', file: 'xuanshu-group.png', people: g.members, pairs, year_view: g.year_view,
    tags: g.members.map((_, i) => '①②③④⑤⑥⑦⑧'[i]), named: true};
}
const RELATION_CARD_PAIRS = 10;
const LINK_TOKEN = {'六合': '--green', '六冲': '--red', '六害': '--warn', '相刑': '--quan', '同支': '--muted'};
// Characters as the reader sees them, so a cut never splits an emoji or an accented letter.
const graphemes = value => typeof Intl === 'object' && Intl.Segmenter
  ? Array.from(new Intl.Segmenter().segment(value), s => s.segment) : Array.from(value);
function drawRelationCard(canvas, data, withLuck) {
  const T = text => typeof translateText === 'function' ? translateText(text) : text;
  const css = getComputedStyle(document.documentElement), token = name => css.getPropertyValue(name).trim();
  const sans = "'Noto Sans SC','PingFang SC','Microsoft YaHei',sans-serif", serif = "'Noto Serif SC','Songti SC','STSong',serif";
  const W = 1080, PAD = 64, inner = W - PAD * 2, CHIPS_X = PAD + 316;
  const people = data.people, v = data.year_view, tags = data.tags;
  const shownPairs = data.pairs.slice(0, RELATION_CARD_PAIRS);
  const rows = v && withLuck ? v.luck_timeline || [] : [];
  canvas.width = W; canvas.height = 1;
  const g = canvas.getContext('2d');
  // Cuts a value to max pixels in the current font, keeping its start and its end (a "(2)" suffix survives).
  const fitMiddle = (value, max) => {
    if (g.measureText(value).width <= max) return value;
    const chars = graphemes(value);
    let head = Math.ceil(chars.length / 2), tail = chars.length - head;
    const joined = () => chars.slice(0, head).join('') + '…' + chars.slice(chars.length - tail).join('');
    while (head + tail > 1 && g.measureText(joined()).width > max) {if (head >= tail) head--; else tail--;}
    return joined();
  };
  const named = i => data.named ? tags[i] + ' ' + people[i].label : people[i].label;
  // Each pair's labels as chips, laid out before the height is known: they wrap onto more lines in long languages.
  const chipsOf = pair => [...(pair.day_stems.combination ? [[T(pair.day_stems.combination), '--green']] : []),
    ...LINK_TYPES_ORDER.filter(type => pair.label_counts[type]).map(type => [T(type) + ' ' + pair.label_counts[type], LINK_TOKEN[type]])];
  const layoutChips = chips => {
    g.font = `400 18px ${sans}`;
    let x = CHIPS_X, line = 0;
    return chips.map(([label, color]) => {
      const width = Math.min(g.measureText(label).width + 20, W - PAD - CHIPS_X);
      if (x > CHIPS_X && x + width > W - PAD) {x = CHIPS_X; line += 1;}
      const placed = {label, color, x, line, width}; x += width + 8;
      return placed;
    });
  };
  // The day-stem ten god each way with its direction (① → ②, ② → ①); on two lines when both do not fit on one.
  const tenGodLines = pair => {
    const [a, b] = [tags[pair.a], tags[pair.b]];
    const one = `${a}→${b} ${pair.day_stems.a_sees_b ? T(pair.day_stems.a_sees_b) : '？'}`;
    const two = `${b}→${a} ${pair.day_stems.b_sees_a ? T(pair.day_stems.b_sees_a) : '？'}`;
    g.font = `400 17px ${sans}`;
    return g.measureText(one + ' · ' + two).width > CHIPS_X - PAD - 16 ? [one, two] : [one + ' · ' + two];
  };
  const pairLayouts = shownPairs.map(pair => {
    const chips = layoutChips(chipsOf(pair)), gods = tenGodLines(pair);
    const lines = chips.length ? chips[chips.length - 1].line + 1 : 1;
    return {pair, chips, gods, height: data.named ? Math.max(78 + gods.length * 22, 60 + lines * 42) : Math.max(74 + (gods.length - 1) * 22, 26 + lines * 42)};
  });
  // The closing note may need two lines.
  const footNote = T('传统文化符号，未经科学预测效力验证，不作医疗、投资、法律等决策依据。');
  g.font = `400 22px ${sans}`;
  const footLines = g.measureText(footNote).width > inner ? splitLine(footNote) : [footNote];
  const pillarsH = 104 + people.length * 72;
  const pairsH = 76 + pairLayouts.reduce((sum, x) => sum + x.height, 0) + (data.pairs.length > shownPairs.length ? 40 : 0);
  const luckH = rows.length ? 118 + rows.length * 56 : 0;
  const footH = 120 + footLines.length * 34;
  const H = 200 + pillarsH + pairsH + luckH + footH;
  canvas.height = H;
  g.fillStyle = token('--panel'); g.fillRect(0, 0, W, H);
  const glow = g.createRadialGradient(W * .85, 0, 0, W * .85, 0, W * .9);
  glow.addColorStop(0, token('--accent-soft')); glow.addColorStop(1, 'transparent');
  g.fillStyle = glow; g.fillRect(0, 0, W, H);
  g.strokeStyle = token('--accent-line'); g.lineWidth = 2; g.strokeRect(24, 24, W - 48, H - 48);
  // Shrinks a long value down to three quarters of its size, then cuts it with an ellipsis (names in the middle).
  const text = (value, x, y, size, color, {font = sans, align = 'left', weight = '400', max = W - PAD - x, middle = false} = {}) => {
    value = String(value);
    const floor = Math.max(12, Math.round(size * .75));
    g.font = `${weight} ${size}px ${font}`;
    while (size > floor && g.measureText(value).width > max) {size -= 1; g.font = `${weight} ${size}px ${font}`;}
    if (g.measureText(value).width > max) {
      if (middle) value = fitMiddle(value, max);
      else {
        const chars = graphemes(value);
        while (chars.length > 1 && g.measureText(chars.join('') + '…').width > max) chars.pop();
        value = chars.join('') + '…';
      }
    }
    g.fillStyle = color; g.textAlign = align; g.fillText(value, x, y);
    return g.measureText(value).width;
  };
  const stemColor = stem => token('--' + (ELEMENT_CLASS[STEM_ELEMENTS[STEM_ORDER.indexOf(stem)]] || 'faint'));
  const branchColor = branch => token('--' + (ELEMENT_CLASS[BRANCH_ELEMENTS[BRANCH_ORDER.indexOf(branch)]] || 'faint'));
  const rule = y => {g.strokeStyle = token('--border'); g.lineWidth = 1; g.beginPath(); g.moveTo(PAD, y); g.lineTo(W - PAD, y); g.stroke();};
  text('玄枢', PAD, 120, 52, token('--gold'), {font: serif, weight: '600'});
  text('XUANSHU', PAD + 120, 116, 22, token('--gold'), {weight: '600'});
  text(T(data.title) + ' · ' + T('本地确定性计算'), W - PAD, 116, 24, token('--muted'), {align: 'right', max: inner - 330});
  text(T('只标传统标签，不打分、不排名'), PAD, 168, 22, token('--text2'));
  let y = 200;
  // Four pillars: a row per person.
  text(T('四柱'), PAD, y + 34, 28, token('--gold2'), {weight: '600'});
  const nameW = 220, colW = 132, masterX = PAD + nameW + colW * 4, zodiacX = masterX + 118;
  ['年柱', '月柱', '日柱', '时柱'].forEach((label, i) => text(T(label), PAD + nameW + colW * i + colW / 2, y + 80, 18, token('--muted'), {align: 'center', max: colW - 8}));
  text(T('日主'), masterX + 50, y + 80, 18, token('--muted'), {align: 'center', max: 110});
  text(T('生肖'), zodiacX + 44, y + 80, 18, token('--muted'), {align: 'center', max: 92});
  y += 104;
  people.forEach((person, i) => {
    rule(y - 4);
    text(named(i), PAD, y + 44, 28, token('--text'), {weight: '600', max: nameW - 16, middle: true});
    PILLAR_KEYS.forEach((key, j) => {
      const pillar = person.pillars[key], cx = PAD + nameW + colW * j + colW / 2;
      if (!pillar) {text('？', cx, y + 48, 36, token('--faint'), {font: serif, align: 'center'}); return;}
      text(pillar[0], cx - 22, y + 48, 40, stemColor(pillar[0]), {font: serif, align: 'center', weight: '600', max: 48});
      text(pillar[1], cx + 22, y + 48, 40, branchColor(pillar[1]), {font: serif, align: 'center', weight: '600', max: 48});
    });
    if (person.day_master) {
      text(person.day_master, masterX + 34, y + 48, 36, stemColor(person.day_master), {font: serif, align: 'center', weight: '600', max: 44});
      text(T(person.day_master_element), masterX + 72, y + 46, 20, token('--muted'), {max: 44});
    } else text('？', masterX + 50, y + 48, 36, token('--faint'), {font: serif, align: 'center'});
    text(person.zodiac ? T(person.zodiac) : '？', zodiacX + 44, y + 46, 24, token('--text2'), {align: 'center', max: 92});
    y += 72;
  });
  y += 20;
  // Each pair: the day-stem ten god both ways and the labels between their pillars.
  text(T('两两关系'), PAD, y + 34, 28, token('--gold2'), {weight: '600'});
  y += 76;
  // On the group card the two names get a line of their own across the card, each cut in the middle when both do
  // not fit; the ten gods and the chips go beneath. The pair card names its two people A and B.
  pairLayouts.forEach(({pair, chips, gods, height}) => {
    rule(y - 30);
    let below = y + 2;
    if (data.named) {
      g.font = `600 22px ${sans}`;
      const arrow = '  ↔  ', arrowW = g.measureText(arrow).width, room = inner - arrowW;
      const [left, right] = [named(pair.a), named(pair.b)], [lw, rw] = [left, right].map(x => g.measureText(x).width);
      const leftMax = lw + rw <= room ? lw : rw < room / 2 ? room - rw : Math.max(room / 2, room - rw);
      const drawn = text(left, PAD, y + 2, 22, token('--text'), {weight: '600', max: leftMax, middle: true});
      const arrowEnd = PAD + drawn + text(arrow, PAD + drawn, y + 2, 22, token('--muted'), {weight: '600'});
      text(right, arrowEnd, y + 2, 22, token('--text'), {weight: '600', max: W - PAD - arrowEnd, middle: true});
      below = y + 36;
    } else text('A ↔ B', PAD, y + 2, 24, token('--text'), {weight: '600'});
    const godsTop = data.named ? below : y + 32;
    gods.forEach((line, n) => text(line, PAD, godsTop + n * 22, 17, token('--text2'), {max: CHIPS_X - PAD - 16}));
    const chipsTop = data.named ? below - 22 : y - 20;
    if (!chips.length) text(T('无标记'), CHIPS_X, chipsTop + 22, 20, token('--muted'));
    chips.forEach(({label, color, x, line, width}) => {
      const top = chipsTop + line * 42;
      g.strokeStyle = token(color); g.lineWidth = 1.5;
      g.beginPath(); (g.roundRect ? g.roundRect.bind(g) : g.rect.bind(g))(x, top, width, 32, 16); g.stroke();
      text(label, x + 10, top + 22, 18, token(color), {max: width - 16});
    });
    y += height;
  });
  if (data.pairs.length > shownPairs.length) {
    text(T('未画出的两两关系（见文字版）：') + (data.pairs.length - shownPairs.length), PAD, y - 10, 20, token('--muted'));
    y += 40;
  }
  // The luck timeline of the year shown: fifteen years, a colour per luck period.
  if (rows.length) {
    y += 10;
    text(T('大运时间轴') + ' · ' + v.year + ' ' + v.year_pillar, PAD, y + 34, 28, token('--gold2'), {weight: '600'});
    const start = luckWindowShown(data.kind, v.year), years = Array.from({length: LUCK_SPAN}, (_, k) => start + k);  // as on the page
    const left = PAD + 160, cell = (W - PAD - left) / LUCK_SPAN, k0 = years.indexOf(v.year);
    years.forEach((year, k) => text(String(year).slice(2), left + cell * k + cell / 2, y + 80, 16, year === v.year ? token('--text') : token('--muted'),
      {align: 'center', weight: year === v.year ? '700' : '400', max: cell}));
    y += 96;
    // Years with no luck period are named as on the page when the run is wide enough for the words.
    const EMPTY = {unborn: '尚未出生', not_started: '未起运', beyond: '已排完'};
    rows.forEach((row, r) => {
      text(named(r), PAD, y + 30, 22, token('--text'), {weight: '600', max: 150, middle: true});
      if (row.status !== 'ok') {
        text(T(row.status === 'needs_gender' ? '未填性别，不排大运' : '时辰不详且当天交节，大运无法确定'), left + 8, y + 30, 18, token('--muted'), {max: W - PAD - left - 16});
        y += 56; return;
      }
      // The year shown is outlined in each row that has periods (a note row is left uncrossed), beneath the
      // labels so that a long ten-god name running over it stays readable.
      if (k0 >= 0) {g.strokeStyle = token('--gold'); g.lineWidth = 2; g.strokeRect(left + cell * k0, y - 2, cell, 50);}
      years.forEach((year, k) => {
        const at = luckAt(row, year), x = left + cell * k + 1.5;
        if (EMPTY[at.kind]) {
          if (k > 0 && luckAt(row, year - 1).kind === at.kind) return;
          let run = 1;
          while (k + run < years.length && luckAt(row, years[k + run]).kind === at.kind) run++;
          if (run > 1) text(T(EMPTY[at.kind]), x + 6, y + 29, 15, token('--faint'), {max: run * cell - 15});
          return;
        }
        g.globalAlpha = at.kind === 'maybe' ? .12 : .28;
        g.fillStyle = at.kind === 'maybe' ? token('--gold') : stemColor(at.period.pillar[0]);
        g.fillRect(x, y, cell - 3, 46);
        g.globalAlpha = 1;
        if (at.kind === 'maybe') {text('?', x + (cell - 3) / 2, y + 30, 18, token('--muted'), {align: 'center'}); return;}
        if (at.first) {g.fillStyle = token('--gold'); g.fillRect(x, y, 3, 46);}
        if (at.first || k === 0 || luckAt(row, year - 1).kind !== 'period') {
          let run = 1;
          while (k + run < years.length && luckAt(row, years[k + run]).period === at.period) run++;
          g.save(); g.beginPath(); g.rect(x, y, run * cell - 3, 46); g.clip();
          // A period seen for a single year is written smaller so that both characters fit in the cell.
          const p = at.period, size = run > 1 ? 24 : 19, inset = run > 1 ? 8 : 4;
          const w = text(p.pillar[0], x + inset, y + 31, size, stemColor(p.pillar[0]), {font: serif, weight: '600', max: 30});
          text(p.pillar[1], x + inset + w, y + 31, size, branchColor(p.pillar[1]), {font: serif, weight: '600', max: 30});
          if (p.ten_god && run > 1) text(T(p.ten_god), x + inset + w * 2 + 8, y + 30, 16, token('--text2'), {max: run * cell - w * 2 - 24});
          g.restore();
        }
      });
      y += 56;
    });
  }
  rule(H - footH + 10);
  footLines.forEach((line, n) => text(line, PAD, H - footH + 56 + n * 34, 22, token('--muted'), {max: inner}));
  text('XuanShu · open source · deterministic, reproducible', PAD, H - 58, 22, token('--gold'));
}
// A long line split in two near its middle: after the punctuation mark closest to it, else at a space (English),
// else between characters.
function splitLine(line) {
  const middle = Math.floor(line.length / 2);
  let at = -1;
  for (let i = 0; i < line.length; i++) {
    if ('。；，、;,'.includes(line[i]) && Math.abs(i + 1 - middle) <= 14 && (at < 0 || Math.abs(i + 1 - middle) < Math.abs(at - middle))) at = i + 1;
  }
  if (at < 0) {const space = line.lastIndexOf(' ', middle + 12); at = space > middle - 20 ? space : middle;}
  return [line.slice(0, at).trim(), line.slice(at).trim()];
}
const LINK_TYPES_ORDER = ['同支', '六合', '六冲', '六害', '相刑'];
let relationCardRefresh = null;
document.addEventListener('xuanshu-language', () => {const dialog = $('#relation-card-dialog'); if (dialog && dialog.open && relationCardRefresh) relationCardRefresh();});
function openRelationCard(kind) {
  let dialog = $('#relation-card-dialog');
  if (!dialog) {
    dialog = elt('dialog', 'share-dialog'); dialog.id = 'relation-card-dialog';
    dialog.setAttribute('aria-labelledby', 'relation-card-title');
    document.body.append(dialog);
  }
  dialog.replaceChildren();
  const data = relationCardData(kind);
  // Focus goes back to the button that opened the card; if the page was redrawn meanwhile, to its new button.
  const opener = document.activeElement;
  dialog.onclose = () => {
    if (opener && opener !== document.body && opener.isConnected) return;
    const button = $('#' + kind + '-card'); if (button) button.focus();
  };
  const head = append(dialog, 'div', 'share-head');
  append(head, 'h3', null, data.title).id = 'relation-card-title';
  const close = append(head, 'button', 'tiny-button', '关闭'); close.type = 'button'; close.id = 'relation-card-close';
  close.addEventListener('click', () => dialog.close());
  const canvas = append(dialog, 'canvas', 'share-canvas'); canvas.id = 'relation-card-canvas';
  canvas.setAttribute('role', 'img'); canvas.setAttribute('aria-label', '关系卡片预览');
  // The luck timeline gives away each person's gender (the direction of the luck periods follows it), so like the
  // luck ages on the chart card it is drawn only when ticked.
  let withLuck = false;
  if (data.year_view && (data.year_view.luck_timeline || []).length) {
    const label = append(append(dialog, 'div', 'share-options'), 'label', 'check-line');
    const box = append(label, 'input'); box.type = 'checkbox'; box.id = 'relation-card-luck';
    label.append(' 加入大运时间轴');
    append(dialog, 'p', 'field-help', '大运顺排还是逆排由性别决定，所以时间轴会透露每个人的性别；不勾选就不画。');
    box.addEventListener('change', () => {withLuck = box.checked; refresh();});
  }
  append(dialog, 'p', 'field-help', '卡片只在这台设备上生成，不上传。画上的是称呼、四柱和传统标签，不画出生日期、时间和备注；但四柱本身大致能反推出生日期。');
  const actions = append(dialog, 'div', 'profile-actions share-actions');
  const save = append(actions, 'button', 'primary-btn', '下载 PNG'); save.type = 'button'; save.id = 'relation-card-download';
  save.addEventListener('click', () => canvas.toBlob(blob => {if (blob) downloadBlob(blob, data.file);}, 'image/png'));
  // As on the chart card, the PNG is prepared before the click so the share sheet still counts as a user gesture.
  let cardFile = null, version = 0;
  const share = typeof navigator.share === 'function' && typeof navigator.canShare === 'function' ? append(actions, 'button', 'tiny-button', '分享到…') : null;
  if (share) {
    share.type = 'button'; share.id = 'relation-card-share';
    share.addEventListener('click', async () => {
      const file = cardFile;
      if (!file || !navigator.canShare({files: [file]})) {share.textContent = '此浏览器不能分享图片，请下载 PNG'; return;}
      try {await navigator.share({files: [file], title: '玄枢'});}
      catch (e) {if (e.name !== 'AbortError') share.textContent = '分享失败，请下载 PNG';}
    });
  }
  const refresh = () => {
    drawRelationCard(canvas, data, withLuck);
    if (!share) return;
    const mine = ++version; cardFile = null; share.disabled = true; share.textContent = '分享到…';
    canvas.toBlob(blob => {
      if (!blob || mine !== version) return;
      cardFile = new File([blob], data.file, {type: 'image/png'}); share.disabled = false;
    }, 'image/png');
  };
  relationCardRefresh = refresh;
  refresh();
  if (dialog.showModal) dialog.showModal(); else dialog.setAttribute('open', '');
}

// Calculation cross-check: the summary that scripts/eval_crosscheck.py writes.
const CROSSCHECK_FIELDS = {lunar: '农历日期', day: '日柱', year: '年柱', month: '月柱', hour: '时柱',
  growth_stage: '日主十二长生（星运）', xun_kong: '四柱旬空',
  jie_month: '交节前后月柱', jie_year: '立春前后年柱', solar_terms: '节气时刻', moon_phases: '月相时刻',
  ming: '命宫', shen: '身宫', bureau: '五行局', stars: '十四主星落宫', transformations: '生年四化',
  other_stars: '其余辅星、杂曜落宫', cycles: '长生、博士、岁前、将前十二神', brightness: '主星与昌曲、火铃、羊陀庙旺利陷',
  natal: '原局四柱神煞', fortune: '大运流年干支神煞', char8ex: '后加五种原局神煞'};
const CROSSCHECK_FLOW_FIELDS = {flow_decade: '大限流曜', flow_year: '流年流曜（含年解）', flow_month: '流月流曜',
  flow_day: '流日流曜', flow_hour: '流时流曜', year_twelve: '流年岁前、将前十二神'};
const CROSSCHECK_CAUSES = {
  forecast: '朔离午夜太近，取决于 ΔT 预报，现在无法确定哪边对。',
  old_almanac: '只有 lunardate 不同；旧历书的算法容易把这样的朔算到午夜另一侧。',
  table: '只有 lunardate 不同；这份表的月份长度与天象不符。',
  unexplained: '尚未解释。'};
const CROSSCHECK_FIXES = {beijing_meridian: '1914、1916、1920 年各有一个月，初一原来比三家参考晚一天：民国初年按北京地方平时（东经 116°25′）编历，已改正。',
  ziwei_star_tables: '紫微辅星对照 iztro 时查出两张安星表有误：辛年天魁、天钺互换，封诰逆行。已按所引规则改正（辛年天魁在午、天钺在寅；封诰从寅宫起子时顺行），重跑后全部辅星一致。'};
const CROSSCHECK_REPORT = 'https://github.com/Kukutx/Viper/blob/main/xuanshu/docs/evals/README.md';
let crosscheckData = null;
function crosscheckTable(parent, columns, rows, cells) {
  const table = append(append(parent, 'div', 'table-wrap'), 'table', 'data-table crosscheck-table');
  const head = append(append(table, 'thead'), 'tr');
  columns.forEach(name => append(head, 'th', null, name));
  const body = append(table, 'tbody');
  rows.forEach(row => {
    const tr = append(body, 'tr', row.mismatches ? 'has-diff' : null);
    cells(row).forEach(([text, cls]) => append(tr, 'td', cls || null, text));
  });
  return table;
}
function countRows(parent, rows, labels = CROSSCHECK_FIELDS) {
  return crosscheckTable(parent, ['对照项', '参考库', '核对数', '不一致', '一致率'], rows, row => [
    [labels[row.field]], [row.reference, 'mono'], [row.checked.toLocaleString('en-US'), 'num'],
    [String(row.mismatches), 'num'], [(100 * (row.checked - row.mismatches) / row.checked).toFixed(3) + '%', 'num']]);
}
function renderCrosscheck(dialog) {
  const d = crosscheckData;
  append(dialog, 'p', null, '玄枢把农历、四柱、神煞、节气、月相和紫微排盘与独立的开源库逐项对照。脚本、固定版本的参考库和原始数据都在仓库里，任何人都能重跑。');
  texts(append(dialog, 'p', 'field-help'), '评测日期', ' ' + d.generated + ' · ', '年份', ' ' + d.years.join('–') + ' · ',
    Object.entries(d.references).map(([name, version]) => name + ' ' + version).join(', '));
  append(dialog, 'h4', null, '逐日对照（每天正午）');
  countRows(dialog, d.daily);
  append(dialog, 'h4', null, '节气与月相时刻（秒）');
  crosscheckTable(dialog, ['对照项', '参考库', '年份', '平均差', '95% 分位', '最大差'], d.instants, row => [
    [CROSSCHECK_FIELDS[row.field]], [row.reference, 'mono'], [row.period, 'mono'],
    [String(row.mean_abs_seconds), 'num'], [String(row.p95_abs_seconds), 'num'], [String(row.max_abs_seconds), 'num']]);
  append(dialog, 'p', 'field-help', '2025 年以后各库用各自的地球自转差（ΔT）预报，差距随年份变大；只有离交节或午夜只差几分钟时才会影响结果。');
  const zw = d.ziwei;
  append(dialog, 'h4', null, '紫微斗数对照');
  texts(append(dialog, 'p', 'field-help'), '随机出生时刻', ' ' + zw.births.toLocaleString('en-US'));
  countRows(dialog, zw.rows);
  texts(append(dialog, 'p', 'field-help'), '23:00 以后出生', ' · ', '默认 23:00 不换日，与 iztro 的“早子时”一致', ' ' + (zw.late_zi_same_day.checked - zw.late_zi_same_day.mismatches) + '/' + zw.late_zi_same_day.checked + ' · ',
    '选择「23:00 换日」后与 iztro 的“晚子时”一致', ' ' + (zw.late_zi_next_day.checked - zw.late_zi_next_day.mismatches) + '/' + zw.late_zi_next_day.checked);
  if (zw.late_zi_month_kept) texts(append(dialog, 'p', 'field-help'), '另有', ' ' + zw.late_zi_month_kept + ' ',
    '个出生在月末最后一天或闰月后半月：iztro 晚子时只把日数加一、不进月，玄枢按次日完整的农历日期排，这是规则不同，不是计算错误。');
  if (d.horoscope) {
    append(dialog, 'h4', null, '紫微运限对照');
    texts(append(dialog, 'p', 'field-help'), '随机出生与目标时刻', ' ' + d.horoscope.pairs.toLocaleString('en-US'));
    countRows(dialog, d.horoscope.rows.map(row => ({...row, reference: 'iztro_py'})), {...LAYER_NAMES, month: '流月（斗君）', hour: '流时'});
    if (d.horoscope.flow_rows) countRows(dialog, d.horoscope.flow_rows.map(row => ({...row, reference: 'iztro'})), CROSSCHECK_FLOW_FIELDS);
    if (d.horoscope.calendar_differs && !d.horoscope.unexplained) append(dialog, 'p', 'field-help', '流日、流时的少数差异都落在玄枢与 lunar_python 农历日期不同的月份（iztro 的农历取自 lunar_python），日数差一天，宫位就差一宫。');
    if (d.horoscope.unexplained) texts(append(dialog, 'p', 'field-help'), '另有', ' ' + d.horoscope.unexplained + ' ', '处运限差异尚未解释，清单见完整报告。');
  }
  if (d.shensha) {
    append(dialog, 'h4', null, '八字神煞对照');
    texts(append(dialog, 'p', 'field-help'), '共', ' ' + d.shensha.charts.toLocaleString('en-US') + ' ', '张盘（每天一张）', ' · ', d.shensha.stars + ' ', '种神煞逐柱比较',
      ...(d.shensha.generated ? [' · ', '这一节单独重跑于', ' ' + d.shensha.generated] : []));
    // The five stars @soul-atelier/bazi does not have are checked against @lunisolar/plugin-char8ex, on the natal chart only.
    const char8ex = d.shensha.char8ex;
    const shenshaTable = countRows(dialog, [...['natal', 'fortune'].map(field => ({field, reference: '@soul-atelier/bazi', ...d.shensha[field]})),
      ...(char8ex ? [{field: 'char8ex', reference: '@lunisolar/plugin-char8ex', ...char8ex.natal}] : [])]);
    shenshaTable.id = 'crosscheck-shensha';
    append(dialog, 'p', 'field-help', '参考库给阴干也排羊刃、孤辰寡宿兼以日支查、大运流年也标魁罡、太极贵人戊己只取辰戌丑未、红艳按今通行表、学堂词馆按日干查，与玄枢所引规则不同，这几处不比较。');
    if (char8ex) append(dialog, 'p', 'field-help', '后加的天厨贵人、十恶大败、阴差阳错、孤鸾、金神另与 @lunisolar/plugin-char8ex 对照，只比原局。它的孤鸾要日柱和时柱都在八个干支里才标，金神不论日干都标，与玄枢所引规则不同：这两种只比日柱或时柱，规则不同的盘不比较。');
  }
  append(dialog, 'h4', null, '仍有差异的月份');
  const list = append(dialog, 'ul', 'crosscheck-list'); list.id = 'crosscheck-differences';
  if (!d.differences.length) append(list, 'li', 'muted', '—');
  d.differences.forEach(item => {
    const li = append(list, 'li');
    texts(append(li, 'strong'), item.first + ' – ' + item.last);
    texts(li, ' · ' + item.references.join(', ') + ' · ', '朔离午夜', ' ' + item.minutes_from_midnight + ' ', '分钟', ' · ', CROSSCHECK_CAUSES[item.cause] || CROSSCHECK_CAUSES.unexplained);
  });
  if (d.fixes.length) {
    append(dialog, 'h4', null, '评测带来的修正');
    const fixes = append(dialog, 'ul', 'crosscheck-list');
    d.fixes.forEach(fix => append(fixes, 'li', null, CROSSCHECK_FIXES[fix.cause] || fix.months.join(', ')));
  }
  append(dialog, 'p', 'field-help', '这只核验计算是否正确，不评价命理解读是否应验。');
  const link = withIcon(append(dialog, 'a', 'docs-link', '完整报告与重跑方法'), 'external');
  link.href = CROSSCHECK_REPORT; link.target = '_blank'; link.rel = 'noopener';
}
async function openCrosscheck() {
  let dialog = $('#crosscheck-dialog');
  if (!dialog) {
    dialog = elt('dialog', 'share-dialog crosscheck-dialog'); dialog.id = 'crosscheck-dialog';
    dialog.setAttribute('aria-labelledby', 'crosscheck-title');
    document.body.append(dialog);
  }
  const draw = (fill) => {
    dialog.replaceChildren();
    const head = append(dialog, 'div', 'share-head');
    append(head, 'h3', null, '计算交叉核验').id = 'crosscheck-title';
    const close = append(head, 'button', 'tiny-button', '关闭'); close.type = 'button'; close.id = 'crosscheck-close';
    close.addEventListener('click', () => dialog.close());
    fill();
    // The wide tables scroll sideways on a phone: they get the same edge fade and keyboard stop as the page's own.
    requestAnimationFrame(markScrollAreas);
  };
  if (crosscheckData) draw(() => renderCrosscheck(dialog));
  else draw(() => append(dialog, 'p', 'field-help', '正在读取评测结果…'));
  if (!dialog.open) {if (dialog.showModal) dialog.showModal(); else dialog.setAttribute('open', '');}
  if (crosscheckData) return;
  try {
    const response = await fetch('/static/crosscheck-summary.json');
    if (!response.ok) throw new Error('HTTP ' + response.status);
    crosscheckData = await response.json();
  } catch (err) {
    draw(() => append(dialog, 'p', 'inline-msg', '读取评测结果失败：' + err.message));
    return;
  }
  draw(() => renderCrosscheck(dialog));
}
$('#crosscheck-open').addEventListener('click', openCrosscheck);
$('#crosscheck-footer').addEventListener('click', openCrosscheck);

// The demonstration date must remain explicitly identified until changed.
