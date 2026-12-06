import { createHmac, timingSafeEqual } from 'node:crypto';
import { createAttemptLimiter, escape, html, postedFromElsewhere } from '../auth.mjs';

// The approval page of a phone the owner paired (docs/MESH_DESIGN.md 22.11, 22.12), under the public address at
// /mesh/phone. It is for a person: it is not offered through MCP, no tool reaches it, and it is never shown in a
// frame. What it does is what the owner's own decision does at this computer, the same one Hub operation, with the
// phone as who decided: list the tasks that wait for the owner, allow or refuse one, pause the Mesh (only that: it is
// taken back at this computer), revoke itself. A browser that holds nothing gets a page that says nothing about the
// Mesh.
export const PHONE_PATH = '/mesh/phone';
const COOKIE = '__Host-devmate-phone';
const BODY_LIMIT = 4096;
const MAX_AGE = 30 * 24 * 3600;
const NOTICE = '<p class="notice">Type a code at your computer only where you paired this phone yourself, just now. Never because someone asked you to, here or in a chat.</p>';

// What is shown of what others wrote: escaped, with characters that change how text reads (the direction of text,
// characters that take no room, control characters) shown as what they are.
const visible = value => escape(String(value).replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g,
  character => '⟨U+' + character.codePointAt(0).toString(16).toUpperCase().padStart(4, '0') + '⟩'));
const csrfOf = credential => createHmac('sha256', credential).update('devmate-phone-csrf').digest('base64url');
const same = (a, b) => typeof a === 'string' && typeof b === 'string' && a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
function cookieOf(req) {
  for (const part of String(req.headers.cookie || '').split(';')) {
    const [name, ...value] = part.trim().split('=');
    if (name === COOKIE) return value.join('=');
  }
  return null;
}
async function formOf(req) {
  if (String(req.headers['content-type'] || '').split(';')[0].trim() !== 'application/x-www-form-urlencoded') return null;
  let size = 0; const chunks = [];
  for await (const chunk of req) { size += chunk.length; if (size > BODY_LIMIT) return null; chunks.push(chunk); }
  const form = new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
  for (const key of new Set(form.keys())) if (form.getAll(key).length !== 1) return null;
  return form;
}
const setCookie = credential => COOKIE + '=' + credential + '; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=' + MAX_AGE;
const clearCookie = COOKIE + '=; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=0';
const button = (action, label, fields = {}) => '<form method="post" action="' + PHONE_PATH + action + '">' +
  Object.entries(fields).map(([name, value]) => '<input type="hidden" name="' + escape(name) + '" value="' + escape(value) + '">').join('') + '<button>' + escape(label) + '</button></form>';

