'use strict';
// 星曜说明: what the 紫微斗数全书 says each star in a palace is (palace_detail star_notes). Function declarations only;
// nothing runs while the file loads. The palace panel calls loadStarNotes(box, palace.name), or renderStarNotes(box,
// notes, basis) when it already holds a palace_detail reply.

// One collapsed block: each star with its phase, dipper, star class, transformed nature and what it governs, the line
// quoted from the book (kept as written in every interface language), what 卷一 says and where it differs, then the
// source and what the notes are not. The block is built apart and put in place whole, so the translator sees it once.
// Opened once, it stays open for every palace and redraw (the reply may land after render() has put back what was
// open, and a translated summary would not match the next one's source text); a printout opens it (core/dom.js).
let starNotesOpen = false;
function renderStarNotes(container, notes, basis) {
  const box = elt('details', 'sn-notes'); box.id = 'star-notes';
  box.open = starNotesOpen;
  box.addEventListener('toggle', () => {if (!box.hasAttribute('data-print-opened')) starNotesOpen = box.open;});
  append(box, 'summary', 'sn-summary', '星曜说明（《紫微斗数全书》）');
  if (!notes || !notes.length) {
    append(box, 'p', 'sn-empty', '本宫的星曜在《紫微斗数全书》卷二、卷一里没有可列的说明。');
  } else {
    const list = append(box, 'ul', 'sn-list');
    notes.forEach(note => starNoteItem(list, note));
    const source = append(box, 'p', 'sn-source');
    append(source, 'span', 'sn-label', '出处');
    append(source, 'span', null, notes[0].source);
  }
  if (basis) append(box, 'p', 'disclaimer', basis);
  container.replaceChildren(box);
  return box;
}
function starNoteItem(list, note) {
  const item = append(list, 'li', 'sn-star');
  append(item, 'h5', 'sn-name', note.star);
  const facts = append(item, 'dl', 'sn-facts');
  [['五行', note.element], ['所属斗', note.dipper], ['星类', note.star_class], ['化气', note.transform], ['所主', note.governs]]
    .forEach(([label, value]) => starNoteFact(facts, label, value));
  starNoteQuote(item, note.chapter, note.quote);
  if (note.qa) {
    starNoteQuote(item, note.qa.chapter, note.qa.quote);
    if (note.qa.difference) append(item, 'p', 'sn-diff', note.qa.difference);
  }
  if (note.remark) append(item, 'p', 'sn-remark', note.remark);
}
function starNoteFact(facts, label, value) {
  if (!value) return;
  const row = append(facts, 'div', 'sn-fact');
  append(row, 'dt', null, label);
  append(row, 'dd', null, value);
}
// The quoted line stays in the characters of the transcription in every language; its chapter is translated.
function starNoteQuote(item, chapter, text) {
  const figure = append(item, 'figure', 'sn-quote');
  const quote = append(figure, 'blockquote', null, text);
  quote.setAttribute('data-no-i18n', '');
  quote.lang = 'zh-Hant';
  append(figure, 'figcaption', null, chapter);
}
// Fetches palace_detail for the chart shown and draws its notes. A reply that lands after another chart was cast, or
// after the panel was redrawn without this box, is dropped. Replies are kept per chart and palace on the chart input
// itself, so going back to a palace draws at once; so is a request still on its way, so a panel drawn again meanwhile
// (another palace picked and this one again) waits for the same reply instead of asking again. A failed request is
// not kept: the next draw asks again.
async function loadStarNotes(container, palaceName) {
  const chart = currentInput;
  if (!chart) return;
  const kept = starNotesKept(chart);
  if (kept.has(palaceName) && !(kept.get(palaceName) instanceof Promise)) {
    const data = kept.get(palaceName);
    renderStarNotes(container, data.star_notes, data.star_notes_basis);
    return;
  }
  container.replaceChildren(elt('p', 'sn-empty', '正在读取星曜说明…'));
  try {
    if (!kept.has(palaceName)) {
      const asked = postJSON('/api/palace', {birth: chart, palace: palaceName});
      kept.set(palaceName, asked);
      asked.then(data => {if (kept.get(palaceName) === asked) kept.set(palaceName, data);}, () => {if (kept.get(palaceName) === asked) kept.delete(palaceName);});
    }
    const data = await kept.get(palaceName);
    if (currentInput === chart && container.isConnected) renderStarNotes(container, data.star_notes, data.star_notes_basis);
  } catch (error) {
    if (currentInput !== chart || !container.isConnected) return;
    const line = elt('p', 'sn-empty');
    append(line, 'span', null, '星曜说明暂时取不到');
    append(line, 'span', 'sn-error', (error && error.message) || String(error));
    container.replaceChildren(line);
  }
}
function starNotesKept(chart) {
  if (!loadStarNotes.kept) loadStarNotes.kept = new WeakMap();
  if (!loadStarNotes.kept.has(chart)) loadStarNotes.kept.set(chart, new Map());
  return loadStarNotes.kept.get(chart);
}
