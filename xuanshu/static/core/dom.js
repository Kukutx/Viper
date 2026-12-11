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
function note(parent, text) {append(parent, 'p', 'disclaimer', text);}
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
// Time zones: the common ones first, then every IANA zone the browser knows, by region, each with its offset today.
// A zone still missing (a profile saved in another browser, a search result) is added rather than dropped: a select
// set to a value it does not list goes blank, and the chart then fails with an unknown time zone.
