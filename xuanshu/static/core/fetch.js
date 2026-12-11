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
const chartSlot = url => chartSlots[url] ||= requestSlot({chart: true});
const postForChart = (url, body) => chartSlot(url).run(url, signal => postJSON(url, body, signal));
// A chart tool's page drawn while its request is out (left and opened again while its first automatic run is on its
// way): its button stays disabled with ``busy`` beside it, so a press cannot abort the run and send it again, and the
// reply draws the page when it lands. After a failure the message says so until the next run. Returns whether a
// request is out, so a page without a result yet can hold its space with a placeholder (loadingGhost).
function chartSlotStatus(url, button, message, busy, failed) {
  const slot = chartSlot(url);
  slotStatus(slot, button, message, busy, failed);
  return slot.pending !== null;
}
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
// Before a page's first result: what it will list, and a line saying nothing has been worked out yet. A placeholder in
// the rough shape of the result shimmers under the list only while the page's button has a request out (``busy`` when
// the page is drawn mid-run); a click that only wrote a message, or a run that failed, leaves the idle line again.
function emptyPreview(parent, run, items, shapes, busy = false) {
  const box = append(parent, 'div', 'xs-empty');
  append(box, 'p', 'xs-empty-head', '结果会列出');
  const list = append(box, 'ul', 'xs-empty-list');
  items.forEach(item => append(list, 'li', null, item));
  const idle = append(box, 'p', 'xs-empty-idle', '还没有结果：设好上面的条件后运行，结果会显示在这里。');
  let ghost = null;
  const working = on => {
    box.classList.toggle('is-busy', on); idle.hidden = on;
    if (on && !ghost) ghost = loadingGhost(box, ...shapes);
    else if (!on && ghost) {ghost.remove(); ghost = null;}
  };
  working(busy);
  // Listening after the page's own handler: a click that only wrote a message leaves the button enabled.
  run.addEventListener('click', () => {if (run.disabled) working(true);});
  new MutationObserver(() => {if (!run.disabled) working(false);}).observe(run, {attributes: true, attributeFilter: ['disabled']});
  return box;
}
let autoOpened = new Set();
function autoOpen() {
  const spec = featurePart('autoOpen', active);
  if (!spec || !current) return;
  const {button, shown, possible = () => true, ghost = []} = spec;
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
    if (run.disabled && !shown()) ghostWhileBusy(run, ...ghost);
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
