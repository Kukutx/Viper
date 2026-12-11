'use strict';
// 规则对照: one birth record under every common rule choice.
let ruleMatrixResult = null, ruleMatrixKey = null, ruleMatrixError = '', ruleMatrixOnlyDiff = false, ruleMatrixFocus = null;
// A sexagenary pair or a lone branch in its element colours; other values as plain text.
// The coloured characters are kept from translation; the rest (宫名, 五行局, stars) is translated as usual.
function ganzhiValue(parent, text) {
  const glyph = (cls, ch) => {append(parent, 'span', cls, ch).dataset.noI18n = '';};
  if (text.length === 2 && STEM_ORDER.includes(text[0]) && BRANCH_ORDER.includes(text[1])) {glyph(stemClass(text[0]), text[0]); glyph(branchClass(text[1]), text[1]); return parent;}
  // A lunar date led by its year pillar (庚辰年七月十七): the pillar in colour, then the month and day. English names
  // the year by its pillar alone, so 年 is a separator there.
  const dated = /^(.)(.)年(.+)$/.exec(text);
  if (dated && STEM_ORDER.includes(dated[1]) && BRANCH_ORDER.includes(dated[2])) {
    glyph(stemClass(dated[1]), dated[1]); glyph(branchClass(dated[2]), dated[2]);
    parent.append(calLang() === 'en' ? ' · ' : '年'); append(parent, 'span', null, dated[3]);
    return parent;
  }
  if (BRANCH_ORDER.includes(text[0]) && (text.length === 1 || text.startsWith(' · ', 1))) {
    glyph(branchClass(text[0]), text[0]);
    if (text.length > 1) {parent.append(' · '); append(parent, 'span', null, text.slice(4));}
    return parent;
  }
  append(parent, 'span', null, text); return parent;
}
// Minutes between two local readings ("YYYY-MM-DDTHH:MM"), read as wall-clock values.
const readingMinutes = (a, b) => Math.round((Date.parse(a + ':00Z') - Date.parse(b + ':00Z')) / 60000);
function ruleShift(parent, row, base) {
  const minutes = readingMinutes(row.effective_reading, base.effective_reading);
  const time = row.effective_reading.slice(0, 10) === base.effective_reading.slice(0, 10) ? row.effective_reading.slice(11, 16) : row.effective_reading.replace('T', ' ');
  append(parent, 'b', 'rm-time', time);
  if (!minutes) {append(parent, 'span', 'muted', '时刻不变'); return;}
  const shift = append(parent, 'span', 'rm-shift');
  shift.append(minutes < 0 ? '−' : '+'); durationText(shift, Math.abs(minutes));
  tip(shift, calT(minutes < 0 ? '比当前设置早' : '比当前设置晚'));
}
function ruleApply(parent, row, id) {
  if (row.is_baseline || !row.differs.length) return;
  if (!row.applicable) {append(parent, 'small', 'muted', '需手动改时间'); return;}
  const apply = append(parent, 'button', 'tiny-button', '套用'); apply.type = 'button'; apply.id = id;
  apply.setAttribute('aria-label', calT('套用') + ' ' + row.label.split(' + ').map(calT).join(' + '));
  apply.addEventListener('click', () => {setInput(row.settings); form.requestSubmit(); setFeedback('已套用：' + row.label);});
}
function renderRuleMatrix() {
  title(result, '规则差异对照', '同一份出生资料换用各家常见规则重排 · 看哪些字段会变');
  const request = {birth: currentInput, hour_unknown: currentHourUnknown};
  const key = JSON.stringify(request);
  if (ruleMatrixKey !== key) {
    ruleMatrixKey = key; ruleMatrixResult = null; ruleMatrixError = ''; ruleMatrixFocus = null;
    postJSON('/api/rule-matrix', request)
      .then(data => {if (ruleMatrixKey === key) ruleMatrixResult = data;})
      .catch(err => {if (ruleMatrixKey === key) ruleMatrixError = err.message;})
      .finally(() => {if (active === 'rule-matrix') render();});
  }
  if (ruleMatrixError) {append(result, 'p', 'inline-msg', '对照失败：' + ruleMatrixError); return;}
  if (!ruleMatrixResult) {append(result, 'p', 'field-help', '正在按各种规则重新排盘…'); loadingGhost(result, 'table'); return;}
  const m = ruleMatrixResult, s = m.summary, base = m.rows[0];
  const fieldLabel = Object.fromEntries(m.fields.map(f => [f.key, f.label]));
  const cards = append(result, 'div', 'rule-summary');
  const same = append(cards, 'div', 'rule-card');
  texts(append(same, 'strong', 'rule-big'), String(s.identical_variants), ' / ', String(s.variants));
  append(same, 'small', null, '种不同规则下结果与当前完全相同');
  const stable = append(cards, 'div', 'rule-card');
  append(stable, 'small', null, '不受规则影响');
  const stableChips = append(stable, 'div', 'rule-chips');
  if (!s.stable_fields.length) append(stableChips, 'span', 'muted', '—');
  const keyOf = Object.fromEntries(m.fields.map(f => [f.label, f.key]));
  s.stable_fields.forEach(name => {
    const chip = append(stableChips, 'span', 'relation-chip rel-harmony rm-stable');
    append(chip, 'span', null, name); ganzhiValue(append(chip, 'b'), base.values[keyOf[name]] || '');
  });
  const moving = append(cards, 'div', 'rule-card');
  append(moving, 'small', null, '会随规则变化');
  const movingChips = append(moving, 'div', 'rule-chips');
  if (!s.sensitive_fields.length) append(movingChips, 'span', 'muted', '—');
  s.sensitive_fields.forEach(f => {
    const chip = texts(append(movingChips, 'a', 'relation-chip rel-clash'), f.label, ' ', String(f.changed_by.length));
    chip.href = '#rm-field-' + f.field.replace('.', '-');
    tip(chip, f.changed_by.join('\n'));
    // The link keeps #tool=rule-matrix in the address, so it scrolls itself and moves focus to the field card.
    chip.addEventListener('click', event => {
      event.preventDefault(); const target = $('#rm-field-' + f.field.replace('.', '-')); if (!target) return;
      target.scrollIntoView({behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start'});
      target.focus({preventScroll: true});
    });
  });
  m.hints.forEach(text => append(result, 'div', 'feature-note', text));
  // One rule at a time: what each common choice alone does to the reading and to the chart.
  const singles = m.rows.map((row, i) => [row, i]).filter(([row]) => !row.is_baseline && !row.label.includes(' + '));
  if (singles.length) {
    append(result, 'h3', 'subheading', '单独换一条规则');
    const grid = append(result, 'div', 'rm-singles'); grid.id = 'rule-singles';
    singles.forEach(([row, i]) => {
      const card = append(grid, 'div', 'rm-single' + (row.differs.length ? ' has-diff' : ''));
      append(card, 'b', 'rm-rule', row.label);
      if (m.hour_unknown) append(card, 'p', 'rm-when', '时辰不详，不列换算后的时刻');
      else ruleShift(append(card, 'p', 'rm-when'), row, base);
      const changes = append(card, 'div', 'rm-changes');
      if (!row.differs.length && m.hour_unknown) texts(append(changes, 'span', 'rm-same'), '参与对照的字段不变', '（', m.fields.map(f => calT(f.label)).join('、'), '）');
      else if (!row.differs.length) append(changes, 'span', 'rm-same', '结果不变');
      row.differs.forEach(k => {
        const chip = append(changes, 'span', 'rm-change');
        append(chip, 'span', null, fieldLabel[k]);
        const arrow = append(chip, 'span', 'rm-arrow');
        ganzhiValue(append(arrow, 'del'), base.values[k]); arrow.append(' → '); ganzhiValue(append(arrow, 'ins'), row.values[k]);
      });
      ruleApply(card, row, 'rule-single-apply-' + i);
    });
  }
  // Each field that moves: every value it takes and which rule choices give it.
  if (s.sensitive_fields.length) {
    append(result, 'h3', 'subheading', '会变的字段有几种结果');
    append(result, 'p', 'field-help rm-fields-hint', '点一个结果，下方表格只突出得出它的规则组合；数字是得出它的方案数，含当前设置。');
    const fields = append(result, 'div', 'rm-fields'); fields.id = 'rule-fields';
    s.sensitive_fields.forEach(f => {
      const card = append(fields, 'section', 'rm-field'); card.id = 'rm-field-' + f.field.replace('.', '-'); card.tabIndex = -1;
      const heading = append(card, 'h4', null, f.label); heading.id = card.id + '-title';
      const groups = new Map();
      m.rows.forEach(row => {const v = row.values[f.field]; if (!groups.has(v)) groups.set(v, []); groups.get(v).push(row);});
      const list = append(card, 'ul', 'rm-values'); list.setAttribute('aria-labelledby', heading.id);
      let index = 0;
      groups.forEach((rows, value) => {
        const item = append(list, 'li');
        const on = ruleMatrixFocus && ruleMatrixFocus.field === f.field && ruleMatrixFocus.value === value;
        const button = append(item, 'button', 'rm-value' + (on ? ' is-on' : '') + (rows.includes(base) ? ' is-base' : '')); button.type = 'button';
        button.id = card.id + '-value-' + index++;
        button.setAttribute('aria-pressed', on ? 'true' : 'false');
        ganzhiValue(append(button, 'b', 'rm-val'), value);
        if (rows.includes(base)) append(button, 'span', 'rm-tag', '当前');
        if (rows.length === 1) append(button, 'small', 'rm-count', '1 种');
        else texts(append(button, 'small', 'rm-count'), rows.length, ' ', '种');
        // The redraw keeps the button's id, so focus comes back to the value just pressed.
        button.addEventListener('click', () => {
          ruleMatrixFocus = on ? null : {field: f.field, value, button: button.id};
          render();
          const again = document.getElementById(button.id); if (again) again.focus();
          if (!on) announce([calT('突出'), calT(f.label), value].join(' ') + ' · ' + (rows.length === 1 ? calT('1 种组合') : rows.length + ' ' + calT('种组合')));
        });
        // Named by the single rules that give it (or the current settings); combinations are only counted.
        const rules = append(item, 'div', 'rm-rules');
        const named = rows.filter(row => row.is_baseline || !row.label.includes(' + '));
        const shown = named.length ? named : rows;
        shown.forEach(row => {
          const chip = append(rules, 'span', 'rm-combo' + (row.is_baseline ? ' is-base' : ''));
          row.label.split(' + ').forEach((part, k) => {if (k) append(chip, 'span', 'rm-plus', '+'); append(chip, 'span', null, part);});
        });
        const more = rows.length - shown.length;
        if (more === 1) append(rules, 'span', 'rm-more', '及另 1 种组合');
        else if (more) texts(append(rules, 'span', 'rm-more'), '及另', ' ', more, ' ', '种组合');
      });
    });
  }
  append(result, 'h3', 'subheading', '全部规则组合');
  const controls = append(result, 'div', 'inline-control');
  const toggle = append(controls, 'label', 'check-line');
  const only = append(toggle, 'input'); only.type = 'checkbox'; only.id = 'rule-only-diff'; only.checked = ruleMatrixOnlyDiff;
  toggle.append('只看结果不同的方案');
  only.addEventListener('change', () => {ruleMatrixOnlyDiff = only.checked; render();});
  if (ruleMatrixFocus) {
    const line = append(controls, 'span', 'rm-focus-note');
    texts(line, '突出', ' ', fieldLabel[ruleMatrixFocus.field], ' ');
    ganzhiValue(append(line, 'b'), ruleMatrixFocus.value);
    const clear = append(line, 'button', 'tiny-button', '取消突出'); clear.type = 'button'; clear.id = 'rule-focus-clear';
    // Clearing removes this button, so focus goes back to the value that was pressed.
    clear.addEventListener('click', () => {
      const pressed = ruleMatrixFocus.button; ruleMatrixFocus = null; render();
      const back = document.getElementById(pressed) || $('#rule-only-diff'); if (back) back.focus();
    });
  }
  const wrap = append(result, 'div', 'table-wrap');
  const table = append(wrap, 'table', 'data-table rule-matrix'); table.id = 'rule-matrix';
  const head = append(append(table, 'thead'), 'tr');
  append(head, 'th', null, '规则方案'); append(head, 'th', null, '换算后时间');
  m.fields.forEach(f => {const th = append(head, 'th', null, f.label); if (ruleMatrixFocus && ruleMatrixFocus.field === f.key) th.className = 'is-focus';});
  append(head, 'th', null, '');
  const body = append(table, 'tbody');
  m.rows.forEach((row, i) => {
    if (ruleMatrixOnlyDiff && !row.is_baseline && !row.differs.length) return;
    const lit = ruleMatrixFocus && row.values[ruleMatrixFocus.field] === ruleMatrixFocus.value;
    const tr = append(body, 'tr', (row.is_baseline ? 'is-baseline' : (row.differs.length ? 'has-diff' : 'is-same'))
      + (ruleMatrixFocus ? (lit ? ' is-lit' : ' is-dim') : ''));
    const name = append(tr, 'th');
    if (row.is_baseline) name.append(row.label);
    else row.label.split(' + ').forEach((part, k) => {if (k) append(name, 'span', 'rm-plus', '+'); append(name, 'span', 'rm-part', part);});
    const time = append(tr, 'td', 'rule-time');
    if (m.hour_unknown) append(time, 'span', 'muted', '时辰不详');
    else if (row.is_baseline) time.append(row.effective_reading.replace('T', ' '));
    else ruleShift(time, row, base);
    m.fields.forEach(f => {
      const changed = row.differs.includes(f.key);
      if (row.is_baseline || changed) ganzhiValue(append(tr, 'td', changed ? 'cell-diff' : null), row.values[f.key]);
      else append(append(tr, 'td'), 'span', 'muted', '＝');
    });
    ruleApply(append(tr, 'td'), row, 'rule-apply-' + i);
  });
  append(result, 'p', 'field-help', '“＝”表示与当前设置相同；标色的格子是换用这条规则后不同的结果。套用会把这条规则写进出生资料并重新排盘。扣除夏令时改的是出生时间本身的读法，不能直接套用；确认出生记录用的是夏令时后，请手动改出生时间。');
  m.notes.forEach(text => note(result, text));
}
// Group relations: two to eight charts from the current form, local profiles and members added here.
// Members added on this page live only in memory; nothing is stored.
registerFeature('rule-matrix', {
  chartPages: {'rule-matrix': renderRuleMatrix},
  reset() {ruleMatrixResult = null; ruleMatrixKey = ''; ruleMatrixError = '';},
  exports: {rule_matrix: ['规则差异对照', () => ruleMatrixResult]},
});
