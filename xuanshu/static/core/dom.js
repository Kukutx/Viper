'use strict';
// Vanilla JS, no third-party client dependencies or remote analytics.
// Shared DOM handles and node builders used by every page. Loads first among the workbench scripts (see
// tests/test_frontend_scripts.py for the order index.html must keep).
const $ = sel => document.querySelector(sel);
const result = $('#result');
const form = $('#birth-form');
const tabs = [...document.querySelectorAll('.tab')];
function elt(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}
function append(parent, tag, cls, text) {
  const node = elt(tag, cls, text);
  parent.append(node);
  return node;
}
// A hover, focus and tap hint drawn by tips.js in place of the browser's own title tooltip.
function tip(node, text) {
  node.setAttribute('data-tip', String(text));
  return node;
}
function clear() {result.replaceChildren();}
function title(parent, heading, detail = '') {
  const box = append(parent, 'div', 'result-intro');
  append(box, 'h3', null, heading);
  append(box, 'span', null, detail);
}
// A rule or limitation of what a page shows. One about the input in use (an hour not known, a person left out, a
// rule that could not be applied) is marked as current: it stays in sight when the notes around it fold.
const CURRENT_NOTE = /时辰不详|未指定性别|无法排盘/;
function note(parent, text, current = CURRENT_NOTE.test(text)) {
  const node = append(parent, 'p', 'disclaimer', text);
  if (current) node.classList.add('is-current');
  return node;
}
// Two or more notes in a row fold into one 规则与限制 section, its head showing how many and the start of the first;
// the text stays in the page (and in print, which opens it). Notes marked as current move out in front of it. Called
// after a page has drawn (registerFeature) and after a part of a page redraws by itself. Which sections are open
// survives a redraw.
const NOTES_FOLD_MIN = 2;
const notesFoldOpen = new Set();
function foldNotes(root = result) {
  const done = new Set();
  root.querySelectorAll('p.disclaimer').forEach(first => {
    if (done.has(first) || first.parentElement.closest('.notes-fold')) return;
    const run = [], siblings = [...first.parentElement.children];
    for (let i = siblings.indexOf(first); i < siblings.length && siblings[i].matches('p.disclaimer'); i++) {run.push(siblings[i]); done.add(siblings[i]);}
    const rules = run.filter(n => !n.classList.contains('is-current'));
    if (rules.length < NOTES_FOLD_MIN) return;
    const owner = first.parentElement.closest('[id]');
    const base = owner && owner !== result ? owner.id + '-notes' : 'notes-fold-' + active;
    let id = base;
    for (let i = 2; document.getElementById(id); i++) id = base + '-' + i;
    const fold = elt('details', 'notes-fold'); fold.id = id;
    fold.open = notesFoldOpen.has(id);
    fold.addEventListener('toggle', () => {if (fold.open) notesFoldOpen.add(id); else notesFoldOpen.delete(id);});
    const head = append(fold, 'summary', 'notes-fold-head'); head.id = id + '-head';
    append(head, 'span', 'notes-fold-title', '规则与限制');
    append(head, 'span', 'notes-fold-count', rules.length);
    // A preview for the eye only: the notes themselves are inside, read once.
    append(head, 'span', 'notes-fold-lead', rules[0].textContent).setAttribute('aria-hidden', 'true');
    const body = append(fold, 'div', 'notes-fold-body');
    first.before(fold);
    fold.before(...run.filter(n => n.classList.contains('is-current')));
    body.append(...rules);
  });
}
// Printing opens the folded sections that hold text a printout must keep (print CSS cannot open a closed <details>)
// and closes them again afterwards.
const PRINT_OPENS = 'details.notes-fold,details.ev-more,details.sn-notes';
addEventListener('beforeprint', () => document.querySelectorAll(PRINT_OPENS).forEach(d => {if (!d.open) {d.open = true; d.dataset.printOpened = '';}}));
addEventListener('afterprint', () => document.querySelectorAll('details[data-print-opened]').forEach(d => {d.open = false; delete d.dataset.printOpened;}));
// The contents bar of a long page (built by pageIndex in app/view.js; sticky on a wide screen) marks the section being
// read. A section counts once its heading has passed under the bar; an IntersectionObserver says when a heading crosses
// that line, and another when the end of the page comes into view (the last sections may be too short to reach the line).
// A click marks its link at once. Set up again after each draw, and when the bar's height or position changes.
let pageIndexWatch = null, pageIndexLine = null;
// What sticks at the top of the page is one sum, kept in variables on the root element: the header (--header-h), the
// tool strip under it (--strip-h, feature/navigation.js) and, on a long page while it sticks, the contents bar
// (--page-index-h, set here). html's scroll-padding-top (style.css) adds them up, so a field reached with Tab or
// Shift+Tab, a jump to a section and the result reveal after a run (app/view.js) all stop below every bar.
const setPageIndexHeight = px => document.documentElement.style.setProperty('--page-index-h', px + 'px');
// The bar's links wrap; past two rows a sticky bar would cover too much of the page, so it stays under the title instead
// (as on a phone). Both forms have the same width for the links, so the count of rows does not change between them.
const PAGE_INDEX_ROWS = 2;
function fitPageIndex(nav) {
  const rows = new Set([...nav.querySelectorAll('.page-index-link')].map(link => Math.round(link.getBoundingClientRect().top))).size;
  nav.classList.toggle('is-tall', rows > PAGE_INDEX_ROWS);
}
// The line sits a little below where a jump puts a heading: under the header, the strip and, while it sticks, the bar.
function pageIndexGeometry(nav) {
  fitPageIndex(nav);
  const stuck = getComputedStyle(nav).position === 'sticky', root = getComputedStyle(document.documentElement);
  const height = stuck ? nav.offsetHeight : 0;
  const above = ['--header-h', '--strip-h'].reduce((sum, name) => sum + (parseFloat(root.getPropertyValue(name)) || 0), 0);
  return {height, line: Math.round(above + height + 28)};
}
function watchPageIndex() {
  if (pageIndexWatch) pageIndexWatch.forEach(o => o.disconnect());
  pageIndexWatch = pageIndexLine = null;
  const nav = document.getElementById('page-index');
  if (!nav) {setPageIndexHeight(0); return;}
  const {height, line} = pageIndexGeometry(nav);
  setPageIndexHeight(height);
  if (typeof IntersectionObserver !== 'function') return;
  const links = [...nav.querySelectorAll('.page-index-link')];
  const heads = links.map(link => document.getElementById(link.getAttribute('aria-controls')));
  if (!heads.length || heads.some(head => !head)) return;
  pageIndexLine = line;
  const mark = index => links.forEach((link, i) => {if (i === index) link.setAttribute('aria-current', 'location'); else link.removeAttribute('aria-current');});
  const update = () => {
    let index = -1;
    heads.forEach((head, i) => {if (head.getBoundingClientRect().top < line + 1) index = i;});
    if (result.getBoundingClientRect().bottom <= innerHeight + 2)
      heads.forEach((head, i) => {if (i > index && head.getBoundingClientRect().top < innerHeight - 40) index = i;});
    mark(index);
  };
  // Threshold 1: a heading's top edge passing the line takes it from wholly to partly inside the observed area.
  const crossing = new IntersectionObserver(update, {rootMargin: `-${line}px 0px 0px 0px`, threshold: [0, 1]});
  heads.forEach(head => crossing.observe(head));
  const end = new IntersectionObserver(update);
  if (result.lastElementChild) end.observe(result.lastElementChild);
  // The bar's height changes when the translator puts another language in or the window narrows: measure again.
  const size = new ResizeObserver(() => {if (pageIndexGeometry(nav).line !== pageIndexLine) watchPageIndex();});
  size.observe(nav);
  links.forEach((link, i) => link.addEventListener('click', () => mark(i)));
  pageIndexWatch = [crossing, end, size];
}
let pageIndexResize = 0;
addEventListener('resize', () => {clearTimeout(pageIndexResize); pageIndexResize = setTimeout(() => {
  const nav = document.getElementById('page-index');
  if (nav && pageIndexGeometry(nav).line !== pageIndexLine) watchPageIndex();
}, 150);});
function meta(parent, items) {
  const el = append(parent, 'div', 'meta-tags');
  items.forEach(item => append(el, 'span', null, item));
}
function rules(parent, items) {
  const container = append(parent, 'div', 'rule-bar');
  items.forEach(x => {
    const box = append(container, 'div', 'rule-box');
    append(box, 'small', null, x.label);
    append(box, 'strong', null, x.value);
    if (x.detail) append(box, 'em', null, x.detail);
  });
  return container;
}
// A link to another site, from an API result: drawn only for an https address (common.js safeExternalHref); for any
// other address nothing is drawn and null comes back, so the caller can show the address as text instead.
function externalLink(parent, cls, text, href) {
  const safe = safeExternalHref(href);
  if (!safe) return null;
  const link = withIcon(append(parent, 'a', cls, text), 'external');
  link.href = safe; link.target = '_blank'; link.rel = 'noopener noreferrer';
  return link;
}
// A copy button's feedback. It copies (common.js copyToClipboard), then says so on ``label`` (the button, or the span
// inside it that holds its text) and to screen readers. Where the browser refuses, ``select`` (a node, or a function
// that returns one) gets its text selected for Ctrl+C. The label returns to ``idle``, its source text, so that the
// translator renders it again in whatever language is chosen by then.
// Work that can wait until the browser has nothing else to do (start-up is not held up by it).
const whenIdle = fn => typeof requestIdleCallback === 'function' ? requestIdleCallback(() => fn(), {timeout: 2000}) : setTimeout(fn, 300);
const COPY_SELECTED = '已选中文字，请按 Ctrl+C 复制';
async function copyWithFeedback(button, text, {done = '已复制', failed = COPY_SELECTED, select = null, label = button, idle = null, reset = 2500} = {}) {
  if (!label.dataset.idle) label.dataset.idle = idle || label.textContent;
  const copied = await copyToClipboard(typeof text === 'function' ? text() : text);
  let said = done;
  if (!copied) {
    const node = typeof select === 'function' ? select() : select;
    if (node) {const fold = node.closest && node.closest('details'); if (fold) fold.open = true; selectText(node);}
    said = node ? COPY_SELECTED : failed;
  }
  label.textContent = said; announce(calT(said));
  clearTimeout(button.xsReset);
  if (reset) button.xsReset = setTimeout(() => {if (label.isConnected) label.textContent = label.dataset.idle;}, reset);
  return copied;
}
// Time zones: the common ones first, then every IANA zone the browser knows, by region, each with its offset today.
// A zone still missing (a profile saved in another browser, a search result) is added rather than dropped: a select
// set to a value it does not list goes blank, and the chart then fails with an unknown time zone.
