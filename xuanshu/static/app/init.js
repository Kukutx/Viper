'use strict';
// Start-up: opens the first tool. Loads last among the workbench scripts, before i18n.js.
function updateDemoBirthWarning() {
  $('#demo-birth-warning').hidden = $('#birth_datetime').value !== '2000-08-16T04:00';
}
$('#birth_datetime').addEventListener('input',updateDemoBirthWarning);
updateDemoBirthWarning();
$('#today-chip').addEventListener('click', () => {
  activateTab(tabs.find(t => t.dataset.tab === 'today'));
  $('#workspace').scrollIntoView({block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'});
});
// The first tool: the one a tool-only URL names (the address never carries birth data). Without one the page opens
// on the AI chat when a language model is configured, and otherwise on today's calendar, which needs no input at all
// (the chat tab then says it is not enabled). That waits for the chat service's answer, at most LANDING_WAIT ms, so no
// tool is drawn and then replaced; a tool chosen meanwhile stays.
const LANDING_WAIT = 2500;
function openFirstTool() {
  const status = chatStatus === null ? (chatStatus = {pending: true}, fetchChatStatus()) : Promise.resolve();
  const initialTab = tabFromHash();
  const ready = initialTab ? Promise.resolve() : Promise.race([status, new Promise(resolve => setTimeout(resolve, LANDING_WAIT))]);
  ready.then(() => {
    if (!tabsShown) activateTab(initialTab || tabs.find(t => t.dataset.tab === (chatStatus.enabled === true ? 'chat' : 'today')), false);
    // Today's chip in the header; the today page fetches the same card itself.
    if (active !== 'today') ensureToday();
  });
}
openFirstTool();
