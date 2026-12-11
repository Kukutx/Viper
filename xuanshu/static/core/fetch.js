'use strict';
// Requests tied to the chart shown (postForChart drops stale replies), loading placeholders and auto-open.
const STALE = Symbol('stale');
const latestPost = {};
async function postForChart(url, body) {
  const chart = currentInput, ticket = latestPost[url] = (latestPost[url] || 0) + 1, data = await postJSON(url, body);
  return currentInput === chart && latestPost[url] === ticket ? data : STALE;
}
// Tools that need nothing but the chart shown and their settings show their result as soon as they open, once per
// chart, by pressing their own button; a changed setting still waits for that button. A tool whose button reads the
// birth form rather than the chart shown does not run while the form holds edits not yet cast (READS_CHART lists the
// ones that read the chart and so may run).
// While a page computes its first result, soft blocks in the rough shape of that result hold the space below it, so
// the page neither sits as one bare line nor jumps when the result lands. Screen readers skip the blocks.
const GHOST_COUNT = {strip: 10, cards: 6, table: 8, month: 35, board: 9};
function loadingGhost(parent, ...shapes) {
  const box = append(parent, 'div', 'xs-ghosts'); box.setAttribute('aria-hidden', 'true');
  shapes.forEach(shape => {
    const ghost = append(box, 'div', 'xs-ghost xs-ghost-' + shape);
    for (let i = 0; i < GHOST_COUNT[shape]; i++) append(ghost, 'span');
  });
  return box;
}
// A placeholder while ``run``'s request is out. It goes when the page redraws with the result, or when the button is
// enabled again after a failure that only wrote a message.
function ghostWhileBusy(run, ...shapes) {
  const ghost = loadingGhost(result, ...shapes);
  const watch = new MutationObserver(() => {if (!run.isConnected || !run.disabled) {ghost.remove(); watch.disconnect();}});
  watch.observe(run, {attributes: true, attributeFilter: ['disabled']});
}
// Before a page's first result: what it will list, over a still outline of its shape. The outline shimmers while the
// page's button has a request out (``busy`` when the page is drawn mid-run), and stops again if the run fails.
function emptyPreview(parent, run, items, shapes, busy = false) {
  const box = append(parent, 'div', 'xs-empty' + (busy ? ' is-busy' : ''));
  append(box, 'p', 'xs-empty-head', '结果会列出');
  const list = append(box, 'ul', 'xs-empty-list');
  items.forEach(item => append(list, 'li', null, item));
  loadingGhost(box, ...shapes).classList.add('is-idle');
  // Listening after the page's own handler: a click that only wrote a message leaves the button enabled.
  run.addEventListener('click', () => {if (run.disabled) box.classList.add('is-busy');});
  new MutationObserver(() => {if (!run.disabled) box.classList.remove('is-busy');}).observe(run, {attributes: true, attributeFilter: ['disabled']});
  return box;
}
const AUTO_OPEN = {
  annual: ['annual-run', () => annualResult, () => annualDraft !== null || !todayLunarPending],
  timeline: ['timeline-run', () => timelineResult, () => timelineDraft.start_lunar_year !== null || !todayLunarPending],
  boundaries: ['boundary-run', () => boundaryResult],
  quality: ['quality-run', () => qualityResult],
  time: ['time-run', () => timeResult, () => readInput().longitude !== null],
  deep: ['deep-run', () => deepResult],
};
// The rough shape of each page's first result, drawn while the automatic run is out.
const AUTO_GHOST = {annual: ['cards', 'table'], timeline: ['table'], boundaries: ['table'], quality: ['cards', 'table'], time: ['table'], deep: ['cards']};
const READS_CHART = new Set(['annual', 'timeline']);
let autoOpened = new Set();
function autoOpen() {
  const [button, shown, possible = () => true] = AUTO_OPEN[active] || [];
  if (!button || !current) return;
  if (currentHourUnknown) {
    // A chart cast without the hour stands on a 12:00 placeholder, so nothing hour-bound runs on it by itself.
    const intro = result.querySelector('.result-intro');
    if (intro) intro.after(elt('p', 'field-help', '命盘时辰不详：本页按 12:00 占位时辰计算，时柱、宫位和时辰交界都不可靠，所以打开时不自动计算。'));
    return;
  }
  if (shown() || autoOpened.has(active) || !possible()) return;
  if (!READS_CHART.has(active) && JSON.stringify(readInput()) !== JSON.stringify(currentInput)) return;
  autoOpened.add(active);
  const tab = active;
  setTimeout(() => {
    const run = document.getElementById(button);
    if (!(active === tab && run && !run.disabled)) return;
    run.click();
    // A run that went out leaves its button disabled.
    if (run.disabled && !shown()) ghostWhileBusy(run, ...AUTO_GHOST[tab]);
  });
}
// What was typed into a tool's settings but not yet applied survives a redraw, such as the one an automatic
// result brings while the field is being edited.
const typedValues = {};
function keepTyped(...fields) {
  fields.forEach(field => {
    if (typedValues[field.id] !== undefined) field.value = typedValues[field.id];
    field.addEventListener(field.tagName === 'SELECT' ? 'change' : 'input', () => {typedValues[field.id] = field.value;});
  });
}
