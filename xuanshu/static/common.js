'use strict';
// Helpers every page shares (the workbench and the API reference): copying, saving a file, and links that leave the
// site. They need nothing but the browser, so any script may call them; index.html and api.html load this file first.

// Copies text. Where the page may use the Clipboard API it does. A plain-http address on another machine has no
// Clipboard API, so there the text goes through a hidden text box and the browser's copy command. Resolves true once
// the text was copied and false when the browser refused, so that the caller can select the text for Ctrl+C instead.
async function copyToClipboard(text) {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    try {await navigator.clipboard.writeText(text); return true;} catch (_) {return false;}
  }
  const focused = document.activeElement, scratch = document.createElement('textarea');
  scratch.value = text; scratch.readOnly = true; scratch.className = 'visually-hidden';
  document.body.append(scratch);
  scratch.select();
  let ok = false;
  try {ok = document.execCommand('copy');} catch (_) {ok = false;}
  scratch.remove();
  if (focused && focused !== document.body && typeof focused.focus === 'function') focused.focus({preventScroll: true});
  return ok;
}
// Selects the text of a node, for a keyboard copy where the browser would not copy for the page.
function selectText(node) {
  const range = document.createRange(); range.selectNodeContents(node);
  const selection = getSelection(); selection.removeAllRanges(); selection.addRange(range);
}
// Saves a blob as a file. The link it clicks never stays in the page.
function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob), link = document.createElement('a');
  link.href = url; link.download = name;
  document.body.append(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
const downloadText = (text, name, type = 'text/plain;charset=utf-8') => downloadBlob(new Blob([text], {type}), name);
const downloadJSON = (value, name) => downloadText(JSON.stringify(value, null, 2), name, 'application/json;charset=utf-8');
// An address from an API result or a model's answer becomes a link only when it is https without a user name or
// password in it: never javascript:, data: or plain http. Returns the address to use, or '' when it may not be a link.
function safeExternalHref(value) {
  if (typeof value !== 'string' || !value.trim()) return '';
  try {
    const url = new URL(value.trim());
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : '';
  } catch (_) {return '';}
}
// The site a link leads to, shown beside a link from a model's answer so the reader sees where it goes.
const linkHost = href => {try {return new URL(href).host;} catch (_) {return '';}};
