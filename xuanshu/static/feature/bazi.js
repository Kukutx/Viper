'use strict';
// 八字: four pillars, the five-phase diagram, hidden stems, shensha and the reading page.
// 五行生克: the five phases on the 相生 circle (木→火→土→金→水→木) with the 相克 star inside (木→土→水→火→金→木).
// Each node is sized by how many stems and main branch qi of the chart belong to it and names the ten gods it stands
// for from the day master. With the hour unknown the pillars that time could change are not counted, and with the
// day pillar among them there is no day master to name the ten gods from.
const TEN_GOD_GROUPS = [['比劫', '比肩、劫财'], ['食伤', '食神、伤官'], ['财星', '偏财、正财'], ['官杀', '七杀、正官'], ['印星', '偏印、正印']];
const tenGodsOf = members => members.split('、');
let wuxingFocus = null, wuxingChart = null;  // the phase selected, kept while the same chart is shown
function chartElementCounts(b) {
  const unsettled = unsettledPillars(b), keys = PILLAR_KEYS.filter(k => !unsettled.has(k)), master = !unsettled.has('day');
  const surface = {}, hidden = {}, places = {}, hiddenPlaces = {}, gods = {};
  for (const e of PHASES) {surface[e] = 0; hidden[e] = 0; places[e] = []; hiddenPlaces[e] = [];}
  TEN_GOD_GROUPS.forEach(([, members]) => tenGodsOf(members).forEach(god => {gods[god] = [];}));
  const stemAt = {year: '年干', month: '月干', day: '日干', hour: '时干'}, branchAt = {year: '年支', month: '月支', day: '日支', hour: '时支'};
  keys.forEach(key => {
    const p = b.pillars[key];
    surface[p.stem_element] += 1; places[p.stem_element].push(stemAt[key] + p.stem);
    surface[p.branch_element] += 1; places[p.branch_element].push(branchAt[key] + p.branch);
    // The ten gods of the stems (the day stem is the day master itself) and of the hidden stems.
    if (master && gods[p.ten_god_of_stem]) gods[p.ten_god_of_stem].push(stemAt[key] + p.stem);
    p.hidden_stems.forEach(h => {
      const at = h.stem + '（' + branchAt[key] + p.branch + '）';
      hidden[h.element] += 1; hiddenPlaces[h.element].push(at);
      if (master && gods[h.ten_god]) gods[h.ten_god].push(at);
    });
  });
  return {surface, hidden, places, hiddenPlaces, gods, unsettled, master: master ? b.day_master_element : null};
}
function wuxingDiagram(parent, b, counts) {
  const master = counts.master;  // null when the day pillar, and so the day master, depends on the unknown hour
  if (wuxingChart !== b) {wuxingChart = b; wuxingFocus = master || PHASES[0];}
  // The box is a size container, so that the picture and the panel stack whenever the result column is narrow.
  const wrap = append(append(parent, 'div', 'wuxing-box'), 'div', 'wuxing'); wrap.id = 'wuxing';
  // Room on both sides for the captions beside the left and right nodes, which run outwards from them, and above
  // the top node for a two-line 日主 caption.
  const W = 580, H = 410, cx = 260, cy = 220, R = 124;
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', `-30 0 ${W} ${H}`); svg.setAttribute('class', 'wuxing-svg');
  svg.setAttribute('role', 'radiogroup'); svg.setAttribute('aria-label', '五行生克图');
  wrap.append(svg);
  const make = (tag, attrs, parentNode = svg) => {
    const node = document.createElementNS(SVG_NS, tag);
    Object.entries(attrs).forEach(([k, v]) => node.setAttribute(k, v));
    parentNode.append(node);
    return node;
  };
  const defs = make('defs', {});
  ['sheng', 'ke'].forEach(kind => {
    const marker = make('marker', {id: 'wx-arrow-' + kind, viewBox: '0 0 10 10', refX: 9, refY: 5, markerWidth: 7, markerHeight: 7, orient: 'auto-start-reverse'}, defs);
    make('path', {d: 'M0,1 L9,5 L0,9 z', class: 'wx-arrow-' + kind}, marker);
  });
  const angle = i => -Math.PI / 2 + 2 * Math.PI * i / 5;
  const pos = i => [cx + R * Math.cos(angle(i)), cy + R * Math.sin(angle(i))];
  const radius = e => 27 + Math.min(counts.surface[e], 5) * 3.4;
  const group = e => master ? TEN_GOD_GROUPS[(PHASES.indexOf(e) - PHASES.indexOf(master) + 5) % 5] : null;
  // Points on two nodes' rims facing each other, so that the arrows start and end at the discs.
  const ends = (i, j, bend = 0) => {
    const [x1, y1] = pos(i), [x2, y2] = pos(j), dx = x2 - x1, dy = y2 - y1, d = Math.hypot(dx, dy);
    const a = radius(PHASES[i]) + 4, z = radius(PHASES[j]) + 7, tilt = bend * 0.35;
    const ux = dx / d, uy = dy / d, px = -uy, py = ux;  // along the edge and across it
    return [x1 + (ux * Math.cos(tilt) - px * Math.sin(tilt)) * a, y1 + (uy * Math.cos(tilt) - py * Math.sin(tilt)) * a,
      x2 + (-ux * Math.cos(tilt) - px * Math.sin(tilt)) * z, y2 + (-uy * Math.cos(tilt) - py * Math.sin(tilt)) * z];
  };
  const edges = [];
  for (let i = 0; i < 5; i++) {
    // 相生 along the circle, bowed outwards; 相克 across it.
    [[(i + 1) % 5, 'sheng'], [(i + 2) % 5, 'ke']].forEach(([j, kind]) => {
      const edge = make('g', {class: 'wx-edge wx-' + kind});
      edge.dataset.from = PHASES[i]; edge.dataset.to = PHASES[j];
      if (kind === 'sheng') {
        const [x1, y1, x2, y2] = ends(i, j, -1), mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
        const qx = cx + (mx - cx) * 1.22, qy = cy + (my - cy) * 1.22;
        make('path', {d: `M${x1},${y1} Q${qx},${qy} ${x2},${y2}`, 'marker-end': 'url(#wx-arrow-sheng)'}, edge);
      } else {
        const [x1, y1, x2, y2] = ends(i, j);
        make('line', {x1, y1, x2, y2, 'marker-end': 'url(#wx-arrow-ke)'}, edge);
      }
      edges.push(edge);
    });
  }
  // One choice among five: a radio group with a single tab stop that the arrow keys, Home and End move.
  const select = (e, focus) => {
    wuxingFocus = e; show();
    if (focus) wrap.querySelector('#wuxing-' + ELEMENT_CLASS[e]).focus();
  };
  const nodes = PHASES.split('').map((e, i) => {
    const [x, y] = pos(i), r = radius(e), named = group(e);
    // A phase with none of the counted stems and branches gets a dashed rim, never a faded one.
    // The name read out is the phase as a word (translated like any label; no browser tooltip); the panel below says the rest.
    const node = make('g', {class: 'wx-node wx-el-' + ELEMENT_CLASS[e] + (e === master ? ' is-master' : '') + (counts.surface[e] ? '' : ' is-empty'), role: 'radio', id: 'wuxing-' + ELEMENT_CLASS[e], 'aria-label': e});
    node.dataset.element = e;
    make('circle', {cx: x, cy: y, r: r + (e === master ? 10 : 6), class: 'wx-focus-ring'}, node);
    if (e === master) make('circle', {cx: x, cy: y, r: r + 5, class: 'wx-master-ring'}, node);
    make('circle', {cx: x, cy: y, r, class: 'wx-disc'}, node);
    // The phase is drawn as its character in every language, like the pillars; the label carries the word.
    make('text', {x, y: y + 3, 'text-anchor': 'middle', class: 'wx-char ' + elementClass(e), 'data-no-i18n': ''}, node).textContent = e;
    make('text', {x, y: y + 20, 'text-anchor': 'middle', class: 'wx-count'}, node).textContent = String(counts.surface[e]);
    // The ten-god group (and 日主) outside the disc, away from the centre; none without a day master.
    if (named) {
      const out = r + 13, ox = x + Math.cos(angle(i)) * out, oy = y + Math.sin(angle(i)) * out;
      const anchor = Math.cos(angle(i)) > 0.3 ? 'start' : Math.cos(angle(i)) < -0.3 ? 'end' : 'middle';
      const top = Math.sin(angle(i)) < -0.5;
      const lines = e === master ? ['日主', named[0]] : [named[0]];
      const first = top ? oy - 7 - (lines.length - 1) * 20 : oy + (Math.sin(angle(i)) > 0.5 ? 15 : 4) - (lines.length - 1) * 10;
      const caption = make('text', {x: ox, y: first, 'text-anchor': anchor, class: 'wx-group'}, node);
      lines.forEach((text, n) => {const span = make('tspan', {x: ox, dy: n ? 20 : 0}, caption); span.textContent = text;});
    }
    node.addEventListener('click', () => select(e, false));
    node.addEventListener('keydown', event => {
      const k = PHASES.indexOf(e);
      const to = {ArrowRight: k + 1, ArrowDown: k + 1, ArrowLeft: k + 4, ArrowUp: k + 4, Home: 0, End: 4}[event.key];
      if (event.key === 'Enter' || event.key === ' ') {event.preventDefault(); select(e, false);}
      else if (to !== undefined) {event.preventDefault(); select(PHASES[to % 5], true);}
    });
    return node;
  });
  const legend = append(wrap, 'div', 'wuxing-legend');
  [['wx-key-sheng', '相生'], ['wx-key-ke', '相克'], ...(master ? [['wx-key-master', '日主']] : [])]
    .forEach(([cls, text]) => {const item = append(legend, 'span'); append(item, 'i', cls); item.append(text);});
  const detail = append(wrap, 'div', 'wuxing-detail'); detail.id = 'wuxing-detail'; detail.setAttribute('aria-live', 'polite');
  function show() {
    const e = wuxingFocus, k = PHASES.indexOf(e), named = group(e);
    nodes.forEach(node => {
      const on = node.dataset.element === e;
      node.classList.toggle('is-focus', on); node.setAttribute('aria-checked', String(on)); node.setAttribute('tabindex', on ? '0' : '-1');
    });
    edges.forEach(edge => edge.classList.toggle('is-on', edge.dataset.from === e || edge.dataset.to === e));
    detail.replaceChildren();
    const head = append(detail, 'h5');
    append(head, 'b', elementClass(e), e);
    if (named) {append(head, 'span', null, named[0]); append(head, 'small', 'muted', named[1]);}
    if (e === master) append(head, 'span', 'wuxing-master', '日主 ' + b.day_master);
    const line = (label, items) => {
      const row = append(detail, 'p', 'wuxing-line');
      append(row, 'span', 'wuxing-label', label); append(row, 'b', null, String(items.length));
      append(row, 'span', null, items.length ? items.join('、') : '—');
    };
    line('明干与地支本气', counts.places[e]);
    line('藏干', counts.hiddenPlaces[e]);
    if (named) tenGodsOf(named[1]).forEach(god => line(god, counts.gods[god]));
    // Each phase in its own element, so that it is translated as a word.
    const cycle = (label, chain) => {
      const row = append(detail, 'p', 'wuxing-line wuxing-cycle');
      append(row, 'span', 'wuxing-label', label);
      const flow = append(row, 'span', 'wuxing-flow');
      chain.forEach((x, n) => {if (n) flow.append(' → '); append(flow, 'b', elementClass(x), x);});
    };
    cycle('相生', [PHASES[(k + 4) % 5], e, PHASES[(k + 1) % 5]]);
    cycle('相克', [PHASES[(k + 3) % 5], e, PHASES[(k + 2) % 5]]);
  }
  show();
}
// Each person's five phases: how many stems and branches of the known pillars belong to each (no hidden stems; a
// pillar not known is left out), and what each phase is to that person's day master.
let luckData = null, luckKey = null, luckPending = false, luckDecade = null;
const luckKeyNow = () => JSON.stringify([currentInput, currentHourUnknown]);
function ensureLuck() {
  const key = luckKeyNow();
  if (luckKey === key || luckPending) return;
  luckPending = true;
  // Without the hour, relations with the (placeholder) hour pillar are left out.
  postJSON('/api/dayun', {birth: currentInput, periods: 9, include_years: true, hour_unknown: currentHourUnknown})
    .then(data => {luckData = data;}).catch(() => {luckData = null;})
    .finally(() => {
      luckPending = false; luckKey = key; luckDecade = null; if (active === 'bazi') render();
      const dialog = $('#share-dialog'); if (dialog && dialog.open && shareRefresh) shareRefresh();  // the text chart lists the decades
    });
}
// A luck or year pillar against the natal chart. In the cells, short marks in chart notation (冲月: clashes the
// month branch; 合 刑 害 likewise, 同 for the same branch; 日空 年空 for the voids); the full text in the caption and title.
const natalMarkList = n => n.branch_relations.flatMap(r => r.labels.map(l => [(l === '同支' ? l.charAt(0) : l.slice(-1)) + nameMap[r.pillar].charAt(0), LINK_CLASS[l] || 'same']))
  .concat(n.void_of.map(v => [v === 'day' ? '日空' : '年空', 'void']));
