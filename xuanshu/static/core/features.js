'use strict';
// Every tool tells the workbench in one place, its own feature file, what it draws and what belongs to the chart
// shown; nothing else needs a line for a new tool.
//   pages        {tab: draw}: the tabs it draws. chartPages: the same for tabs that need a cast chart (the empty
//                state invites a cast until there is one).
//   reset(previous)  clears what belonged to the chart before: results, requests out, and drafts tied to that
//                person. Called once a newly cast chart is shown, with the birth input of the one before (or null).
//   exports      {key: [label, value]}: its sections of the JSON export and the data page, value() read when used.
//   autoOpen     {tab: {button, shown, possible, ghost}}: works its result out as soon as the tab opens (autoOpen
//                in core/fetch.js), pressing ``button`` once per chart while shown() is empty and possible() holds,
//                with ``ghost`` the rough shape of the result drawn meanwhile.
// Feature files register at their end, so every function they name is declared.
const FEATURES = [];
// A page drawn, its notes are folded (foldNotes in core/dom.js) before render() puts back what was open and focused;
// once render() has added the contents bar of a long page, the bar starts following the reader (watchPageIndex).
const afterDraw = draws => Object.fromEntries(Object.entries(draws || {}).map(([tab, draw]) => [tab, (...args) => {
  const drawn = draw(...args);
  foldNotes(result);
  queueMicrotask(watchPageIndex);
  return drawn;
}]));
function registerFeature(name, spec) {
  const feature = {name, pages: {}, chartPages: {}, exports: {}, autoOpen: {}, reset: null, ...spec};
  feature.pages = afterDraw(feature.pages); feature.chartPages = afterDraw(feature.chartPages);
  FEATURES.push(feature);
}
// The part a tab has in whichever tool registered it, or null.
function featurePart(part, tab) {
  const owner = FEATURES.find(feature => Object.prototype.hasOwnProperty.call(feature[part], tab));
  return owner ? owner[part][tab] : null;
}
// The label of an export section; the chart itself is not a tool's.
const CHART_EXPORT_LABEL = '当前命盘（八字、紫微与解读）';
function exportLabel(key) {
  if (key === 'chart') return CHART_EXPORT_LABEL;
  const owner = FEATURES.find(feature => Object.prototype.hasOwnProperty.call(feature.exports, key));
  return owner ? owner.exports[key][0] : key;
}
// The data behind every tool: the chart, then each tool's sections in the order the tools registered.
function jsonData() {
  const data = {birth_hour_unknown: currentHourUnknown, chart: current};
  FEATURES.forEach(feature => Object.entries(feature.exports).forEach(([key, [, value]]) => {data[key] = value();}));
  return data;
}
// Two birth inputs of the same person (clock time, zone and gender), whatever the calculation rules: a choice made
// for a person, such as a hand-picked luck direction, is kept for a new cast of that person only.
const samePerson = (a, b) => !!a && !!b && a.birth_datetime === b.birth_datetime && a.timezone === b.timezone && a.gender === b.gender;
// A newly cast chart: everything that belonged to the one before goes, in every tool at once.
function resetChartState(previous) {
  autoOpened = new Set(); luckYearTyped = {};
  Object.values(chartSlots).forEach(slot => slot.reset());
  FEATURES.forEach(feature => {if (feature.reset) feature.reset(previous);});
}
