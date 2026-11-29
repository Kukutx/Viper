import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { CodexAdapter } from '../runtime/agents/codex.mjs';
import { meshAgentEnvironment } from '../runtime/agents/common.mjs';

// What a Codex session of the Mesh profile is checked with: the list of MCP servers it reaches, as the app-server
// reports it page by page. Asked of a stand-in for the app-server.
const adapter = (strict, request) => {
  const made = new CodexAdapter({ provider: 'codex', cwd: path.resolve('.'), ...(strict ? { strictIsolation: true } : {}) });
  made.sessionId = 'thread-1';
  made.request = request;
  return made;
};
const failing = code => async () => { throw Object.assign(new Error('refused'), { code }); };

test('a Mesh session that cannot be checked completely does not begin; the check of other sessions is as it was', async () => {
  const endless = async () => ({ data: [], nextCursor: 'more' }), clean = async () => ({ data: [{ name: 'other', runtimeStatus: 'failed' }] });
  for (const request of [failing('rpc_error'), failing('request_timeout'), failing('transport_error'), endless])
    await assert.rejects(adapter(true, request).assertMcpIsolation(new Set()), { code: 'isolation_unverified' });
  // A server of the owner's that the session does reach is the failure it always was.
  await assert.rejects(adapter(true, async () => ({ data: [{ name: 'owner-server', runtimeStatus: 'connected' }] })).assertMcpIsolation(new Set()), { code: 'mcp_isolation_failed' });
  await adapter(true, clean).assertMcpIsolation(new Set());
  // Not strict (every other delegated session): an app-server that does not answer the question, or has many pages,
  // starts as before; one that does not answer in time is refused as before.
  await adapter(false, failing('rpc_error')).assertMcpIsolation(new Set());
  await adapter(false, endless).assertMcpIsolation(new Set());
  await assert.rejects(adapter(false, failing('request_timeout')).assertMcpIsolation(new Set()), { code: 'mcp_isolation_failed' });
});

test('an agent of a Mesh task is given the listed variables and the client mark, and nothing else', () => {
  const given = { Path: 'C:\\bin', SystemRoot: 'C:\\Windows', TEMP: 't', TMP: 't', USERPROFILE: 'u', HOMEDRIVE: 'C:', HOMEPATH: '\\u', APPDATA: 'a', LOCALAPPDATA: 'l', CODEX_HOME: 'c',
    OPENAI_API_KEY: 'sk-x', CODEX_API_KEY: 'x', HTTPS_PROXY: 'http://proxy', SSH_AUTH_SOCK: 's', DEVMATE_AGENT_TOKEN: 'z', USERNAME: 'owner', GITHUB_TOKEN: 'g' };
  // CODEX_HOME is the Mesh's own (devmate mesh login), never the owner's that the runtime was started with.
  const env = meshAgentEnvironment({ ...given, SYSTEMDRIVE: 'C:', WINDIR: 'C:\\Windows', HOME: '/home/owner' }, 'M:\\instance-mesh\\codex-home');
  assert.equal(env.CODEX_HOME, 'M:\\instance-mesh\\codex-home');
  // (On Windows the two system locations Node adds anyway are named, and the account and its domain are given empty so
  // that Node does not fill them in; elsewhere HOME stands for the profile folder. NODE_V8_COVERAGE, which Node passes
  // on everywhere, is given empty.)
  const windows = process.platform === 'win32';
  const expected = ['Path', 'SystemRoot', 'TEMP', 'TMP', 'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH', 'APPDATA', 'LOCALAPPDATA', 'CODEX_HOME', 'DEVMATE_CLIENT_COMMAND', 'NODE_V8_COVERAGE',
    ...(windows ? ['SYSTEMDRIVE', 'WINDIR', 'USERNAME', 'USERDOMAIN', 'LOGONSERVER'] : ['HOME'])];
  assert.deepEqual(Object.keys(env).sort(), expected.sort());
  assert.deepEqual([env.DEVMATE_CLIENT_COMMAND, env.NODE_V8_COVERAGE], ['1', '']);
  if (windows) assert.deepEqual([env.USERNAME, env.USERDOMAIN, env.LOGONSERVER], ['', '', '']);
});
