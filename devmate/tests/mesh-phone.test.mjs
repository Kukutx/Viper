import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { EventEmitter } from 'node:events';
import { fixture, local, pending, until } from './mesh-fixture.mjs';

// The approval page of the owner's paired phone (docs/MESH_DESIGN.md 22.11, 22.12), served as the runtime's public
// ingress serves it (Mesh.phonePage at the public address), against stand-ins: nothing here reaches a model.
const ORIGIN = 'https://devmate.example';
async function phoneFixture(t) {
  const f = await fixture(t, { meshOptions: { publicInfo: () => ({ publicUrl: ORIGIN + '/mesh/mcp' }) } });
  // The public ingress, as main.mjs hands /mesh/phone to the Mesh: at the public address alone (origin).
  const server = http.createServer((req, res) => { f.box.mesh.phonePage(req, res, new URL(req.url, ORIGIN), server.origin || ORIGIN).catch(error => { res.statusCode = 500; res.end(String(error.stack)); }); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  // What a browser on the phone sends: its cookie, and for a form the site it came from (same-origin by default).
  const request = (method, pathAndQuery, { cookie, form, site = 'same-origin', origin = ORIGIN } = {}) => new Promise((resolve, reject) => {
    const body = form ? new URLSearchParams(form).toString() : '';
    const req = http.request({ host: '127.0.0.1', port: server.address().port, method, path: pathAndQuery, headers: { host: 'devmate.example', 'user-agent': 'Mozilla/5.0 (iPhone) Test',
      ...(cookie ? { cookie } : {}), ...(form ? { 'content-type': 'application/x-www-form-urlencoded', 'content-length': Buffer.byteLength(body), 'sec-fetch-site': site, origin } : {}) } }, res => {
      let text = ''; res.setEncoding('utf8'); res.on('data', chunk => { text += chunk; }); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text }));
    });
    req.on('error', reject); req.end(body);
  });
  const cookieOf = response => String(response.headers['set-cookie']?.[0] || '').split(';')[0];
  const csrfOf = page => /name="csrf" value="([^"]+)"/.exec(page)?.[1];
  // A phone paired and confirmed, as the owner does it.
  const pairPhone = async (name = 'My phone') => {
    const made = await f.box.service.call('mesh.phone.pair', { name }, local);
    const secret = new URL(made.url).searchParams.get('p');
    const claimed = await request('POST', '/mesh/phone/pair', { form: { p: secret } });
    const code = /letter-spacing:\.3rem"><code>([0-9]{6})<\/code>/.exec(claimed.text)?.[1];
    const confirmed = await f.box.service.call('mesh.phone.confirm', { code }, local);
    return { cookie: cookieOf(claimed), confirmed, made, claimed };
  };
  return { ...f, server, request, cookieOf, csrfOf, pairPhone };
}