// mesh: the Mesh (createMesh) the page acts on. origin(): the public address it is served at now.
export function createPhonePage({ mesh, service }) {
  const attempts = createAttemptLimiter();
  const refused = (res, status, title, text, headers = {}) => html(res, status, title, '<p>' + escape(text) + '</p>', { headers });
  const busy = (res, wait) => refused(res, 429, 'Wait a moment', 'Too many attempts reached this page. Wait ' + wait + ' seconds.', { 'Retry-After': String(wait) });
  const nothing = res => html(res, 200, 'DevMate', '<p>This page works on a phone paired with this DevMate. Pair one at your computer: <code>devmate mesh phone pair</code></p>');
  // What waits for the owner: the questions this computer shows, as it shows them (what the owner is asked about a
  // task, the task in full among it).
  const waiting = hub => service.store.list('approval', { status: 'pending' }).filter(item => item.kind === 'mesh' && hub.attempt(item.meshAttemptId)?.phase === 'claimed');
  function home(res, hub, phone, credential, said = '') {
    const csrf = csrfOf(credential), status = hub.status();
    // What the target's provider last said of the usage limits of the account (no name of the account): before deciding.
    const usage = id => status.targets.find(target => target.id === id)?.usage;
    const items = waiting(hub).map(item => {
      const details = item.details || {};
      return '<section><h2>' + visible(item.summary) + '</h2><p>' + visible(details.askedBy || '') + '. Target ' + visible(details.target || '') + ', project ' + visible(details.project || '') +
        ', model ' + visible(details.model || '') + ', ' + escape(details.characters ?? '') + ' characters.</p>' +
        (usage(details.target) ? '<p class="usage">Usage limits: ' + visible(usage(details.target).text) + '</p>' : '') + '<pre style="white-space:pre-wrap;word-break:break-word">' + visible(details.task || '') + '</pre>' +
        '<p>' + visible(details.note || '') + '</p>' + button('/decide', 'Run this task once', { attempt: item.meshAttemptId, decision: 'approved', csrf }) +
        button('/decide', 'Do not run it', { attempt: item.meshAttemptId, decision: 'rejected', csrf }) + '</section>';
    }).join('');
    const allowed = hub.allowedToday().map(item => '<li>' + visible(item.title) + ' (' + visible(item.connector) + ', ' + visible(item.target) + ', ' + visible(item.state) + ', by ' + visible(item.decidedBy) + ')</li>').join('');
    res.setHeader('Set-Cookie', setCookie(credential));
    html(res, 200, 'DevMate Mesh', (said ? '<p class="notice">' + escape(said) + '</p>' : '') + '<p>This phone: ' + visible(phone.name) + '.' + (status.paused ? ' The Mesh is paused.' : '') + '</p>' +
      '<h2>Waiting for you</h2>' + (items || '<p>No task waits for your decision.</p>') +
      '<h2>Allowed by your rules today</h2>' + (allowed ? '<ul>' + allowed + '</ul>' : '<p>None.</p>') +
      '<h2>This phone</h2><p>Pausing takes up and starts no more tasks; what runs already runs on. It is taken back at your computer: <code>devmate mesh resume</code>.</p>' +
      (status.paused ? '' : button('/pause', 'Pause the Mesh', { csrf })) + button('/revoke', 'Revoke this phone', { csrf }));
  }

  // One request under /mesh/phone at the public address origin. Says nothing of the Mesh to a browser that holds no
  // credential that counts.
  return async function phonePage(req, res, url, origin) {
    const hub = mesh.hub;
    if (!hub) return refused(res, 404, 'Not found', 'Nothing is here.');
    const route = url.pathname.slice(PHONE_PATH.length);
    if (route === '/pair') {
      if (req.method === 'GET') {
        const secret = url.searchParams.get('p');
        if (!hub.pairing(secret, origin)) return refused(res, 410, 'Pairing link', 'This pairing link has expired or was used. Make a new one at your computer: devmate mesh phone pair');
        return html(res, 200, 'Pair this phone', '<p>This pairs this phone with the DevMate on your computer: it can then allow or refuse the tasks that wait for you there.</p>' +
          '<form method="post" action="' + PHONE_PATH + '/pair"><input type="hidden" name="p" value="' + escape(secret) + '"><button>Pair this phone</button></form>');
      }
      if (req.method !== 'POST') return refused(res, 405, 'Not allowed', 'Open the link from your computer.');
      if (postedFromElsewhere(req, origin)) return refused(res, 403, 'Refused', 'This form was sent from another site.');
      const form = await formOf(req);
      // (Wrong secrets are counted and paused; a right one is never kept waiting by them.)
      if (!hub.pairing(form?.get('p'), origin)) {
        const wait = attempts.retryAfter('pair');
        if (wait) return busy(res, wait);
        attempts.failed('pair');
        return refused(res, 410, 'Pairing link', 'This pairing link has expired or was used. Make a new one at your computer: devmate mesh phone pair');
      }
      const claimed = hub.claimPairing(form.get('p'), origin, req.headers['user-agent']);
      res.setHeader('Set-Cookie', setCookie(claimed.credential));
      return html(res, 200, 'Confirm at your computer', '<p>At your computer, run <code>devmate mesh phone confirm</code> and type this code:</p><p style="font-size:2rem;letter-spacing:.3rem"><code>' +
        escape(claimed.code) + '</code></p><p>Until then this phone can do nothing. The code works for ten minutes.</p>' + NOTICE);
    }
    const credential = cookieOf(req), phone = credential ? hub.phoneOf(credential, origin) : null;
    if (!phone) {
      // (Wrong credentials are counted and paused; a phone that counts is never kept waiting by them.)
      if (credential) { const wait = attempts.retryAfter('phone'); if (wait) return busy(res, wait); attempts.failed('phone'); }
      return route === '' && req.method === 'GET' ? nothing(res) : refused(res, 403, 'Refused', 'This phone is not paired with this DevMate (or no longer is).');
    }
    if (route === '' && req.method === 'GET') return home(res, hub, phone, credential);
    if (!['/decide', '/pause', '/revoke'].includes(route)) return refused(res, 404, 'Not found', 'Nothing is here.');
    if (req.method !== 'POST') return refused(res, 405, 'Not allowed', 'Use the buttons of the page.');
    const form = await formOf(req);
    if (postedFromElsewhere(req, origin) || !same(form?.get('csrf'), csrfOf(credential))) return refused(res, 403, 'Refused', 'This form was not sent from this page.');
    const by = 'phone:' + phone.id;
    if (route === '/revoke') {
      hub.revokePhone(phone.id, by);
      return html(res, 200, 'Revoked', '<p>This phone is no longer paired. Pair it again at your computer: <code>devmate mesh phone pair</code></p>', { headers: { 'Set-Cookie': clearCookie } });
    }
    if (route === '/pause') { await mesh.pause(undefined, true, by); return home(res, hub, phone, credential, 'The Mesh is paused.'); }
    const decision = form.get('decision'), attemptId = form.get('attempt');
    if (!['approved', 'rejected'].includes(decision) || !waiting(hub).some(item => item.meshAttemptId === attemptId)) return home(res, hub, phone, credential, 'That task does not wait for a decision any more.');
    try { await mesh.decide({ attemptId }, decision, by); }
    catch (error) { return home(res, hub, phone, credential, error.message); }
    return home(res, hub, phone, credential, decision === 'approved' ? 'Allowed to run once.' : 'Refused.');
  };
}
