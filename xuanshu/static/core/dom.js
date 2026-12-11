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
const PRINT_OPENS = 'details.notes-fold,details.ev-more';
addEventListener('beforeprint', () => document.querySelectorAll(PRINT_OPENS).forEach(d => {if (!d.open) {d.open = true; d.dataset.printOpened = '';}}));
addEventListener('afterprint', () => document.querySelectorAll('details[data-print-opened]').forEach(d => {d.open = false; delete d.dataset.printOpened;}));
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
  const link = append(parent, 'a', cls, text);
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