test('a phone is paired by a link that works once and a code typed at this computer, and counts only after that', async t => {
  const { box, clock, request, cookieOf, send } = await phoneFixture(t);
  const made = await box.service.call('mesh.phone.pair', { name: 'My phone' }, local);
  assert.match(made.url, /^https:\/\/devmate\.example\/mesh\/phone\/pair\?p=[A-Za-z0-9_-]{43}$/);
  const secret = new URL(made.url).searchParams.get('p'), link = '/mesh/phone/pair?p=' + secret;
  // Opening the link shows a button and uses nothing up; a wrong secret is told that the link does not work.
  for (let i = 0; i < 2; i++) { const opened = await request('GET', link); assert.equal(opened.status, 200); assert.match(opened.text, /<button>Pair this phone<\/button>/); assert.equal(opened.headers['set-cookie'], undefined); }
  assert.equal((await request('GET', '/mesh/phone/pair?p=wrong')).status, 410);
  // The button, from another site: refused.
  assert.equal((await request('POST', '/mesh/phone/pair', { form: { p: secret }, site: 'cross-site' })).status, 403);
  assert.equal((await request('POST', '/mesh/phone/pair', { form: { p: secret }, origin: 'https://evil.example' })).status, 403);
  const claimed = await request('POST', '/mesh/phone/pair', { form: { p: secret } });
  assert.equal(claimed.status, 200);
  assert.match(claimed.headers['set-cookie'][0], /^__Host-devmate-phone=[A-Za-z0-9_-]{43}; Secure; HttpOnly; SameSite=Strict; Path=\/; Max-Age=2592000$/);
  const code = /<code>([0-9]{6})<\/code>/.exec(claimed.text)[1], cookie = cookieOf(claimed);
  assert.match(claimed.text, /devmate mesh phone confirm/); assert.match(claimed.text, /Never because someone asked you to/);
  // The link is used up.
  assert.equal((await request('POST', '/mesh/phone/pair', { form: { p: secret } })).status, 410);
  // Until the code is typed at this computer, the phone can do nothing and is shown nothing.
  const task = send();
  await until(() => pending(box, task.id).length === 1, 'the question');
  const before = await request('GET', '/mesh/phone', { cookie });
  assert.match(before.text, /works on a phone paired with this DevMate/); assert.doesNotMatch(before.text, /Add a line/);
  assert.equal((await request('POST', '/mesh/phone/pause', { cookie, form: { csrf: 'x' } })).status, 403);
  // A wrong code is refused; the right one makes the phone count.
  await assert.rejects(box.service.call('mesh.phone.confirm', { code: code === '000000' ? '000001' : '000000' }, local), { code: 'wrong_code' });
  const confirmed = await box.service.call('mesh.phone.confirm', { code }, local);
  assert.deepEqual([confirmed.name, confirmed.state, confirmed.userAgent, confirmed.origin], ['My phone', 'active', 'Mozilla/5.0 (iPhone) Test', ORIGIN]);
  assert.match((await request('GET', '/mesh/phone', { cookie })).text, /Add a line/);
  // A newer link makes the one before it useless; a link is good for ten minutes.
  const first = new URL((await box.service.call('mesh.phone.pair', {}, local)).url).searchParams.get('p');
  const second = new URL((await box.service.call('mesh.phone.pair', {}, local)).url).searchParams.get('p');
  assert.equal((await request('GET', '/mesh/phone/pair?p=' + first)).status, 410);
  clock.now += 11 * 60000;
  assert.equal((await request('GET', '/mesh/phone/pair?p=' + second)).status, 410);
});

test('the page shows what waits as this computer shows it, and the phone allows and refuses with the owner\'s own decision', async t => {
  const { box, request, csrfOf, pairPhone, send, settled } = await phoneFixture(t);
  const { cookie, confirmed } = await pairPhone();
  const task = send({ instruction: 'Add the line "hello" to README.md. <script>alert(1)</script> \u202eevil\u200b' });
  await until(() => pending(box, task.id).length === 1, 'the question');
  const page = await request('GET', '/mesh/phone', { cookie });
  assert.equal(page.status, 200);
  assert.match(page.headers['content-security-policy'], /frame-ancestors 'none'/); assert.equal(page.headers['x-frame-options'], 'DENY'); assert.equal(page.headers['cache-control'], 'no-store');
  // (The page has no script of its own: none at all, in any letters, is there.)
  assert.match(page.text, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/); assert.equal(page.text.toLowerCase().includes('<script'), false);
  assert.match(page.text, /⟨U\+202E⟩evil⟨U\+200B⟩/, 'what changes how text reads is shown as what it is');
  assert.match(page.text, /Run this task once/); assert.match(page.text, /mesh-sandbox/);
  // The cookie goes on (its time is renewed with each use).
  assert.match(page.headers['set-cookie'][0], /Max-Age=2592000/);
  const csrf = csrfOf(page.text), attempt = /name="attempt" value="([^"]+)"/.exec(page.text)[1];
  // Without the page's token, or from another site: refused, and nothing is decided.
  assert.equal((await request('POST', '/mesh/phone/decide', { cookie, form: { attempt, decision: 'approved' } })).status, 403);
  assert.equal((await request('POST', '/mesh/phone/decide', { cookie, form: { attempt, decision: 'approved', csrf }, site: 'cross-site' })).status, 403);
  assert.equal(box.hub.attempt(attempt).decision, null);
  const allowed = await request('POST', '/mesh/phone/decide', { cookie, form: { attempt, decision: 'approved', csrf } });
  assert.match(allowed.text, /Allowed to run once/);
  await settled(task.id, 'completed');
  assert.equal(box.hub.attempt(attempt).decidedBy, 'phone:' + confirmed.id);
  assert.ok(box.hub.audit({ latest: true, limit: 60 }).items.some(line => line.actor === 'phone:' + confirmed.id && line.operation === 'approve'));
  // This computer's question is settled as decided there, with who decided.
  await until(() => box.service.store.list('approval', {}).find(item => item.meshAttemptId === attempt)?.status === 'resolved', 'the question to be settled');
  assert.equal(box.service.store.list('approval', {}).find(item => item.meshAttemptId === attempt).decidedBy, 'phone:' + confirmed.id);
  // Refusing.
  const other = send();
  await until(() => pending(box, other.id).length === 1, 'the second question');
  const again = await request('GET', '/mesh/phone', { cookie }), second = /name="attempt" value="([^"]+)"/.exec(again.text)[1];
  await request('POST', '/mesh/phone/decide', { cookie, form: { attempt: second, decision: 'rejected', csrf } });
  await settled(other.id, 'rejected');
  // A task that does not wait any more is not decided again.
  assert.match((await request('POST', '/mesh/phone/decide', { cookie, form: { attempt: second, decision: 'approved', csrf } })).text, /does not wait for a decision any more/);
});

