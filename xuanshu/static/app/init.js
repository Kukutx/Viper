'use strict';
// Start-up: opens the first tool. Loads last among the workbench scripts, before i18n.js.
function updateDemoBirthWarning() {
  $('#demo-birth-warning').hidden = $('#birth_datetime').value !== '2000-08-16T04:00';
}
$('#birth_datetime').addEventListener('input',updateDemoBirthWarning);
updateDemoBirthWarning();
// Restore a tool-only URL without exposing sensitive input in the address bar.
const initialTab=tabFromHash();
activateTab(initialTab || tabs.find(t => t.dataset.tab === active), false);
$('#today-chip').addEventListener('click', () => {
  activateTab(tabs.find(t => t.dataset.tab === 'today'));
  $('#workspace').scrollIntoView({block: 'start', behavior: 'smooth'});
});
if (active !== 'today') ensureToday();
