'use strict';
// Request slots (one request per tool, stale replies dropped), loading placeholders and auto-open.
const STALE = Symbol('stale');
// One request at a time per tool. run(key, task) calls task(signal) and returns its reply; a newer run aborts the one
// before it, whose reply is then STALE, as is one that lands after another chart was cast when the slot was made with
// {chart: true}. While a run is out, pending holds its key (null otherwise); error keeps the message of the latest
// failure until the next run or reset. Only the latest run's failure is thrown.
function requestSlot({chart = false} = {}) {
  let ticket = 0, controller = null;
  const slot = {
    pending: null, error: '',
    async run(key, task) {
      if (controller) controller.abort();
      const mine = ++ticket, own = controller = new AbortController(), chartAt = currentInput;
      slot.pending = key ?? true; slot.error = '';
      const fresh = () => mine === ticket && (!chart || currentInput === chartAt);
      try {
        const data = await task(own.signal);
        return fresh() ? data : STALE;
      } catch (error) {
        if (!fresh()) return STALE;
        slot.error = error && error.message || String(error);
        throw error;
      } finally {
        if (mine === ticket) {slot.pending = null; controller = null;}
      }
    },
    // Drops the request out (its reply becomes STALE) and the last failure.
    reset() {ticket++; if (controller) controller.abort(); controller = null; slot.pending = null; slot.error = '';},
  };
  return slot;
}
// A page's button and message as its slot stands: disabled, with ``busy`` written, while a request is out (so a redraw
// meanwhile draws them the same), and the latest failure after ``failed`` once it has failed.
function slotStatus(slot, button, message, busy, failed) {
  button.disabled = slot.pending !== null;
  if (slot.pending !== null) {message.className = 'inline-msg' + (busy ? ' progress' : ''); message.textContent = busy;}
  else if (slot.error) {message.className = 'inline-msg'; message.textContent = failed + slot.error;}
}
// Sends a page's request through its slot. Its button and message show it at once; a fresh reply goes to ``done``;
// a failure is written beside the button, or shown by a redraw when the page was drawn again meanwhile. A reply
// overtaken by a newer request does nothing: the newer one owns the page.
async function runSlot(slot, key, task, done, {button, message, busy = '', failed = ''}) {
  const reply = slot.run(key, task), show = () => slotStatus(slot, button, message, busy, failed);
  show();
  let data;
  try {data = await reply;} catch (_) {if (message.isConnected) show(); else render(); return;}
  if (data === STALE) return;
  done(data);
  if (button.isConnected) show();
}
// Requests about the chart shown, one slot per address: a reply is dropped when another chart was cast or the same
// tool asked again meanwhile.
const chartSlots = {};
const postForChart = (url, body) => (chartSlots[url] ||= requestSlot({chart: true})).run(url, signal => postJSON(url, body, signal));
// Tools that need nothing but the chart shown and their settings show their result as soon as they open, once per
// chart, by pressing their own button; a changed setting still waits for that button. They all compute on the chart
// shown (chartBirth), so edits on the form not yet cast do not hold them back.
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
  time: ['time-run', () => timeResult, () => chartBirth().longitude !== null],
  deep: ['deep-run', () => deepResult],
};
// The rough shape of each page's first result, drawn while the automatic run is out.
const AUTO_GHOST = {annual: ['cards', 'table'], timeline: ['table'], boundaries: ['table'], quality: ['cards', 'table'], time: ['table'], deep: ['cards']};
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