// A mark is a relation and the natal pillar it is with: 冲月, or 日空 for the day pillar's void. It stays two characters
// in Chinese and Japanese (沖月、害時 in 繁體, 害時 in Japanese) and reads Clash M in English; the translator leaves
// the badges alone, so each keeps its source and is relabelled when the language changes. The words live here rather
// than in the dictionary, where a one-character entry would rename every text that is just 合 or 空.
const MARK_WORDS = {合: 'Combine', 冲: 'Clash', 刑: 'Punish', 害: 'Harm', 同: 'Same', 空: 'Void'};
const MARK_PILLARS = {年: 'Y', 月: 'M', 日: 'D', 时: 'H'};
function markLabel(text) {
  const lang = typeof uiLang === 'undefined' ? 'zh-CN' : uiLang;
  if (lang === 'ja') return text.replace(/时/, '\u6642');  // 時
  if (lang !== 'en') return calT(text);
  const [relation, pillar] = MARK_PILLARS[text[0]] ? [text[1], text[0]] : [text[0], text[1]];
  return MARK_WORDS[relation] + ' ' + MARK_PILLARS[pillar];
}
const calendarMark = text => exportLang() ? markLabel(text) : text;
function natalMarks(parent, n) {
  const marks = natalMarkList(n);
  if (!marks.length) return;
  const line = append(parent, 'span', 'luck-marks'); line.setAttribute('data-no-i18n', '');
  marks.forEach(([text, kind]) => {append(line, 'span', 'luck-mark link-' + kind, markLabel(text)).dataset.mark = text;});
}
document.addEventListener('xuanshu-language', () => document.querySelectorAll('.luck-mark[data-mark]').forEach(mark => {mark.textContent = markLabel(mark.dataset.mark);}));
function natalText(n) {
  const parts = [n.growth_stage && '星运 ' + n.growth_stage, '自坐 ' + n.self_stage, '纳音 ' + n.na_yin].filter(Boolean);
  n.void_of.forEach(v => parts.push(v === 'day' ? '落日空' : '落年空'));
  n.stem_relations.forEach(r => parts.push(nameMap[r.pillar] + r.stem + '：' + r.labels.map(l => l === '相冲' ? n.pillar[0] + r.stem + l : l).join('·')));
  n.branch_relations.forEach(r => parts.push(nameMap[r.pillar] + r.branch + '：' + n.pillar[1] + r.branch + r.labels.join('·')));
  n.branch_groups.forEach(g => parts.push(g.branches + (g.kind === '三合' ? '三合局' : '三会方') + '（' + g.element + '）'));
  if ((n.shensha || []).length) parts.push(['神煞', n.shensha.map(x => x.name).join('、')].join(' '));
  return parts.join(' · ');
}
function renderLuckStrip(parent, b) {
  const box = append(parent, 'section', 'luck');
  append(box, 'h4', 'subheading', '大运与流年');
  if (currentInput.gender === 'unspecified') {append(box, 'p', 'field-help', '在出生资料里选择性别后，按年干阴阳和性别排出大运顺逆。'); return;}
  if (luckKey !== luckKeyNow()) {ensureLuck(); append(box, 'p', 'field-help', '正在排大运…'); return;}
  if (!luckData) {append(box, 'p', 'inline-msg', '大运暂时排不出来，可以在「大运干支」里单独计算。'); return;}
  // 虚龄 counts from the lunar birth year, which is the previous civil year for births before the new year.
  const birthYear = b.lunar_date.year, thisYear = new Date().getFullYear();
  const decades = luckData.periods.map(d => ({...d, from: Number(d.approx_start_local.slice(0, 4)), to: Number(d.approx_end_local_exclusive.slice(0, 4))}));
  const now = decades.findIndex(d => thisYear >= d.from && thisYear < d.to);
  if (luckDecade === null) luckDecade = Math.max(now, 0);
  const strip = append(box, 'div', 'luck-strip');
  decades.forEach((d, i) => {
    const btn = append(strip, 'button', 'luck-cell luck-decade' + (i === luckDecade ? ' active' : '') + (i === now ? ' now' : ''));
    btn.type = 'button'; btn.id = 'luck-decade-' + i; btn.setAttribute('aria-pressed', String(i === luckDecade));
    append(btn, 'small', 'luck-god', tenGodOf(b.day_master, d.pillar[0]));
    append(btn, 'b', 'luck-char ' + stemClass(d.pillar[0]), d.pillar[0]);
    append(btn, 'b', 'luck-char ' + branchClass(d.pillar[1]), d.pillar[1]);
    if (d.natal_interactions) append(btn, 'small', 'luck-stage', d.natal_interactions.growth_stage);
    append(btn, 'small', null, d.from + '–' + (d.to - 1));
    const age = append(btn, 'small', 'luck-age'); age.append('起运'); age.append(' ' + Math.round(d.approx_start_age_years));
    if (d.natal_interactions) {natalMarks(btn, d.natal_interactions); tip(btn, natalText(d.natal_interactions));}
    btn.addEventListener('click', () => {luckDecade = i; render();});
  });
  const d = decades[luckDecade];
  append(box, 'p', 'luck-caption', `${d.pillar} 大运 · ${d.from}–${d.to - 1}`);
  if (d.natal_interactions) append(box, 'p', 'luck-natal', natalText(d.natal_interactions));
  const years = append(box, 'div', 'luck-years');
  const yearInfo = new Map((d.years || []).map(x => [x.year, x]));
  for (let y = d.from; y < d.to; y++) {
    const pillar = yearPillarOf(y), info = yearInfo.get(y);
    const btn = append(years, 'button', 'luck-cell luck-year' + (y === thisYear ? ' now' : ''));
    btn.type = 'button'; btn.id = 'luck-year-' + y;
    const supported = y >= 1901 && y <= 2099;
    tip(btn, supported ? '在紫微盘打开 ' + y + ' 年流年层' : '超出 1901–2099 的计算范围');
    append(btn, 'small', null, String(y));
    const chars = append(btn, 'span', 'luck-pair');
    append(chars, 'b', stemClass(pillar[0]), pillar[0]); append(chars, 'b', branchClass(pillar[1]), pillar[1]);
    append(btn, 'small', 'luck-god', tenGodOf(b.day_master, pillar[0]));
    const age = append(btn, 'small', 'luck-age'); age.append('虚龄'); age.append(' ' + (y - birthYear + 1));
    if (info) {append(btn, 'small', 'luck-stage', info.growth_stage); natalMarks(btn, info); tip(btn, y + ' ' + pillar + ' · ' + natalText(info) + ' · ' + btn.getAttribute('data-tip'));}
    if (!supported) {btn.disabled = true; continue;}
    btn.addEventListener('click', () => {
      ziweiLayer = {mode: 'year', decade: null, year: y, date: null};
      activateTab(tabs.find(t => t.dataset.tab === 'ziwei'));
      announce('紫微盘已切到 ' + y + ' 年流年层');
    });
  }
  append(box, 'p', 'field-help', '十神按日主看天干，下面的小字是日主在该支的星运。格子底部是与原局地支的关系：冲月是与月柱六冲，合、刑、害同理，同是同支；日空、年空是落在日柱或年柱的旬空。所选大运的天干关系、三合三会和神煞写在上方一行，流年的写在悬停说明里。只列关系与标签，不判断吉凶。交运年份由三日折一岁换算，是近似值；流年以立春换年。点流年会在紫微盘打开同一年的流年层。');
}
// Relations between the four pillars as brackets from the centre of one pillar to the centre of another, stems above
// the pillars and branches below; the shortest brackets sit next to the pillars. Every bracket carries its label.
const PILLAR_KEYS = ['year', 'month', 'day', 'hour'];
function pillarLinks(parent, links, below) {
  if (!links.length) return null;
  const rows = [];
  links.map(l => ({...l})).sort((a, b) => (a.to - a.from) - (b.to - b.from) || a.from - b.from).forEach(l => {
    let row = rows.find(r => r.every(o => l.to < o.from || l.from > o.to));
    if (!row) rows.push(row = []);
    row.push(l);
  });
  const box = append(parent, 'div', 'pillar-links' + (below ? ' below' : ''));
  box.setAttribute('aria-label', below ? '地支关系' : '天干关系');
  (below ? rows : [...rows].reverse()).forEach(row => {
    const line = append(box, 'div', 'pillar-link-row');
    row.forEach(l => {
      const item = append(line, 'div', 'pillar-link link-' + l.kind);
      item.style.gridColumn = `${l.from + 1} / ${l.to + 2}`;
      item.style.setProperty('--n', String(l.to - l.from + 1));
      append(item, 'span', 'pillar-link-arc');
      append(item, 'span', 'pillar-link-label', l.label);
    });
  });
  return box;
}
function baziLinks(b) {
  const at = key => PILLAR_KEYS.indexOf(key);
  const stems = (b.stem_relations || []).filter(x => x.labels.length).map(x => ({from: at(x.a), to: at(x.b), pillars: [x.a, x.b],
    kind: x.labels[0] === '相冲' ? 'clash' : 'combine', label: x.labels.map(l => l === '相冲' ? x.stems.replace('/', '') + '相冲' : l).join('·')}));
  const branches = b.branch_relations.filter(x => x.labels.length).map(x => ({from: at(x.a), to: at(x.b), pillars: [x.a, x.b],
    kind: LINK_CLASS[x.labels[0]] || 'same', label: x.branches.replace('/', '') + x.labels.join('·')}))
    .concat((b.branch_groups || []).map(g => {
      const columns = g.pillars.map(at);
      return {from: Math.min(...columns), to: Math.max(...columns), kind: 'group', pillars: g.pillars, branches: g.branches,
        label: g.branches + (g.kind === '三合' ? '三合局' : '三会方') + '（' + g.element + '）'};
    }));
  return {stems, branches};
}
function renderBazi(b) {
  title(result, '四柱命式', '太阳节令 · 藏干十神 · 纳音 · 星运 · 空亡');
  const links = baziLinks(b);
  pillarLinks(result, links.stems, false);
  const grid = append(result, 'div', 'pillar-grid');
  for (const [key, p] of Object.entries(b.pillars)) {
    const box = append(grid, 'div', 'pillar' + (key === 'day' ? ' day-master' : ''));
    if (key === 'day') append(box, 'span', 'pillar-badge', '日主');
    append(box, 'div', 'pillar-head', nameMap[key]);
    append(box, 'div', 'pillar-god', p.ten_god_of_stem);
    append(box, 'div', 'pillar-stem ' + elementClass(p.stem_element), p.stem);
    // A branch inside the day pillar's or the year pillar's 旬空 is marked beside its tile, or under it in a narrow
    // pillar: the mark follows the tile rather than sitting in it, so the tile keeps the size of the stem's.
    const branchBox = append(box, 'div', 'pillar-branch-box');
    append(branchBox, 'div', 'pillar-branch ' + elementClass(p.branch_element), p.branch);
    if ((p.void_of || []).length) {
      const mark = append(branchBox, 'span', 'void-mark', p.void_of.map(k => k === 'day' ? '日空' : '年空').join('·'));
      tip(mark, p.void_of.map(k => k === 'day' ? '落在日柱旬空' : '落在年柱旬空').join('；'));
    }
    append(box, 'div', 'pillar-sub', p.stem_element + ' / ' + p.branch_element);
    const hidden = append(box, 'div', 'pillar-hidden');
    hidden.setAttribute('aria-label', '藏干');
    p.hidden_stems.forEach(h => {
      const row = append(hidden, 'span', 'hidden-stem');
      append(row, 'b', elementClass(h.element), h.stem); row.append(h.ten_god);
    });
    if (p.growth_stage) {
      const stage = append(box, 'div', 'pillar-stage');
      append(stage, 'span', 'pillar-stage-label', '星运'); append(stage, 'b', null, p.growth_stage);
      append(stage, 'span', 'pillar-stage-label', '自坐'); append(stage, 'b', null, p.self_stage);
      const empty = append(box, 'div', 'pillar-stage');
      append(empty, 'span', 'pillar-stage-label', '空亡'); append(empty, 'b', null, p.xun_kong);
    }
    append(box, 'div', 'pillar-nayin', '纳音：' + p.na_yin);
    const sha = append(box, 'div', 'pillar-shensha');
    append(sha, 'span', 'pillar-stage-label', '神煞');
    // A noon placeholder is not a real hour pillar, so it carries no stars either.
    if (key === 'hour' && currentHourUnknown) append(sha, 'span', 'muted', '时辰不详');
    else if (shenshaUnsettled(b)) append(sha, 'span', 'muted', '随时辰而定');
    else if (!(p.shensha || []).length) append(sha, 'span', 'muted', '—');
    else p.shensha.forEach(x => {const tag = append(sha, 'span', 'shensha-tag', x.name); tip(tag, shenshaBasis(x));});
  }
  pillarLinks(result, links.branches, true);
  renderLuckStrip(result, b);
  const counts = chartElementCounts(b);
  append(result, 'h4', 'subheading', '五行生克');
  wuxingDiagram(result, b, counts);
  append(result, 'p', 'field-help', '外圈箭头是相生，内圈虚线是相克；圆的大小和其中的数字是明干与地支本气的个数，圆外是该五行对日主而言的十神类别。点一个五行看它在四柱里的位置和生克关系，方向键可以逐个切换。');
  if (currentHourUnknown) append(result, 'p', 'field-help', wuxingUnsettledNote(counts.unsettled));
  append(result, 'h4', 'subheading', '五行分布');
  elementBars(result, counts.surface, counts.hidden);
  append(result, 'h4', 'subheading', '地支关系标签与藏干统计');
  const relationBox = append(result, 'div', 'relationship-grid');
  (b.stem_relations || []).filter(x => x.labels.length).forEach(x => append(relationBox, 'div', 'symbol-tag', `${nameMap[x.a]}·${nameMap[x.b]} ${x.stems} ${x.labels.join(' / ')}`));
  b.branch_relations.filter(x => x.labels.length).forEach(x => append(relationBox, 'div', 'symbol-tag', `${nameMap[x.a]}·${nameMap[x.b]} ${x.branches} ${x.labels.join(' / ')}`));
  (b.branch_groups || []).forEach(g => append(relationBox, 'div', 'symbol-tag', `${g.pillars.map(k => nameMap[k]).join('·')} ${g.branches} ${g.kind}（${g.element}）`));
  if (!relationBox.childElementCount) append(relationBox, 'p', 'info-inline', '当前四柱无所列特定关系标签');
  append(result, 'p', 'info-inline', '星运是日主在各柱地支的十二长生，自坐是各柱天干在本柱地支的十二长生（阳干顺行、阴干逆行，火土同宫）；空亡是各柱所在旬余下的两个地支，地支上的「日空」「年空」表示它落在日柱或年柱的旬空里。');
  renderShenshaRules(result, b);
  // From the same pillars as the picture and the bars, so that an unknown hour leaves the same pillars out here too.
  const cnt = PHASES.split('').map(e => `${e}${counts.hidden[e]}`).join(' · ');
  append(result, 'p', 'info-inline', '藏干元素出现次数（不加权）：' + cnt);
  meta(result, [
    `日主 ${b.day_master} · ${b.day_master_element}`,
    `农历 ${b.lunar_date.year}年${b.lunar_date.is_leap_month ? '闰' : ''}${b.lunar_date.month}月${b.lunar_date.day}日`,
    `换日 ${b.rules.day_boundary}`,
    `时制 ${b.time_basis.mode} · 偏移 ${b.time_basis.effective_shift_minutes.toFixed(1)} 分钟`,
  ]);
  rules(result, [
    {label: '上一节令', value: b.jie_boundaries.previous.name, detail: b.jie_boundaries.previous.instant.replace('T', ' ')},
    {label: '下一节令', value: b.jie_boundaries.next.name, detail: b.jie_boundaries.next.instant.replace('T', ' ')},
  ]);
  note(result, '藏干顺序为传统本气、中气、余气；计数仅统计明干和地支本气，不判断喜忌、旺衰与命运。颜色只标示五行归属。');
}
// 神煞: which natal values place a star on a pillar, and a table of the rule and source of each star the chart shows.
const SHENSHA_BASIS = {day_stem: '日干', year_stem: '年干', day_branch: '日支', year_branch: '年支', month_branch: '月支', day_pillar: '日柱', year_nayin: '年柱纳音'};
const shenshaBasis = star => '查法起点：' + star.by.map(x => SHENSHA_BASIS[x.basis] + ' ' + x.value).join('、');
// With the hour unknown any time of the birth day is possible, so the noon placeholder's hour pillar is not known;
// a jie inside that day changes the month pillar (立春 the year pillar too), and the 23:00 day change or a solar-time
// shift can move the day pillar. A cautious reading, off the chart alone, of the first-and-last-minute check in app/group.py.
// The UTC offset (minutes east) of a zone at a wall-clock minute of a date, from the browser's zone data.
function zoneOffsetAt(zone, date, minute, guess) {
  try {
    const format = new Intl.DateTimeFormat('en-US', {timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit'});
    const wallOf = instant => {const p = {}; format.formatToParts(new Date(instant)).forEach(x => {p[x.type] = x.value;}); return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute);};
    const wall = Date.parse(date + 'T00:00:00Z') + Math.floor(minute) * 60000;
    let offset = guess;
    for (let i = 0; i < 2; i++) offset = (wallOf(wall - offset * 60000) - (wall - offset * 60000)) / 60000;
    return offset;
  } catch (_) {return guess;}
}
// With the hour unknown the chart stands on a placeholder time, and the day the engine counts can still move: a solar
// time ahead of or behind the clock, or the 23:00 day change, can carry the first or last moment of the birth date
// into the day before or after. Day offsets (as the engine counts them: the effective date, plus one from 23:00 with
// the 23:00 change) of the first moment, the placeholder and the last moment. In solar time the shift follows the
// zone offset, so a clock-change day is counted with the offset in force at each end.
function birthDayOffsets(b) {
  const t = currentInput.birth_datetime, date = t.slice(0, 10), here = +t.slice(11, 13) * 60 + +t.slice(14, 16);
  const basis = b.time_basis, shift = basis.effective_shift_minutes || 0, base = basis.civil_utc_offset_minutes || 0;
  const at = minute => {
    const zone = basis.mode === 'clock' ? 0 : base - zoneOffsetAt(currentInput.timezone, date, minute, base);
    const e = minute + shift + zone, d = Math.floor(e / 1440);
    return d + (currentInput.late_zi_day_rollover && e - d * 1440 >= 1380 ? 1 : 0);
  };
  return {first: at(0), here: at(here), last: at(1440 - 1 / 60)};
}
function unsettledPillars(b) {
  const out = new Set();
  if (!currentHourUnknown) return out;
  out.add('hour');
  const day = currentInput.birth_datetime.slice(0, 10);
  [b.jie_boundaries.previous, b.jie_boundaries.next].filter(j => j.instant.slice(0, 10) === day).forEach(j => {
    out.add('month');
    if (j.name === '立春') out.add('year');
  });
  const days = birthDayOffsets(b);
  if (days.first !== days.here || days.last !== days.here) out.add('day');
  return out;
}
// The stars those pillars place are then not settled either.
function shenshaUnsettled(b) {return unsettledPillars(b).size > 1;}
// The four transformations follow the lunar year's stem. With the day depending on the hour, the year is open when
// the day can move across the lunar new year: forward past the end of the twelfth month, or back past the first
// day of the first month, by as many days as the first or last moment of the birth date moves.
function lunarYearOpen(b, z) {
  if (!unsettledPillars(b).has('day')) return false;
  const lunar = z.lunar_date, days = birthDayOffsets(b);
  return (days.last > days.here && lunar.month === 12 && lunar.month_days - lunar.day < days.last - days.here)
    || (days.first < days.here && lunar.month === 1 && !lunar.is_leap_month && lunar.day <= days.here - days.first);
}
// Which pillars the five-phase counts leave out with the hour unknown, as one sentence per case (each translated whole).
function wuxingUnsettledNote(unsettled) {
  const year = unsettled.has('year'), month = unsettled.has('month'), day = unsettled.has('day');
  if (day && year) return '时辰不详：时柱按 12:00 占位；出生当天立春，又按 23:00 换日或按太阳时换算，年柱、月柱、日柱都随时辰而定。这四柱都不计入，日主未定，也不标十神。';
  if (day && month) return '时辰不详：时柱按 12:00 占位；出生当天交节，又按 23:00 换日或按太阳时换算，月柱、日柱随时辰而定。这三柱都不计入，日主未定，也不标十神。';
  if (day) return '时辰不详：时柱按 12:00 占位；按 23:00 换日或按太阳时换算，日柱也随时辰而定。这两柱都不计入，日主未定，也不标十神。';
  if (year) return '时辰不详：时柱按 12:00 占位；出生当天立春，年柱、月柱随时辰而定。这三柱都不计入。';
  if (month) return '时辰不详：时柱按 12:00 占位；出生当天交节，月柱随时辰而定。这两柱都不计入。';
  return '时辰不详，时柱按 12:00 占位，不计入。';
}
function shenshaPillars(b) {
  const keys = currentHourUnknown ? PILLAR_KEYS.slice(0, 3) : PILLAR_KEYS;
  return keys.flatMap(k => (b.pillars[k].shensha || []).map(x => ({...x, pillar: k})));
}
function renderShenshaRules(parent, b) {
  const found = shenshaPillars(b);
  append(parent, 'h4', 'subheading', '神煞与查法出处');
  if (shenshaUnsettled(b)) {
    append(parent, 'p', 'info-inline', '出生时辰不详，而出生当天交节、按 23:00 换日或按太阳时换算，年柱、月柱或日柱可能随时辰变化，神煞也随之不同，这里不列；确定时辰后再看。');
    return;
  }
  if (!found.length) {append(parent, 'p', 'info-inline', currentHourUnknown ? '已知的年、月、日三柱没有所收二十六种神煞。' : '四柱没有所收二十六种神煞。'); return;}
  const table = append(append(parent, 'div', 'table-wrap'), 'table', 'data-table shensha-table'); table.id = 'shensha-rules';
  const head = append(append(table, 'thead'), 'tr');
  ['神煞', '所在', '查法', '出处'].forEach(x => {append(head, 'th', null, x).scope = 'col';});
  const body = append(table, 'tbody');
  (b.shensha_rules || []).filter(r => found.some(x => x.name === r.name)).forEach(r => {
    const tr = append(body, 'tr');
    append(tr, 'th', 'shensha-name', r.name).scope = 'row';
    const where = append(tr, 'td', 'shensha-places');
    // One pillar per line, so no list separator needs translating.
    found.filter(x => x.name === r.name).forEach(x => {
      const item = append(where, 'span', 'shensha-where', nameMap[x.pillar] + b.pillars[x.pillar].text); tip(item, shenshaBasis(x));
    });
    stackLabel(append(tr, 'td', 'dy-fit-cell shensha-rule'), '查法').append(r.rule);
    stackLabel(append(tr, 'td', 'muted shensha-source'), '出处').append(r.source);
  });
  // The rule is a sentence: under 12em it wraps a few characters to a line, so the rows stack instead.
  table.dataset.fitEm = '12';
  stackTable(table);
  append(parent, 'p', 'info-inline', '神煞是传统标签：只收能在古籍里查到安法的二十六种，以日干、年干、年支、日支、月支和年柱纳音查四柱，时柱不作查法起点；同一种神煞各家表格不尽相同（如阴干是否有羊刃、红艳的几干），这里按所列出处，引文由繁体原书或录文转为简体。只列名称，不断吉凶。');
}
registerFeature('bazi', {chartPages: {bazi: () => {if (currentHourUnknown) renderHourUnknown(result); renderBazi(current.bazi);}}});