test('beside a task that waits, the page shows what the target\'s provider last said of the limits of the account; it has no way to throw copies away', async t => {
  const { box, clock, request, csrfOf, pairPhone, send } = await phoneFixture(t);
  const { cookie } = await pairPhone();
  const task = send();
  await until(() => pending(box, task.id).length === 1, 'the question');
  // Nothing heard yet: said so.
  assert.match((await request('GET', '/mesh/phone', { cookie })).text, /<p class="usage">Usage limits: Not known: nothing was heard of it since DevMate started/);
  box.mesh.bridge.heard({ provider: 'codex', whole: true, windows: [{ id: 'primary', usedPercent: 40, minutes: 300, resetsAt: clock.now + 3600000 }, { id: 'secondary', usedPercent: 100, minutes: 10080, resetsAt: clock.now + 7200000 }] });
  const page = await request('GET', '/mesh/phone', { cookie });
  assert.match(page.text, /<p class="usage">Usage limits: 5-hour: 40% used, resets [^;]+; 7-day: used up, resets [^(]+\(as of [^)]+\)\. A task allowed now waits until [^<]+<\/p>/);
  // What the page can do: decide, pause, revoke itself.
  assert.deepEqual([...new Set([...page.text.matchAll(/action="([^"]+)"/g)].map(match => match[1]))].sort(), ['/mesh/phone/decide', '/mesh/phone/pause', '/mesh/phone/revoke']);
  // The copies of agents are thrown away at the computer alone (devmate copies discard): no address here does it.
  for (const route of ['/copies', '/copies/discard', '/discard']) assert.equal((await request('POST', '/mesh/phone' + route, { cookie, form: { csrf: csrfOf(page.text) } })).status, 404);
});

test('the phone pauses the Mesh and never resumes it, revokes itself, and counts only at its address and while it is used', async t => {
  const { box, clock, server, request, csrfOf, pairPhone } = await phoneFixture(t);
  const { cookie, confirmed } = await pairPhone();
  const csrf = csrfOf((await request('GET', '/mesh/phone', { cookie })).text);
  const paused = await request('POST', '/mesh/phone/pause', { cookie, form: { csrf } });
  assert.match(paused.text, /The Mesh is paused/); assert.doesNotMatch(paused.text, /Pause the Mesh<\/button>/);
  assert.equal(box.hub.status().paused, true);
  assert.ok(box.hub.audit({ latest: true, limit: 20 }).items.some(line => line.actor === 'phone:' + confirmed.id && line.operation === 'pause'));
  assert.equal((await request('POST', '/mesh/phone/resume', { cookie, form: { csrf } })).status, 404, 'resuming is done at this computer');
  await box.service.call('mesh.resume', {}, local);
  // Another public address (a quick tunnel's next one): the phone does not count there.
  server.origin = 'https://other.example';
  const elsewhere = (await request('GET', '/mesh/phone', { cookie })).text;
  server.origin = null;
  assert.match(elsewhere, /works on a phone paired with this DevMate/);
  // Not used for 30 days: it counts no more.
  clock.now += 31 * 24 * 3600000;
  assert.match((await request('GET', '/mesh/phone', { cookie })).text, /works on a phone paired/);
  assert.equal((await box.service.call('mesh.phone.list', {}, local)).items[0].state, 'expired');
  clock.now -= 31 * 24 * 3600000;
  const revoked = await request('POST', '/mesh/phone/revoke', { cookie, form: { csrf } });
  assert.match(revoked.headers['set-cookie'][0], /^__Host-devmate-phone=; .*Max-Age=0$/);
  assert.match((await request('GET', '/mesh/phone', { cookie })).text, /works on a phone paired/);
  assert.equal((await box.service.call('mesh.phone.list', {}, local)).items[0].state, 'revoked');
});

test('at most three phones count; wrong codes end every pairing that waits; a browser without a phone is told nothing', async t => {
  const { box, request, pairPhone, send } = await phoneFixture(t);
  for (const name of ['One', 'Two', 'Three']) await pairPhone(name);
  await assert.rejects(box.service.call('mesh.phone.pair', {}, local), { code: 'phone_limit' });
  const third = (await box.service.call('mesh.phone.list', {}, local)).items[2];
  await box.service.call('mesh.phone.revoke', { phoneId: third.id }, local);
  const made = await box.service.call('mesh.phone.pair', {}, local);
  await request('POST', '/mesh/phone/pair', { form: { p: new URL(made.url).searchParams.get('p') } });
  for (let i = 0; i < 4; i++) await assert.rejects(box.service.call('mesh.phone.confirm', { code: '999999' }, local), { code: 'wrong_code' });
  await assert.rejects(box.service.call('mesh.phone.confirm', { code: '999999' }, local), error => error.code === 'wrong_code' && /no phone that waited for its code is paired/.test(error.message));
  await assert.rejects(box.service.call('mesh.phone.confirm', { code: '123456' }, local), { code: 'nothing_to_confirm' });
  // Nothing of the Mesh for a browser that holds no phone's credential.
  const task = send();
  await until(() => pending(box, task.id).length === 1, 'the question');
  const stranger = await request('GET', '/mesh/phone');
  assert.equal(stranger.status, 200); assert.doesNotMatch(stranger.text, /Add a line|Waiting|paused/);
  assert.equal((await request('GET', '/mesh/phone', { cookie: '__Host-devmate-phone=guess' })).text.includes('Add a line'), false);
  assert.equal((await request('POST', '/mesh/phone/decide', { cookie: '__Host-devmate-phone=guess', form: { attempt: 'x', decision: 'approved', csrf: 'x' } })).status, 403);
  // The operations are the owner's at this computer alone.
  await assert.rejects(box.service.call('mesh.phone.pair', {}, { id: 'owner' }), { code: 'forbidden' });
});

test('devmate mesh phone pair and confirm run in the owner\'s own terminal only, and the code is typed there', async t => {
  const { main } = await import('../runtime/cli.mjs');
  const calls = [], said = { out: '', err: '' };
  const clientFactory = () => ({ call: async (operation, input) => { calls.push([operation, input]); return operation === 'mesh.phone.pair' ? { url: ORIGIN + '/mesh/phone/pair?p=x', expiresAt: 'later' } : { id: 'mphone-1', name: 'My phone', createdAt: 'now' }; } });
  const out = tty => ({ isTTY: tty, write: text => { said.out += text; } }), err = { write: text => { said.err += text; } };
  const typed = text => Object.assign(new EventEmitter(), { isTTY: true, setRawMode() {}, resume() { setImmediate(() => this.emit('data', Buffer.from(text))); }, pause() {} });
  const run = (args, { stdout = out(true), stdin = typed('') } = {}) => main(['mesh', 'phone', ...args], { stdout, stderr: err, stdin, clientFactory, env: { PATH: process.env.PATH } });
  // Not a terminal: refused, and nothing is asked of the runtime.
  assert.equal(await run(['pair'], { stdout: out(false) }), 1);
  assert.equal(await run(['confirm'], { stdin: Object.assign(new EventEmitter(), { isTTY: false }) }), 1);
  assert.equal(said.err.match(/in their own terminal/g)?.length, 2, said.err);
  assert.deepEqual(calls, []);
  assert.equal(await run(['pair', '--name', 'My phone']), 0);
  assert.match(said.out, /\/mesh\/phone\/pair\?p=x/);
  assert.equal(await run(['confirm'], { stdin: typed('123456\r') }), 0);
  assert.deepEqual(calls, [['mesh.phone.pair', { name: 'My phone' }], ['mesh.phone.confirm', { code: '123456' }]]);
  assert.match(said.err, /Paired: My phone/);
  t.diagnostic('the code is read from the terminal, never from an argument');
});
