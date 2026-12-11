'use strict';
// 接入与咨询: MCP integration, the question-first consultation and the JSON viewer.
let capabilities = null, capabilitiesPending = false, capabilitiesError = '', capabilitiesToken = '';
let agentCatalog = null, agentPending = false, agentSeq = 0;
const agentRuns = {}, agentDocs = {};
const agentDraft = {client: 'claude-desktop', os: /Windows/i.test(navigator.userAgent) ? 'windows' : 'posix', path: '', query: '', group: 'all',
  expanded: new Set()};  // tools whose long description is shown in full
const MCP_MODERN = '2026-07-28', MCP_LEGACY = '2025-11-25';
// Tools by what they are for, and the workbench page that shows the same calculation.
const AG_GROUPS = [
  ['chart', '排盘', ['combined_chart', 'bazi_chart', 'ziwei_chart', 'ziwei_professional_chart', 'palace_detail', 'symbolic_reading']],
  ['cycles', '运限', ['bazi_dayun', 'ziwei_horoscope', 'annual_transformations', 'annual_timeline', 'life_path_review']],
  ['qimen', '奇门', ['qimen_hour_chart', 'qimen_reference_audit']],
  ['calendar', '历法择日', ['daily_almanac', 'calendar_days', 'solar_terms', 'lunar_to_gregorian', 'day_officers', 'date_candidate_scan', 'pillars_to_dates']],
  ['relations', '关系', ['pair_comparison', 'ziwei_pair_overlay', 'group_relations']],
  ['audit', '核验审计', ['chart_quality_audit', 'time_basis_audit', 'birth_time_window', 'birth_boundary_map', 'rule_comparison', 'rule_sensitivity_matrix', 'chart_import_check']],
  ['workflow', '工作流与报告', ['consultation_execute', 'deep_evidence_review', 'structured_report', 'decision_matrix']],
];
const AG_TABS = {combined_chart: 'bazi', bazi_chart: 'bazi', ziwei_chart: 'ziwei', ziwei_professional_chart: 'professional', symbolic_reading: 'reading',
  bazi_dayun: 'dayun', annual_transformations: 'annual', annual_timeline: 'timeline', life_path_review: 'chat', qimen_hour_chart: 'qimen',
  qimen_reference_audit: 'qimen-audit', daily_almanac: 'today', calendar_days: 'calendar', solar_terms: 'calendar', lunar_to_gregorian: 'calendar',
  day_officers: 'officers', date_candidate_scan: 'date-scan', pillars_to_dates: 'pillar-search', pair_comparison: 'pair', ziwei_pair_overlay: 'pair',
  group_relations: 'group', chart_quality_audit: 'quality', birth_time_window: 'quality', time_basis_audit: 'time', rule_comparison: 'time',
  birth_boundary_map: 'boundaries', rule_sensitivity_matrix: 'rule-matrix', ziwei_horoscope: 'ziwei',
  chart_import_check: 'import-check', consultation_execute: 'consult', deep_evidence_review: 'deep', structured_report: 'report', decision_matrix: 'decision'};
// Example calls use a fixed demonstration birth, never the birth in the form, so copying or trying one shares nothing personal.
const AG_BIRTH = {birth_datetime: '2000-08-16T04:00', timezone: 'Asia/Shanghai', gender: 'female'};
const AG_PARTNER = {birth_datetime: '1998-03-21T09:30', timezone: 'Asia/Shanghai', gender: 'male'};
const AG_MOMENT = {birth_datetime: '2024-06-15T14:30', timezone: 'Asia/Shanghai'};
const AG_EXAMPLES = {
  consultation_execute: {question: 'Which traditional structures relate to a 2027 career choice?', birth: AG_BIRTH},
  qimen_hour_chart: {moment: AG_MOMENT},
  qimen_reference_audit: {moment: AG_MOMENT, reference_source: 'Hand-copied reference chart (example)', reference_school: 'hour-qimen-chabu-rotating',
    root_fields: {bureau: 6, day_pillar: '庚戌', hour_pillar: '癸未'}},
  time_basis_audit: {birth: {...AG_BIRTH, longitude: 116.4}},
  rule_comparison: {original: AG_BIRTH, alternative: {...AG_BIRTH, late_zi_day_rollover: true}},
  decision_matrix: {question: 'Which offer to accept?', criteria: [{name: 'income', weight: 3}, {name: 'growth', weight: 2}],
    options: [{name: 'Offer A', ratings: {income: 4, growth: 3}}, {name: 'Offer B', ratings: {income: 3, growth: 5}}]},
  life_path_review: {birth: AG_BIRTH, events: [{date: '2018-09-01', title: 'Started university'}]},
  pillars_to_dates: {year: '庚辰', month: '甲申', day: '丙午', hour: '庚寅'},
  chart_import_check: {birth: AG_BIRTH, text: ['庚辰', '甲申', '丙午', '庚寅'].join(' ')},
  pair_comparison: {person_a: AG_BIRTH, person_b: AG_PARTNER},
  ziwei_pair_overlay: {person_a: AG_BIRTH, person_b: AG_PARTNER},
  group_relations: {members: [{label: 'A', birth: AG_BIRTH}, {label: 'B', birth: AG_PARTNER}]},
  daily_almanac: {moment: '2026-10-12T09:30', timezone: 'Asia/Shanghai'},
};
// Any other tool gets its required arguments from its input schema.
function agExample(tool) {
  if (AG_EXAMPLES[tool.name]) return AG_EXAMPLES[tool.name];
  const schema = tool.inputSchema || {}, defs = schema.$defs || {};
  const object = s => {
    if (!s) return {};
    if (s.title === 'BirthInput' || (s.properties && s.properties.birth_datetime)) return {...AG_BIRTH};
    const out = {};
    (s.required || []).forEach(key => {out[key] = value(key, (s.properties || {})[key] || {});});
    return out;
  };
  const value = (name, prop) => {
    if (prop.$ref) return object(defs[prop.$ref.split('/').pop()]);
    if (prop.enum) return prop.enum[0];
    if (prop.type === 'integer') return /year/.test(name) ? 2026 : prop.minimum ?? 1;
    if (prop.type === 'number') return prop.minimum ?? 0;
    if (prop.type === 'boolean') return false;
    if (prop.format === 'date' || /date$/.test(name)) return '2026-01-01';
    return prop.type === 'array' ? [] : prop.type === 'object' ? {} : 'example';
  };
  return object(schema);
}
// A tab's label as written in the page (the interface language may have replaced its text).
function tabSource(tab) {
  const node = [...tab.childNodes].find(n => n.nodeType === Node.TEXT_NODE && n.data.trim());
  return ((node && typeof uiOriginal !== 'undefined' && uiOriginal.get(node)) || tab.textContent).trim();
}
const agCall = tool => ({jsonrpc: '2.0', id: 1, method: 'tools/call', params: {name: tool.name, arguments: agExample(tool)}});
// One JSON-RPC request to POST /mcp, with the access token when one is entered. The 2026-07-28 form needs its version in
// the header and in the request metadata; the 2025 form needs neither a handshake nor a session.
async function mcpRequest(method, params, modern = false) {
  const headers = {'Content-Type': 'application/json', 'Accept': 'application/json, text/event-stream', 'MCP-Protocol-Version': modern ? MCP_MODERN : MCP_LEGACY};
  const token = $('#api_token').value;
  if (token) headers.Authorization = 'Bearer ' + token;
  const body = {jsonrpc: '2.0', id: ++agentSeq, method};
  if (modern) {
    headers['Mcp-Method'] = method;
    params = {...(params || {}), _meta: {'io.modelcontextprotocol/protocolVersion': MCP_MODERN,
      'io.modelcontextprotocol/clientInfo': {name: 'xuanshu-web', version: '0.1.0'}, 'io.modelcontextprotocol/clientCapabilities': {}}};
  }
  if (params) body.params = params;
  const started = performance.now();
  const reply = await fetch('/mcp', {method: 'POST', headers, body: JSON.stringify(body)});
  // The size shown is what the server sent, read before parsing.
  const raw = await reply.text();
  let data = null;
  try {data = JSON.parse(raw);} catch (e) {data = null;}
  const ms = Math.max(1, Math.round(performance.now() - started));
  if (data && data.error && typeof data.error === 'object') throw new Error(data.error.message + ' (' + data.error.code + ')');
  if (!reply.ok || !data) throw new Error('HTTP ' + reply.status);
  return {result: data.result, ms, bytes: new Blob([raw]).size};
}
async function loadAgentCatalog() {
  agentPending = true;
  const catalog = {token: $('#api_token').value, steps: [], failed: false};
  const step = async (method, modern, run, describe) => {
    const entry = {method, protocol: modern ? MCP_MODERN : MCP_LEGACY};
    catalog.steps.push(entry);
    try {
      const out = await run();
      Object.assign(entry, {ok: true, ms: out.ms, detail: describe(out.result)});
      return out.result;
    } catch (e) {
      Object.assign(entry, {ok: false, detail: [e.message]}); catalog.failed = true;
      return null;
    }
  };
  const plain = (method, params) => () => mcpRequest(method, params);
  const found = await step('server/discover', true, () => mcpRequest('server/discover', {}, true), r => {
    const info = (r._meta || {})['io.modelcontextprotocol/serverInfo'] || {};
    catalog.server = {name: info.name || 'MCP', version: info.version || '', versions: r.supportedVersions || []};
    return [catalog.server.name + ' ' + catalog.server.version];
  });
  await step('initialize', false, plain('initialize', {protocolVersion: MCP_LEGACY, capabilities: {}, clientInfo: {name: 'xuanshu-web', version: '0.1.0'}}),
    r => {if (!found) catalog.server = {name: r.serverInfo.name, version: r.serverInfo.version, versions: [r.protocolVersion]}; return ['协商版本', ' ' + r.protocolVersion];});
  catalog.tools = await step('tools/list', false, plain('tools/list'), r => [r.tools.length, ' ', '个工具']).then(r => r && r.tools);
  catalog.prompts = await step('prompts/list', false, plain('prompts/list'), r => [r.prompts.length, ' ', '个提示模板']).then(r => r && r.prompts);
  catalog.resources = await step('resources/list', false, plain('resources/list'), r => [r.resources.length, ' ', '个规则资源']).then(r => r && r.resources);
  catalog.templates = await step('resources/templates/list', false, plain('resources/templates/list'), r => [r.resourceTemplates.length, ' ', '个资源模板']).then(r => r && r.resourceTemplates);
  // The Skills extension pages its list; every page is read.
  catalog.skills = await step('skills/list', false, async () => {
    let skills = [], cursor = null, ms = 0;
    for (let page = 0; page < 20; page++) {
      const out = await mcpRequest('skills/list', cursor ? {cursor} : null);
      ms += out.ms; skills = skills.concat(out.result.skills); cursor = out.result.nextCursor;
      if (cursor == null) break;
    }
    return {result: {skills}, ms};
  }, r => [r.skills.length, ' Skills']).then(r => r && r.skills);
  agentCatalog = catalog; agentPending = false;
  if (active === 'integration') {
    render();
    announce(catalog.failed ? calT('MCP 连接自检有步骤没有通过') : calT('MCP 连接自检通过'));
  }
}
// Anything but plain path characters is quoted (globs and history marks included: zsh rejects an unquoted [v2]).
const agShellQuote = (text, windows) => /^[\w./:@%+=,-]+$/.test(text) ? text : (windows ? '"' + text.replace(/"/g, '""') + '"' : "'" + text.replace(/'/g, "'\\''") + "'");
// The configuration text for each client, built from the path typed on the page (kept in memory only).
function agentSetup(origin) {
  const windows = agentDraft.os === 'windows', sep = windows ? '\\' : '/';
  const projectPath = agentDraft.path.trim().replace(/[\\/]+$/, '') || (windows ? 'C:\\path\\to\\xuanshu' : '/path/to/xuanshu');
  const pythonPath = windows ? projectPath + '\\.venv\\Scripts\\python.exe' : projectPath + sep + '.venv/bin/python';
  const token = Boolean($('#api_token').value);
  const tokenVar = windows ? '%MCP_BEARER_TOKEN%' : '$MCP_BEARER_TOKEN';
  const url = origin + '/mcp';
  if (agentDraft.client === 'claude-desktop') {
    const snippet = JSON.stringify({mcpServers: {xuanshu: {command: pythonPath, args: ['-m', 'app.stdio'], env: {PYTHONPATH: projectPath}}}}, null, 2);
    return {where: windows ? '%APPDATA%\\Claude\\claude_desktop_config.json' : '~/Library/Application Support/Claude/claude_desktop_config.json',
      how: '写进 Claude Desktop 的配置文件（设置 → 开发者 → 编辑配置），保存后完全退出并重新打开 Claude Desktop。', blocks: [{caption: '配置文件', code: snippet}]};
  }
  if (agentDraft.client === 'claude-code') {
    const q = text => agShellQuote(text, windows);
    return {how: '在终端运行这条命令；加 --scope project 会写进项目的 .mcp.json，便于团队共享。', blocks: [
      {caption: '本机 stdio', code: `claude mcp add --transport stdio --env PYTHONPATH=${q(projectPath)} xuanshu -- ${q(pythonPath)} -m app.stdio`},
      {caption: '已运行的 HTTP 服务', code: `claude mcp add --transport http xuanshu ${url}` + (token ? ` --header "Authorization: Bearer ${tokenVar}"` : '')}]};
  }
  if (agentDraft.client === 'codex') {
    const toml = s => JSON.stringify(s);
    return {where: windows ? '%USERPROFILE%\\.codex\\config.toml' : '~/.codex/config.toml', how: '写进 Codex 的配置文件，然后重新启动 Codex。',
      blocks: [{caption: '配置文件', code: `[mcp_servers.xuanshu]\ncommand = ${toml(pythonPath)}\nargs = ["-m", "app.stdio"]\n\n[mcp_servers.xuanshu.env]\nPYTHONPATH = ${toml(projectPath)}`}]};
  }
  const auth = token ? ` -H "Authorization: Bearer ${tokenVar}"` : '';
  const body = JSON.stringify({jsonrpc: '2.0', id: 1, method: 'tools/list'});
  const curl = windows
    ? `curl.exe -s ${url} -H "Content-Type: application/json" -H "Accept: application/json, text/event-stream" -H "MCP-Protocol-Version: ${MCP_LEGACY}"${auth} -d "${body.replace(/"/g, '\\"')}"`
    : `curl -s ${url} \\\n  -H 'Content-Type: application/json' \\\n  -H 'Accept: application/json, text/event-stream' \\\n  -H 'MCP-Protocol-Version: ${MCP_LEGACY}'${auth ? ' \\\n ' + auth : ''} \\\n  -d '${body}'`;
  return {how: '支持 Streamable HTTP 的客户端直接连这个地址；公网使用要另行部署 HTTPS 和鉴权。', blocks: [
    {caption: '端点', code: `POST ${url}`}, {caption: windows ? '终端验证：列出工具（命令提示符）' : '终端验证：列出工具', code: curl}]};
}
function agCopyButton(parent, label, text, id) {
  const button = append(parent, 'button', 'tiny-button', label); button.type = 'button'; if (id) button.id = id;
  button.addEventListener('click', () => copyWithFeedback(button, text, {failed: '无法自动复制，请手动选中', idle: label, reset: 1800}));
  return button;
}
function agParams(parent, tool) {
  const schema = tool.inputSchema || {}, props = schema.properties || {}, required = new Set(schema.required || []);
  const names = Object.keys(props).sort((a, b) => required.has(b) - required.has(a));
  const list = append(parent, 'ul', 'ag-params'); list.dataset.noI18n = '';
  if (!names.length) append(list, 'li', 'ag-param is-none', '—');
  names.forEach(name => {
    const prop = props[name];
    const type = prop.$ref ? prop.$ref.split('/').pop() : prop.enum ? 'enum' : prop.anyOf ? prop.anyOf.map(x => x.$ref ? x.$ref.split('/').pop() : x.type).join(' | ') : prop.type || 'any';
    const item = append(list, 'li', 'ag-param' + (required.has(name) ? ' is-required' : ''));
    append(item, 'code', null, name + (required.has(name) ? '*' : ''));
    append(item, 'small', null, type);
    if (prop.description) tip(item, prop.description);
  });
}
function agRunView(box, tool) {
  box.replaceChildren();
  const run = agentRuns[tool.name];
  if (!run) return;
  if (run.pending) {append(box, 'p', 'ag-run-head', '正在调用…'); return;}
  const head = append(box, 'p', 'ag-run-head ' + (run.error ? 'is-fail' : run.isError ? 'is-warn' : 'is-ok'));
  append(head, 'span', 'ag-dot');
  texts(head, run.error ? '请求失败' : run.isError ? '工具返回错误' : '调用成功');
  if (!run.error) texts(append(head, 'small', 'muted'), run.ms + ' ms · ' + jvSize(run.bytes));
  if (run.links && run.links.length) {
    const line = append(box, 'p', 'ag-run-links');
    texts(line, '依据的规则文档', '：');
    run.links.forEach(uri => {
      const button = append(line, 'button', 'tiny-button', uri); button.type = 'button'; button.dataset.noI18n = '';
      button.addEventListener('click', () => {
        const doc = document.getElementById('integration-doc-' + uri.split('/').pop());
        if (!doc) return;
        doc.open = true;
        doc.scrollIntoView({block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'});
        doc.querySelector('summary').focus({preventScroll: true});
      });
    });
  }
  const text = run.error || run.text;
  const pre = append(box, 'pre', 'json-code ag-output', text.length > 4000 ? text.slice(0, 4000) + '\n…' : text); pre.dataset.noI18n = '';
  if (text.length > 4000) append(box, 'small', 'muted', '只显示前 4000 个字符；完整结果请在工作台页面或你的客户端里查看。');
}
// The page may have been redrawn (another language) while the call ran, so its result goes to the elements now shown.
async function agTry(tool, box, button) {
  // The button stays focusable while the call runs (aria-disabled), so a keyboard user keeps their place.
  if (agentRuns[tool.name] && agentRuns[tool.name].pending) return;
  agentRuns[tool.name] = {pending: true}; button.setAttribute('aria-disabled', 'true'); agRunView(box, tool);
  try {
    const out = await mcpRequest('tools/call', agCall(tool).params);
    const result = out.result || {};
    const text = result.structuredContent ? JSON.stringify(result.structuredContent, null, 2) : (result.content || []).map(c => c.text || '').join('\n');
    // The rule documents the result links (resource_link, from 2025-06-18) open in the resource list below.
    const links = (result.content || []).filter(c => c && c.type === 'resource_link' && typeof c.uri === 'string').map(c => c.uri);
    agentRuns[tool.name] = {isError: Boolean(result.isError), ms: out.ms, bytes: out.bytes, text, links};
  } catch (e) {agentRuns[tool.name] = {error: e.message};}
  const shown = document.getElementById('integration-run-' + tool.name), again = document.getElementById('integration-try-' + tool.name);
  if (again) again.removeAttribute('aria-disabled');
  if (!shown) return;
  agRunView(shown, tool);
  const run = agentRuns[tool.name];
  announce(tool.name + ' ' + calT(run.error ? '请求失败' : run.isError ? '工具返回错误' : '调用成功'));
}
function agDocView(doc, uri) {
  const body = doc.querySelector('.ag-doc-body'), got = agentDocs[uri];
  body.replaceChildren();
  if (!got) return;
  if (got.pending) {append(body, 'p', 'muted', '正在读取…'); return;}
  if (got.error) {append(body, 'p', 'inline-msg', '读取失败：' + got.error); return;}
  texts(append(body, 'small', 'muted'), 'resources/read · ' + got.ms + ' ms · ' + jvSize(got.bytes));
  if (got.json) {
    // A computed fact comes back as JSON: shown indented, as data rather than as a document.
    let shown = got.text;
    try {shown = JSON.stringify(JSON.parse(got.text), null, 2);} catch (_) { /* shown as it came */ }
    const pre = append(body, 'pre', 'ag-doc-text ag-doc-json'); pre.dataset.noI18n = ''; pre.tabIndex = 0;
    pre.setAttribute('role', 'region'); pre.setAttribute('aria-label', uri); pre.textContent = shown;
    agCopyButton(body, '复制全文', () => got.text);
    return;
  }
  // The rule documents are Markdown; they are laid out with the same DOM-only renderer as chat answers.
  const doc2 = append(body, 'div', 'ag-doc-text chat-md'); doc2.dataset.noI18n = ''; doc2.tabIndex = 0;
  doc2.setAttribute('role', 'region'); doc2.setAttribute('aria-label', uri);
  if (window.XuanShuMarkdown) window.XuanShuMarkdown.render(got.text, doc2); else {doc2.textContent = got.text; doc2.style.whiteSpace = 'pre-wrap';}
  agCopyButton(body, '复制全文', () => got.text);
}
// The service's capabilities, read once for the Agent page and the professional page. A failed lookup is tried
// again once another access token is entered.
function ensureCapabilities() {
  const token = $('#api_token').value;
  if ((capabilities === null || (capabilitiesError && token !== capabilitiesToken)) && !capabilitiesPending) {
    capabilitiesPending = true; capabilitiesToken = token; capabilities = null;
    fetch('/api/capabilities', {headers: token ? {'Authorization': 'Bearer ' + token} : {}})
      .then(reply => reply.ok ? reply.json() : Promise.reject(new Error('HTTP ' + reply.status)))
      .then(data => {capabilities = data; capabilitiesError = '';}).catch(err => {capabilities = {}; capabilitiesError = err.message;})
      .finally(() => {capabilitiesPending = false; if (active === 'integration' || active === 'professional') render();});
  }
}
function renderIntegration() {
  title(result, 'Agent 接入中心', 'MCP 连接自检 · 工具目录 · 客户端配置');
  append(result, 'p', 'info-inline', '本项目兼容 MCP 2026-07-28 和旧版 2025 协议的 stdio / Streamable HTTP；本地 Web 运行不等于已上线公网或已登记到 ChatGPT/Claude。');
  const token = $('#api_token').value;
  ensureCapabilities();
  if ((agentCatalog === null || (agentCatalog.failed && token !== agentCatalog.token)) && !agentPending) loadAgentCatalog();
  const catalog = agentCatalog;
  const counts = (capabilities && capabilities.counts) || {};
  const count = (key, unit) => typeof counts[key] === 'number' ? counts[key] + ' ' + unit : capabilities === null ? '…' : '—';
  const box = rules(result, [
    {label: 'MCP 工具', value: count('mcp_tools', 'Tools'), detail: '八字 / 紫微 / 奇门 / 历法 / 关系 / 运限 / 审计'},
    {label: '规则资源', value: count('mcp_resources', 'Resources'), detail: '方法规则、隐私和限制说明'},
    {label: 'Agent Skills', value: count('agent_skills', 'Skills'), detail: '放在源码 skills/ 目录'},
    {label: '提示模板', value: count('mcp_prompts', 'Prompts'), detail: '可复用计算工作流'},
  ]);
  if (box) box.id = 'integration-counts';
  if (capabilitiesError) append(result, 'p', 'inline-msg', '读取服务能力失败：' + capabilitiesError + (capabilitiesError === 'HTTP 401' ? '，请检查 API 访问令牌。' : '。')).id = 'integration-error';
  // Contents: each part of the page, with its size once the server has answered.
  const sizes = {tools: catalog && catalog.tools, prompts: catalog && catalog.prompts, resources: catalog && catalog.resources, skills: catalog && catalog.skills};
  const nav = append(result, 'nav', 'ag-nav'); nav.setAttribute('aria-label', '本页内容');
  [['check', '连接自检'], ['setup', '接入配置'], ['tools', '工具目录'], ['prompts', '提示模板'], ['resources', '规则资源'], ['skills', 'Skills']].forEach(([key, label]) => {
    const link = append(nav, 'a', 'ag-nav-link'); link.href = '#integration-' + key;
    texts(link, label); if (sizes[key]) append(link, 'small', null, String(sizes[key].length));
  });
  nav.addEventListener('click', e => {
    const link = e.target.closest('a'); if (!link) return;
    e.preventDefault(); const target = $(link.getAttribute('href')); target.scrollIntoView({block: 'start'}); target.focus({preventScroll: true});
  });
  const section = (key, heading, detail) => {
    const part = append(result, 'section', 'ag-section'); part.id = 'integration-' + key; part.tabIndex = -1;
    const head = append(part, 'div', 'ag-section-head');
    append(head, 'h4', 'subheading', heading);
    if (detail) append(head, 'small', 'muted', detail);
    return part;
  };
  // The six parts, each drawn by its own function below.
  integrationCheck(section('check', '连接自检', '本页刚刚用两代协议实际调用了这台服务'), catalog, counts);
  integrationSetup(section('setup', '接入配置', '选择客户端和系统，填入项目所在的文件夹'));
  integrationTools(section('tools', '工具目录', 'Agent 通过 tools/list 看到的就是这些'), catalog);
  integrationPrompts(section('prompts', '提示模板', 'prompts/list：客户端可直接选用的工作流提示'), catalog);
  integrationResources(section('resources', '规则资源', 'resources/list：Agent 可读取的方法规则与限制'), catalog);
  integrationSkills(section('skills', 'Skills', 'skills/list：可导入客户端的工作流说明'), catalog);
  append(result, 'div', 'feature-note', '公网接入必须单独部署 HTTPS、配置安全令牌/宿主支持的鉴权方式，并由用户在宿主平台进行连接授权。当前尚未自动注册插件。');
}
// 1. The connection check, step by step, in both protocol generations.
function integrationCheck(check, catalog, counts) {
  if (!catalog || agentPending) append(check, 'p', 'info-inline', catalog ? '正在重新检测，下面先保留上一次的结果…' : '正在通过 POST /mcp 检测…').setAttribute('role', 'status');
  else {
    const failures = catalog.steps.filter(s => !s.ok).length;
    const line = append(check, 'p', 'ag-summary ' + (failures ? 'is-fail' : 'is-ok')); line.id = 'integration-summary';
    append(line, 'span', 'ag-dot');
    const summary = append(line, 'span');
    if (!failures) {
      texts(summary, '已连上', ' ');
      append(summary, 'b', null, catalog.server.name + ' ' + catalog.server.version).dataset.noI18n = '';
      texts(summary, '：', '全部', ' ' + catalog.steps.length + ' ', '步通过');
    } else {
      texts(summary, failures + ' ', '步没有通过，原因写在对应一行');
      if (catalog.steps.some(s => !s.ok && /HTTP 401/.test(s.detail[0]))) texts(summary, '；', '请检查 API 访问令牌。');
      else if (catalog.steps.some(s => !s.ok && /HTTP 403/.test(s.detail[0]))) texts(summary, '；', '服务拒绝了本页的来源（Origin），请检查允许的来源设置。');
    }
    const steps = append(check, 'ol', 'ag-steps'); steps.id = 'integration-steps';
    catalog.steps.forEach(s => {
      const item = append(steps, 'li', 'ag-step ' + (s.ok ? 'is-ok' : 'is-fail'));
      append(item, 'span', 'ag-dot');
      append(item, 'code', 'ag-method', s.method);
      append(item, 'span', 'ag-proto', s.protocol);
      const detail = texts(append(item, 'span', 'ag-detail'), ...s.detail);
      if (!s.ok) detail.dataset.noI18n = '';
      if (s.ok) append(item, 'small', 'ag-ms', s.ms + ' ms');
      append(item, 'span', 'visually-hidden', s.ok ? '通过' : '未通过');
    });
    const facts = append(check, 'div', 'ag-facts');
    if (catalog.server && catalog.server.versions.length) {
      const line = append(facts, 'p'); append(line, 'span', 'muted', '服务支持的协议版本');
      catalog.server.versions.forEach(v => append(line, 'code', 'ag-chip', v));
    }
    if (catalog.tools && typeof counts.mcp_tools === 'number') {
      const same = counts.mcp_tools === catalog.tools.length;
      const line = append(facts, 'p', same ? 'ag-same' : 'ag-differ'); line.id = 'integration-consistency';
      texts(line, same ? '工具数与 /api/capabilities 的计数一致' : '工具数与 /api/capabilities 的计数不一致', '：', catalog.tools.length + ' / ' + counts.mcp_tools);
    }
  }
  const recheck = append(check, 'button', 'tiny-button', '重新检测'); recheck.type = 'button'; recheck.id = 'integration-recheck';
  // The last results stay on screen during a recheck, so the page does not jump and opened examples stay open.
  if (agentPending) recheck.setAttribute('aria-disabled', 'true');
  recheck.addEventListener('click', () => {if (agentPending) return; loadAgentCatalog(); render();});
}
// 2. Configuration for each client, from the project path typed here.
function integrationSetup(setup) {
  const pick = (parent, label, options, key, idPrefix) => {
    const row = append(parent, 'div', 'ag-segment'); row.setAttribute('role', 'group'); row.setAttribute('aria-label', label);
    append(row, 'span', 'ag-segment-label', label).setAttribute('aria-hidden', 'true');
    options.forEach(([value, text]) => {
      const b = append(row, 'button', 'ag-seg', text); b.type = 'button'; b.id = idPrefix + value;
      b.setAttribute('aria-pressed', String(agentDraft[key] === value));
      b.addEventListener('click', () => {agentDraft[key] = value; drawSetup(); row.querySelectorAll('.ag-seg').forEach(x => x.setAttribute('aria-pressed', String(x === b)));});
    });
  };
  pick(setup, '客户端', [['claude-desktop', 'Claude Desktop'], ['claude-code', 'Claude Code'], ['codex', 'Codex'], ['http', 'HTTP 直连']], 'client', 'integration-client-');
  pick(setup, '系统', [['posix', 'macOS / Linux'], ['windows', 'Windows']], 'os', 'integration-os-');
  const pathRow = append(setup, 'div', 'inline-control ag-path');
  const pathInput = createInput('项目文件夹（只用于生成下面的文本，不保存、不上传）', 'text', agentDraft.path, pathRow);
  pathInput.id = 'integration-path'; pathInput.spellcheck = false; pathInput.autocomplete = 'off'; pathInput.maxLength = 400;
  pathInput.placeholder = agentDraft.os === 'windows' ? 'C:\\path\\to\\xuanshu' : '/path/to/xuanshu';
  const setupBody = append(setup, 'div', 'ag-setup'); setupBody.id = 'integration-setup-body';
  const origin = location.origin === 'null' ? 'http://127.0.0.1:8000' : location.origin;
  const drawSetup = () => {
    pathInput.placeholder = agentDraft.os === 'windows' ? 'C:\\path\\to\\xuanshu' : '/path/to/xuanshu';
    const plan = agentSetup(origin);
    setupBody.replaceChildren();
    const how = append(setupBody, 'p', 'ag-how', plan.how);
    if (plan.where) {const where = append(how, 'code', 'ag-where', plan.where); where.dataset.noI18n = ''; how.insertBefore(document.createTextNode(' '), where);}
    plan.blocks.forEach((block, i) => {
      const fig = append(setupBody, 'figure', 'ag-block');
      const cap = append(fig, 'figcaption', null, block.caption);
      const code = append(fig, 'pre', 'json-code', block.code); code.dataset.noI18n = ''; code.id = 'integration-snippet' + (i ? '-' + i : '');
      const copy = agCopyButton(cap, i ? '复制' : '复制配置', () => block.code, i ? null : 'integration-copy');
      copy.setAttribute('aria-label', calT('复制') + ' ' + calT(block.caption));
    });
    if (!agentDraft.path.trim() && agentDraft.client !== 'http') append(setupBody, 'p', 'small-text', '还没填项目文件夹，文本里是占位路径；运行 Python 的虚拟环境要先安装项目依赖。');
    if ($('#api_token').value && agentDraft.client !== 'claude-desktop' && agentDraft.client !== 'codex') append(setupBody, 'p', 'small-text', '令牌写成环境变量 MCP_BEARER_TOKEN 的占位（与服务端令牌同名），不会把你填写的令牌放进这段文本。');
  };
  pathInput.addEventListener('input', () => {agentDraft.path = pathInput.value; drawSetup();});
  drawSetup();
}
// 3. The tool catalogue: grouped, searchable, each with its parameters, an example call and a trial run.
function integrationTools(toolsPart, catalog) {
  if (!catalog) append(toolsPart, 'p', 'muted', '…');
  else if (!catalog.tools) append(toolsPart, 'p', 'inline-msg', '没有读到工具列表，见上方连接自检。');
  else {
    const tools = catalog.tools;
    // The server marks each tool read-only and repeatable (MCP annotations); say it once rather than on every card.
    if (tools.every(t => t.annotations && t.annotations.readOnlyHint && t.annotations.idempotentHint && t.annotations.openWorldHint === false))
      append(toolsPart, 'p', 'small-text ag-hints', '全部工具都标注为只读：不写入、不联网，重复调用不改变任何东西（不传时刻的工具按当前时间计算），支持这项标注的客户端可以不逐次确认就让 Agent 调用。').id = 'integration-hints';
    const groupOf = name => (AG_GROUPS.find(g => g[2].includes(name)) || ['other', '其他'])[0];
    const groups = AG_GROUPS.map(([key, label, names]) => [key, label, names.map(n => tools.find(t => t.name === n)).filter(Boolean)]);
    const others = tools.filter(t => groupOf(t.name) === 'other');
    if (others.length) groups.push(['other', '其他', others]);
    const bar = append(toolsPart, 'div', 'inline-control ag-toolbar');
    const search = createInput('按名称、用途或参数筛选', 'search', agentDraft.query, bar); search.id = 'integration-search'; search.maxLength = 80;
    search.setAttribute('aria-describedby', 'integration-tool-count');
    const status = append(bar, 'span', 'ag-count'); status.id = 'integration-tool-count'; status.setAttribute('role', 'status');
    const chips = append(toolsPart, 'div', 'ag-groups'); chips.setAttribute('role', 'group'); chips.setAttribute('aria-label', '按用途');
    [['all', '全部', tools], ...groups.filter(g => g[2].length)].forEach(([key, label, list]) => {
      const chip = append(chips, 'button', 'ag-group-chip'); chip.type = 'button'; chip.id = 'integration-group-' + key;
      texts(chip, label); append(chip, 'small', null, String(list.length));
      chip.setAttribute('aria-pressed', String(agentDraft.group === key));
      chip.addEventListener('click', () => {agentDraft.group = key; chips.querySelectorAll('.ag-group-chip').forEach(x => x.setAttribute('aria-pressed', String(x === chip))); filter();});
    });
    const listBox = append(toolsPart, 'div', 'ag-catalog'); listBox.id = 'integration-catalog';
    groups.filter(g => g[2].length).forEach(([key, label, list]) => {
      const group = append(listBox, 'section', 'ag-group'); group.id = 'integration-group-sec-' + key; group.dataset.group = key;
      const h = append(group, 'h5', 'ag-group-title'); texts(h, label); append(h, 'small', null, String(list.length));
      const grid = append(group, 'div', 'ag-tools');
      list.forEach(tool => {
        const card = append(grid, 'article', 'ag-tool'); card.id = 'integration-tool-' + tool.name; card.dataset.group = key;
        const tab = AG_TABS[tool.name] && tabs.find(t => t.dataset.tab === AG_TABS[tool.name]);
        const props = Object.keys((tool.inputSchema || {}).properties || {});
        card.dataset.search = [tool.name, tool.title, calT(tool.title || ''), tool.description, label, calT(label), tab ? tabSource(tab) : '', tab ? tab.textContent : '', ...props].join(' ').toLowerCase();
        const head = append(card, 'div', 'ag-tool-head');
        append(head, 'b', 'ag-tool-title', tool.title || tool.name);
        append(head, 'code', 'ag-name', tool.name).dataset.noI18n = '';
        const desc = append(card, 'p', 'ag-desc'); desc.id = 'integration-desc-' + tool.name;
        append(desc, 'span', 'muted', 'Agent 看到的说明');
        const words = append(desc, 'span', null, ' ' + (tool.description || '')); words.lang = 'en'; words.dataset.noI18n = '';
        // A long description is shown in three lines until opened.
        if ((tool.description || '').length > 180) {
          const full = agentDraft.expanded.has(tool.name);
          desc.classList.toggle('is-clamped', !full);
          const more = append(card, 'button', 'ag-more', full ? '收起' : '展开全文'); more.type = 'button'; more.id = 'integration-more-' + tool.name;
          more.setAttribute('aria-expanded', String(full)); more.setAttribute('aria-controls', desc.id);
          more.addEventListener('click', () => {
            const open = desc.classList.toggle('is-clamped') === false;
            if (open) agentDraft.expanded.add(tool.name); else agentDraft.expanded.delete(tool.name);
            more.setAttribute('aria-expanded', String(open)); more.textContent = open ? '收起' : '展开全文';
          });
        }
        agParams(card, tool);
        const actions = append(card, 'div', 'ag-actions');
        if (tab) {
          const open = append(actions, 'button', 'tiny-button', ''); open.type = 'button'; open.id = 'integration-open-' + tool.name;
          texts(open, '打开工作台页面', '：', tabSource(tab));
          open.addEventListener('click', () => {activateTab(tab); tab.focus();});
        }
        const example = append(card, 'details', 'ag-example'); example.id = 'integration-example-' + tool.name;
        append(example, 'summary', null, '调用示例与试运行').id = 'integration-example-summary-' + tool.name;
        append(example, 'p', 'small-text', '示例用固定的演示出生资料，不读取你填写的出生信息。');
        const request = JSON.stringify(agCall(tool), null, 2);
        const pre = append(example, 'pre', 'json-code ag-request', request); pre.dataset.noI18n = '';
        const row = append(example, 'div', 'ag-actions');
        agCopyButton(row, '复制请求', () => request).setAttribute('aria-label', '复制请求 ' + tool.name);
        const trial = append(row, 'button', 'tiny-button', '试运行'); trial.type = 'button'; trial.id = 'integration-try-' + tool.name;
        const output = append(example, 'div', 'ag-run'); output.id = 'integration-run-' + tool.name;
        agRunView(output, tool);
        trial.setAttribute('aria-label', '试运行 ' + tool.name);
        if (agentRuns[tool.name] && agentRuns[tool.name].pending) trial.setAttribute('aria-disabled', 'true');
        trial.addEventListener('click', () => agTry(tool, output, trial));
      });
    });
    const empty = append(toolsPart, 'p', 'info-inline', '没有符合条件的工具。'); empty.id = 'integration-empty';
    const filter = () => {
      const words = agentDraft.query.trim().toLowerCase().split(/\s+/).filter(Boolean);
      let shown = 0;
      listBox.querySelectorAll('.ag-group').forEach(group => {
        let visible = 0;
        group.querySelectorAll('.ag-tool').forEach(card => {
          const keep = (agentDraft.group === 'all' || card.dataset.group === agentDraft.group) && words.every(w => card.dataset.search.includes(w));
          card.hidden = !keep; if (keep) visible++;
        });
        group.hidden = !visible; shown += visible;
      });
      status.replaceChildren(); texts(status, '显示', ' ' + shown + ' / ' + tools.length + ' ', '个工具');
      empty.hidden = shown > 0;
    };
    let timer = null;
    search.addEventListener('input', () => {agentDraft.query = search.value; clearTimeout(timer); timer = setTimeout(filter, 150);});
    filter();
  }
}
// 4. Prompt templates.
function integrationPrompts(promptsPart, catalog) {
  if (catalog && catalog.prompts) {
    const list = append(promptsPart, 'ul', 'ag-list'); list.id = 'integration-prompt-list';
    catalog.prompts.forEach(p => {
      const item = append(list, 'li', 'ag-item');
      const head = append(item, 'div', 'ag-tool-head');
      append(head, 'b', 'ag-tool-title', p.title || p.name);
      append(head, 'code', 'ag-name', p.name).dataset.noI18n = '';
      const desc = append(item, 'p', 'ag-desc', p.description || ''); desc.lang = 'en'; desc.dataset.noI18n = '';
      const args = append(item, 'ul', 'ag-params'); args.dataset.noI18n = '';
      (p.arguments || []).forEach(a => {
        const li = append(args, 'li', 'ag-param' + (a.required ? ' is-required' : ''));
        append(li, 'code', null, a.name + (a.required ? '*' : ''));
        if (a.description) tip(li, a.description);
      });
    });
  } else if (catalog) append(promptsPart, 'p', 'inline-msg', '没有读到提示模板，见上方连接自检。');
}
// 5. Rule resources, each readable here through resources/read.
function integrationResources(resourcesPart, catalog) {
  // One resource as a row that reads it through resources/read when opened.
  const docRow = (list, id, uri, label, note) => {
    const doc = append(list, 'details', 'ag-doc'); doc.id = id;
    const summary = append(doc, 'summary');
    append(summary, 'code', 'ag-name', label).dataset.noI18n = '';
    append(summary, 'small', 'muted', note);
    append(doc, 'div', 'ag-doc-body');
    doc.addEventListener('toggle', async () => {
      if (!doc.open) return;
      if (!agentDocs[uri] || agentDocs[uri].error) {
        agentDocs[uri] = {pending: true}; agDocView(doc, uri);
        try {
          const out = await mcpRequest('resources/read', {uri});
          const contents = out.result.contents || [];
          agentDocs[uri] = {text: contents.map(c => c.text || '').join('\n'), ms: out.ms, bytes: out.bytes,
            json: contents.length > 0 && contents.every(c => c.mimeType === 'application/json')};
        } catch (e) {agentDocs[uri] = {error: e.message};}
        // The page may have been redrawn while reading; the details shown now get the text.
        const shown = document.getElementById(doc.id);
        if (shown) agDocView(shown, uri);
      } else agDocView(doc, uri);
    });
    agDocView(doc, uri);
  };
  if (catalog && catalog.resources) {
    const list = append(resourcesPart, 'div', 'ag-docs'); list.id = 'integration-resource-list';
    catalog.resources.forEach(r => docRow(list, 'integration-doc-' + r.name, r.uri, r.uri, r.mimeType || ''));
  } else if (catalog) append(resourcesPart, 'p', 'inline-msg', '没有读到规则资源，见上方连接自检。');
  // Resource templates address computed facts (a year's solar terms, a day's lunar date); each row opens on an
  // example address filled with today.
  if (catalog && catalog.templates && catalog.templates.length) {
    texts(append(resourcesPart, 'p', 'field-help'), 'resources/templates/list', '：', '按地址读取的计算结果，打开时以今天为例读取。');
    const list = append(resourcesPart, 'div', 'ag-docs'); list.id = 'integration-template-list';
    const today = localToday();
    catalog.templates.forEach(t => {
      const example = t.uriTemplate.replace('{year}', today.slice(0, 4)).replace('{date}', today);
      docRow(list, 'integration-template-' + t.name, example, t.uriTemplate, t.title || t.name);
    });
  }
}
// 6. Skills offered through the MCP Skills extension.
function integrationSkills(skillsPart, catalog) {
  if (catalog && catalog.skills) {
    append(skillsPart, 'p', 'small-text', '通过 MCP 导入的目录只放几个高优先级工作流；完整的 Skills 在源码 skills/ 目录，数量见上方计数。');
    const list = append(skillsPart, 'ul', 'ag-list'); list.id = 'integration-skill-list';
    catalog.skills.forEach(s => {
      const item = append(list, 'li', 'ag-item');
      const head = append(item, 'div', 'ag-tool-head');
      append(head, 'code', 'ag-name', (s.frontmatter || {}).name || s.uri).dataset.noI18n = '';
      const digest = ((s.resources || [])[0] || {}).digest || '';
      if (digest) {const d = append(head, 'small', 'ag-digest', digest.slice(0, 19) + '…'); tip(d, digest); d.dataset.noI18n = '';}
      const desc = append(item, 'p', 'ag-desc', (s.frontmatter || {}).description || ''); desc.lang = 'en'; desc.dataset.noI18n = '';
    });
  } else if (catalog) append(skillsPart, 'p', 'inline-msg', '没有读到 Skills，见上方连接自检。');
}
function renderConsultation() {
  title(result, '问题驱动咨询工作流', '真实执行工具 · 保留证据来源 · 不在服务器保存对话');
  note(result, '这是确定性工具编排，不是自主 LLM。不会根据传统命盘给出人生成功率或虚构事件。');
  const area=append(result,'div','result-card');
  const label=append(area,'label',null,'你现在想研究什么问题？'); label.htmlFor='consult-question';
  const question=append(area,'textarea');question.id='consult-question'; question.rows=3;
  question.maxLength=600;question.value=consultDraft.question;
  const shortcuts=append(area,'div','consult-shortcuts');
  append(shortcuts,'span','small-text','常见咨询问题：');
  const examples=[
    ['本命概览','natal','请按传统八字和紫微规则整理我的本命结构，并标明计算依据。'],
    ['年度事业','career',`${new Date().getFullYear()+1} 年我的事业选择可从哪些传统结构和现实约束分析？`],
    ['双人关系','relationship','请比较两个人的传统命盘结构，列出共同点与差异。'],
    ['候选择时','timing','我有几个候选时间，请比较传统择时标签和现实限制。'],
    ['方案对照','decision','请比较几个真实可行的方案，列出不同权重下的优缺点。']
  ];
  examples.forEach(([label,value,example])=>{
    const item=append(shortcuts,'button','tiny-button',label);item.type='button';
    item.addEventListener('click',()=>{
      question.value=example;
      intent.value=value;
      consultDraft.question=example;
      consultDraft.intent=value;
      question.focus();
    });
  });
  const controls=append(area,'div','inline-control');
  const intentLabel=append(controls,'label',null,'问题场景');
  const intent=append(intentLabel,'select');intent.id='consult-intent';
  [['auto','自动识别'],['natal','本命分析'],['career','事业/年度'],['relationship','双人关系'],['timing','多时刻查询'],['decision','方案比较'],['rules','规则分歧']].forEach(([value,text])=>{const opt=append(intent,'option',null,text);opt.value=value;});
  intent.value=consultDraft.intent;
  const year=createInput('农历年（选填）','number',consultDraft.lunarYear,controls);year.id='consult-year';year.min='1901';year.max='2099';
  const advanced=append(area,'details','consult-advanced');advanced.id='consult-advanced';advanced.open=consultAdvancedOpen;
  append(advanced,'summary',null,'更多咨询选项：合盘、候选日期、现实条件和完整报告');
  advanced.addEventListener('toggle',()=>{consultAdvancedOpen=advanced.open;});
  const advancedControls=append(advanced,'div','inline-control');
  const partnerLabel=append(advancedControls,'label',null,'使用第二人出生资料（自愿）');
  const partnerCheck=append(partnerLabel,'input');partnerCheck.type='checkbox';partnerCheck.id='consult-use-partner';partnerCheck.checked=consultDraft.usePartner;
  const partnerDate=createInput('第二人时间（当地）','datetime-local',consultDraft.partnerDate,advancedControls);partnerDate.id='consult-partner-date';
  const candidateLabel=append(advancedControls,'label',null,'多个候选时刻：每行一个 ISO 本地时间（最多5个）');
  const candidates=append(candidateLabel,'textarea');candidates.rows=2;candidates.id='consult-candidates';candidates.value=consultDraft.candidateDates;
  const factLabel=append(advancedControls,'label',null,'现实条件或目标（选填；每行一条，最多8条；仅本次使用）');
  const facts=append(factLabel,'textarea');facts.rows=3;facts.id='consult-real-world-facts';facts.value=consultDraft.facts;
  const fullLabel=append(advancedControls,'label',null,'同时生成完整技术报告');
  const full=append(fullLabel,'input');full.type='checkbox';full.id='consult-full-report';full.checked=consultDraft.includeReport;
  // Leave to use the birth data sits beside the run button, where it is decided.
  const runRow=append(area,'div','consult-run-row');
  const consent=append(runRow,'label','check-line consult-consent');
  const birthCheck=append(consent,'input');birthCheck.type='checkbox';birthCheck.id='consult-use-birth';birthCheck.checked=consultDraft.useBirth;
  consent.append('本次允许使用出生资料');
  birthCheck.addEventListener('change',()=>{if(birthCheck.checked&&consent.classList.contains('is-needed')){consent.classList.remove('is-needed');const box=$('#consult-feedback');if(box)box.textContent='';}});
  // Preserve unsent edits while switching tools; only in-memory, never uploaded.
  const preserveDraft=()=>{
    consultDraft={
      question:question.value, intent:intent.value, useBirth:birthCheck.checked,
      usePartner:partnerCheck.checked,partnerDate:partnerDate.value,
      lunarYear:year.value,candidateDates:candidates.value,
      facts:facts.value,includeReport:full.checked
    };
  };
  [question,intent,year,birthCheck,partnerCheck,partnerDate,candidates,facts,full].forEach(control=>{
    control.addEventListener('input',preserveDraft);
    control.addEventListener('change',preserveDraft);
  });
  const launch=append(runRow,'button','primary-btn','执行咨询工作流');launch.type='button';launch.id='consult-run';
  const feedback=append(area,'p','inline-msg');feedback.id='consult-feedback';
  if(consultPending){launch.disabled=true;feedback.className='inline-msg progress';feedback.textContent='正在按问题调用计算工具…';}
  launch.addEventListener('click', async()=>{
    consultDraft={question:question.value,intent:intent.value,useBirth:birthCheck.checked,usePartner:partnerCheck.checked,partnerDate:partnerDate.value,lunarYear:year.value,candidateDates:candidates.value,facts:facts.value,includeReport:full.checked};
    if(!question.value.trim()){feedback.textContent='请输入具体问题';return;}
    // A scenario that needs the birth data is not sent without leave to use it: the box beside the button says so
    // before anything runs, instead of a run that comes back asking for it.
    if(!birthCheck.checked&&(CW_NEEDS_BIRTH.has(intent.value)||full.checked)){
      consent.classList.add('is-needed');feedback.className='inline-msg';
      feedback.textContent=full.checked&&!CW_NEEDS_BIRTH.has(intent.value)?'完整技术报告要用出生资料：勾选旁边的「本次允许使用出生资料」后再执行。':'这个场景要用出生资料：勾选旁边的「本次允许使用出生资料」后再执行。';
      announce(calT(feedback.textContent));birthCheck.focus();return;
    }
    const payload={question:question.value,intent:intent.value};
    if(birthCheck.checked)payload.birth=readInput();
    if(partnerCheck.checked){if(!birthCheck.checked||!partnerDate.value){feedback.textContent='合盘需要勾选使用出生资料，并填写第二人的当地出生时间';return;}
      payload.partner={birth_datetime:partnerDate.value,timezone:$('#timezone').value,gender:'unspecified'};payload.partner_authorized=true;
    }
    if(year.value.trim())payload.lunar_year=Number(year.value);
    if(candidates.value.trim()){
      const values=candidates.value.split('\n').map(x=>x.trim()).filter(Boolean);
      if(values.length>5){feedback.textContent='候选时刻最多5个';return;}
      payload.candidate_times=values.map(v=>({birth_datetime:v,timezone:$('#timezone').value}));
    }
    if(facts.value.trim()){const items=facts.value.split('\n').map(v=>v.trim()).filter(Boolean);
      if(items.length>8||items.some(x=>x.length>220)){feedback.textContent='现实条件最多8条，每条不超过220字';return;}
      payload.real_world_facts=items.map(statement=>({category:'constraint',statement}));
    }
    if(full.checked&&birthCheck.checked)payload.include_full_report=true;
    if(consultCursor)payload.continuation=consultCursor;
    // The form sends 12:00 when the hour is unknown; the result says so instead of reading as a known time.
    const hourUnknown=birthCheck.checked&&$('#hour_unknown').checked, ticket=++consultTicket;
    consultPending=true; launch.disabled=true; feedback.className='inline-msg progress'; feedback.textContent='正在按问题调用计算工具…';
    try{
      const reply=await postJSON('/api/consultation',payload);
      if(ticket!==consultTicket)return;
      consultPending=false;
      consultResult={...reply,xsHourUnknown:hourUnknown};consultCursor=reply.continuation;consultRunKey=payload.birth?JSON.stringify(payload.birth):null;
      render();
      const head=$('#consult-head');if(head)head.focus({preventScroll:true});
      announce('咨询工作流已执行：'+(CW_STATUS[reply.status]||[reply.status])[0]);
    }
    catch(e){if(ticket===consultTicket){consultPending=false;const box=$('#consult-feedback');if(box){box.className='inline-msg';box.textContent='执行失败：'+e.message;}}}
    finally{const button=$('#consult-run');if(button&&ticket===consultTicket)button.disabled=false;}
  });
  if(!consultResult)return;
  renderConsultationResult(consultResult);
}
// The consultation as it ran: what it was taken to be about and why, each tool it called with what came out and the
// observations drawn from it, what is still missing with a way to supply it, and how a follow-up carries on.
const CW_INTENTS = {natal: '本命分析', career: '事业/年度', relationship: '双人关系', timing: '多时刻查询', decision: '方案比较', rules: '规则分歧'};
// The scenarios that read the birth data (app/consultation.py asks for it for these); 自动识别 is left to the server.
const CW_NEEDS_BIRTH = new Set(['natal', 'career', 'relationship', 'rules']);
const CW_STATUS = {completed: ['已完成', 'is-done'], partial: ['部分完成，还缺输入', 'is-partial'], needs_input: ['需要补充输入', 'is-missing']};
// The workbench page of each tool; a page is offered only for tools whose page shows the chart the consultation used.
const CW_TOOLS = {chart_quality_audit: ['排盘质量审计', 'quality'], deep_evidence_review: ['深度证据', 'deep'],
  annual_transformations: ['年干四化', 'annual'], bazi_dayun: ['大运干支', 'dayun'], birth_boundary_map: ['生时边界地图', 'boundaries'],
  structured_report: ['综合报告', 'report'], rule_comparison: ['规则差异对照'], pair_comparison: ['双人对照'], decision_matrix: ['方案决策']};
const CW_ROUTES = {'intent selected explicitly': '手动选择了场景', 'matrix supplied': '提供了方案评分', 'candidate_times supplied': '填写了候选时刻',
  'no domain keywords; inherited client-provided topic cursor': '没有场景关键词，沿用上一问的场景',
  'no domain keywords; default to natal structural review': '没有场景关键词，默认看本命结构'};
const CW_TYPES = {'user-provided': '你提供的', calculated: '计算结果', 'traditional-rule': '传统规则', 'user-assumption': '你的评分'};
function cwToolName(tool) {
  const m = /^qimen_hour_chart_(\d+)$/.exec(tool);
  return m ? ['奇门遁甲', ' · ', '候选', ' ' + m[1]] : [(CW_TOOLS[tool] || [tool])[0]];
}
// A star and its transformation, each translated whole; English puts a space between them (太阴化禄 → Tai Yin Hua Lu).
function cwPair(star, type) {const pair = elt('span', 'cw-pair'); append(pair, 'span', null, star); append(pair, 'span', null, type); return pair;}
// One line of what each tool came back with, read from its own result.
// shown: how many of the tool's observations the consultation kept for this question; hourUnknown: the birth time was
// a 12:00 stand-in.
function cwToolFact(tool, r, shown, hourUnknown) {
  if (!r) return null;
  if (tool === 'chart_quality_audit') {
    const n = r.flags.filter(f => f.severity === 'review').length;
    if (hourUnknown) return ['时辰不详：只检查了 12:00 占位时间', ' · ', n, ' 项需核对'];
    return n ? [n, ' 项需核对'] : ['没有需要核对的边界', ' · ', r.flags.length, ' 项提示'];
  }
  if (tool === 'deep_evidence_review') {
    const passed = r.checks.filter(c => c.passed).length;
    const count = shown < r.findings.length ? [r.findings.length, ' 条观察', ' · ', '下面列出与问题相关的', ' ' + shown, ' 条'] : [r.findings.length, ' 条观察'];
    return [...count, ' · ', '内部检查', ' ' + passed + '/' + r.checks.length, ' ', '通过'];
  }
  if (tool === 'annual_transformations') return [r.lunar_year, ' 农历年', ' ' + r.year_pillar, ' · ', ...r.transformations.flatMap((t, i) => [i ? ' ' : '', cwPair(t.star, t.type)])];
  if (tool === 'bazi_dayun') {
    // The start age moves with the birth time; with the hour unknown it is not stated (the 大运 page shows which parts hold).
    if (hourUnknown) return ['时辰不详：起运岁数随时辰而定', ' · ', r.periods.length, ' 步大运'];
    const p = r.start_age_traditional_parts;
    return [r.direction === 'forward' ? '顺排' : '逆排', ' · ', '起运约', ' ', p.years, ' 岁', ' ', p.months, ' 个月', ' · ', r.periods.length, ' 步大运'];
  }
  if (tool === 'birth_boundary_map') return ['误差', ' ±' + r.uncertainty_minutes, ' 分钟', ...((r.clipped_to_supported_range || []).length ? [' · ', '已截到支持范围'] : []), ' · ', r.boundaries.length, ' 个规则切换点'];
  if (tool === 'structured_report') return [r.sections.length, ' 节'];
  if (tool === 'decision_matrix' && r.ranked_options.length) return ['排在第一', ' ', r.ranked_options[0].name];
  if (/^qimen_hour_chart_/.test(tool)) return [r.solar_term, ' · ', r.dun, ' ' + r.bureau, ' 局', ' · ', r.yuan, ' · ', '值符', ' ', r.zhi_fu_star, ' · ', '值使', ' ', r.zhi_shi_door];
  return null;
}
function cwObservation(list, o) {
  const item = append(list, 'li', 'cw-ob');
  append(item, 'span', 'cw-type cw-type-' + o.type, CW_TYPES[o.type] || o.type);
  append(item, 'p', 'cw-ob-text', o.text);
  if (o.limit) texts(append(item, 'p', 'cw-ob-limit'), '适用边界：', o.limit);
  const src = append(item, 'p', 'cw-ob-src');
  append(src, 'span', null, '来源字段');
  append(src, 'code', null, o.path);
  (o.rule_ids || []).forEach(id => append(src, 'code', 'cw-rule', id));
  if ((o.evidence_paths || []).length) {
    const ev = append(src, 'span', 'cw-ev');
    texts(ev, ' · ', '证据', ' ' + o.evidence_paths.length, ' 项');
    tip(ev, o.evidence_paths.map((path, i) => path + '  sha256 ' + ((o.evidence_hashes || [])[i] || '').slice(0, 16)).join('\n'));
  }
  (o.method_references || []).forEach(href => {if (!externalLink(src, 'cw-ref', '方法出处', href)) append(src, 'code', null, href);});
}
function renderConsultationResult(c) {
  const v = c.verification || {}, [statusText, statusClass] = CW_STATUS[c.status] || [c.status, ''];
  const head = append(result, 'section', 'cw-head ' + statusClass); head.id = 'consult-head'; head.tabIndex = -1;
  const line = append(head, 'div', 'cw-status');
  append(line, 'b', 'cw-badge', statusText);
  append(line, 'span', 'cw-intent', CW_INTENTS[c.intent] || c.intent);
  if (c.continuation && c.continuation.turns > 1) texts(append(line, 'span', 'cw-turn'), '对话轮次', ' ' + c.continuation.turns);
  const summary = append(head, 'p', 'cw-summary');
  if (!c.tool_trace.length) summary.textContent = '需要先补齐下面的输入才能计算';
  else texts(summary, c.tool_trace.length, ' 步可复现计算已执行', ' · ', c.missing_inputs.length ? '还缺部分输入，见下方' : '没有缺少的必需输入');
  if (c.xsHourUnknown) append(head, 'p', 'cw-hour-note', '出生时辰不详：本次按 12:00 占位计算，时柱、起运岁数和与时辰有关的观察都可能不同。');
  const why = append(head, 'p', 'cw-route');
  append(why, 'span', 'muted', '场景依据');
  c.routing_evidence.forEach(text => {
    const m = /^question mentions: (.+)$/.exec(text), part = append(why, 'span', 'cw-route-item');
    if (m) {part.append('问题里提到'); const word = append(part, 'q', null, m[1]); word.dataset.noI18n = '';}
    else part.textContent = CW_ROUTES[text] || text;
  });
  const badges = append(head, 'div', 'cw-badges');
  const checks = v.internal_checks || [];
  if (checks.length) {
    const passed = checks.filter(x => x.passed).length;
    const b = texts(append(badges, 'span', 'cw-chip' + (passed < checks.length ? ' is-warn' : '')), '内部检查', ' ' + passed + '/' + checks.length, ' ', '通过');
    tip(b, checks.map(x => (x.passed ? '✓ ' : '✗ ') + x.meaning).join('\n'));
  }
  if (c.xsHourUnknown) append(badges, 'span', 'cw-chip is-warn', '时辰不详：按 12:00 占位');
  const review = v.needs_human_review || c.xsHourUnknown;
  if (c.status !== 'needs_input') append(badges, 'span', 'cw-chip' + (review ? ' is-warn' : ''), review ? '需要人工复核' : '没有标记需复核');
  append(badges, 'span', 'cw-chip', '未经独立认证');
  append(badges, 'span', 'cw-chip', '服务器不保存本次资料');
  const tools = append(head, 'div', 'cw-tools');
  const copyBtn = append(tools, 'button', 'tiny-button', '复制咨询报告 Markdown'); copyBtn.type = 'button'; copyBtn.id = 'consult-copy-markdown';
  copyBtn.addEventListener('click', () => copyWithFeedback(copyBtn, c.markdown, {done: '已复制报告', failed: '复制失败，请使用旁边的下载功能', idle: '复制咨询报告 Markdown', reset: 0}));
  const exportBtn = withIcon(append(tools, 'button', 'tiny-button', '导出咨询报告 Markdown'), 'download'); exportBtn.type = 'button'; exportBtn.id = 'consult-export-markdown';
  exportBtn.addEventListener('click', () => downloadText(c.markdown, 'xuanshu-consultation.md', 'text/markdown;charset=utf-8'));

  if (c.missing_inputs.length) {
    append(result, 'h4', 'subheading', '需要补充');
    const missing = append(result, 'div', 'cw-missing'); missing.id = 'consult-missing';
    const openAdvanced = () => {consultAdvancedOpen = true; const d = $('#consult-advanced'); if (d) d.open = true;};
    const page = (name, label) => () => cwOpenPage(name, label);
    const fixes = {
      birth: ['勾选使用出生资料', () => {const box = $('#consult-use-birth'); box.checked = true; consultDraft.useBirth = true; box.focus();}],
      lunar_year: ['填写农历年', () => $('#consult-year').focus()],
      candidate_times: ['填写候选时刻', () => {openAdvanced(); $('#consult-candidates').focus();}],
      partner: ['填写第二人出生时间', () => {openAdvanced(); const box = $('#consult-use-partner'); box.checked = true; consultDraft.usePartner = true; $('#consult-partner-date').focus();}],
      dayun_direction_override: ['在出生资料里选性别', () => focusBirthField('gender')],
      matrix: ['去方案决策页填写', page('decision', '方案决策')],
      alternative_birth: ['去规则差异对照页', page('rule-matrix', '规则差异对照')],
    };
    const FIELDS = {birth: '出生资料', partner: '第二人出生资料', lunar_year: '农历年', candidate_times: '候选时刻', matrix: '方案与评分', alternative_birth: '第二套出生时基', dayun_direction_override: '大运顺逆'};
    c.missing_inputs.forEach(x => {
      const card = append(missing, 'div', 'cw-need'); card.id = 'consult-need-' + x.field;
      const top = append(card, 'div', 'cw-need-head');
      append(top, 'b', null, FIELDS[x.field] || x.field);
      append(top, 'code', null, x.field);
      append(card, 'p', null, x.reason);
      const fix = fixes[x.field];
      if (fix) {const go = append(card, 'button', 'tiny-button', fix[0]); go.type = 'button'; go.addEventListener('click', fix[1]);}
    });
  }

  const given = c.observations.filter(o => o.tool === 'user_input');
  if (given.length) {
    append(result, 'h4', 'subheading', '你提供的现实条件');
    const box = append(result, 'section', 'cw-given'); box.id = 'consult-given';
    const list = append(box, 'ul', 'cw-given-list');
    given.forEach(o => append(list, 'li', null, o.text));
    append(box, 'p', 'field-help', given[0].limit);
  }

  if (c.tool_trace.length) {
    append(result, 'h4', 'subheading', '执行轨迹与可核验观察');
    const steps = append(result, 'ol', 'cw-steps'); steps.id = 'consult-steps';
    const samePage = consultRunKey !== null && current && consultRunKey === JSON.stringify(currentInput);
    c.tool_trace.forEach(step => {
      const li = append(steps, 'li', 'cw-step'); li.id = 'consult-step-' + step.step;
      append(li, 'span', 'cw-step-no', String(step.step));
      const body = append(li, 'div', 'cw-step-body');
      const top = append(body, 'div', 'cw-step-head');
      texts(append(top, 'b'), ...cwToolName(step.tool));
      append(top, 'code', null, step.tool);
      const tab = (CW_TOOLS[step.tool] || [])[1];
      if (tab && samePage) {
        const name = (CW_TOOLS[step.tool] || [])[0];
        const open = append(top, 'button', 'tiny-button', '打开这一页'); open.type = 'button';
        open.setAttribute('aria-label', '打开' + name);
        open.addEventListener('click', () => {
          const year = c.tool_results.annual_transformations && c.tool_results.annual_transformations.lunar_year;
          // The year page opens on the year the consultation read.
          if (tab === 'annual' && year && (!annualResult || annualResult.lunar_year !== year)) {annualDraft = year; annualResult = null; autoOpened.delete('annual');}
          cwOpenPage(tab, name);
        });
      }
      append(body, 'p', 'cw-step-purpose', step.purpose);
      const obs = c.observations.filter(o => o.tool === step.tool);
      const fact = cwToolFact(step.tool, c.tool_results[step.tool], obs.length, c.xsHourUnknown);
      if (fact) {const line = append(body, 'p', 'cw-step-fact'); fact.forEach(x => line.append(x instanceof Node ? x : String(x)));}
      if ((step.field_paths || []).length) {
        const fields = append(body, 'p', 'cw-fields');
        append(fields, 'span', null, '读取字段');
        step.field_paths.forEach(path => append(fields, 'code', null, path));
      }
      if (obs.length) {const list = append(body, 'ul', 'cw-obs'); obs.forEach(o => cwObservation(list, o));}
    });
    const traced = new Set(c.tool_trace.map(x => x.tool));
    const rest = c.observations.filter(o => o.tool !== 'user_input' && !traced.has(o.tool));
    if (rest.length) {const list = append(result, 'ul', 'cw-obs'); rest.forEach(o => cwObservation(list, o));}
  }

  // A question opening with 那, 然后, 再看 and the like carries on with this topic; the birth input is sent again each time.
  const cur = c.continuation;
  if (cur && c.status !== 'needs_input') {
    const next = append(result, 'section', 'cw-next'); next.id = 'consult-next';
    append(next, 'h4', 'subheading', '继续追问');
    const carrying = !!consultCursor, year = cur.intent === 'career' && cur.lunar_year;
    const p = append(next, 'p');
    if (carrying) {
      // The cue words stay as typed: the server recognises them in either script.
      p.append('以「那」「然后」「再看」等开头续问时，沿用本次的场景：');
      append(p, 'b', null, CW_INTENTS[cur.intent] || cur.intent);
      if (year) texts(p, '；农历年', ' ' + year);
    } else p.textContent = '下一问按新话题识别，不沿用本次场景。';
    append(next, 'p', 'field-help', '出生资料每次都要重新勾选，服务器不保存；关键词明确时按新问题重新识别场景。');
    const row = append(next, 'div', 'cw-next-row');
    if (carrying && year && year < 2099) {
      // The question itself stays in Chinese: the follow-up cue 那 is what carries the topic on. A filled 农历年 field
      // would override the year in the question, so it moves on with it.
      const text = `那${year + 1}年呢？`;
      const b = append(row, 'button', 'tiny-button'); b.type = 'button'; b.id = 'consult-next-year';
      const words = append(b, 'span', null, text); words.dataset.noI18n = '';
      tip(b, '用同一场景续问下一年');
      b.addEventListener('click', () => {
        const q = $('#consult-question'), y = $('#consult-year');
        q.value = text; consultDraft.question = text;
        if (y && y.value.trim()) {y.value = String(year + 1); consultDraft.lunarYear = y.value;}
        q.focus();
      });
    }
    const fresh = append(row, 'button', 'tiny-button', carrying ? '换个话题（不沿用本次场景）' : '下一问按新话题识别'); fresh.type = 'button'; fresh.id = 'consult-fresh';
    fresh.disabled = !carrying; fresh.dataset.focusFallback = 'consult-question';
    // A scenario picked by hand would still win over the question's words, so it goes back to automatic as well.
    fresh.addEventListener('click', () => {consultCursor = null; consultDraft.intent = 'auto'; render(); $('#consult-question').focus(); announce('下一问按新话题识别');});
  }
  c.limitations.forEach(x => note(result, x));
}
// A link from the consultation to another page: the page opens, says so, and takes the focus.
function cwOpenPage(tab, name) {
  activateTab(tabs.find(t => t.dataset.tab === tab));
  result.focus({preventScroll: true});
  announce('已打开' + name);
}

// The data behind every tool, as a browser: one card per tool that has a result, each a collapsible tree that fills
// in as it opens, with a filter over keys and values, the path of every field, and copy or download per card.
// The order of the data page's cards; a section not listed here (a new tool's) follows them. Labels come from the
// tools' registrations (exportLabel).
const JV_ORDER = ['chart', 'consultation', 'qimen', 'qimen_reference_audit', 'ziwei_professional', 'ziwei_horoscope', 'annual', 'bazi_dayun',
  'calendar', 'lunar_inverse', 'day_officers', 'date_scan', 'annual_timeline', 'pair', 'ziwei_pair', 'group_relations', 'decision_matrix',
  'time_audit', 'birth_window', 'rule_matrix', 'birth_boundaries', 'quality_audit', 'pillar_search', 'chart_import_check', 'report'];
const JV_LIMIT = 400;  // matches drawn at most while filtering, across all cards
let jsonFilter = '', jsonView = 'tree', jsonDrawnStale = false;
const jvBytes = value => new Blob([JSON.stringify(value, null, 2)]).size;
const jvSize = bytes => bytes < 1024 ? bytes + ' B' : (bytes / 1024).toFixed(bytes < 10240 ? 1 : 0) + ' KB';
const jvPath = (path, key, array) => array ? path + '[' + key + ']' : /^[A-Za-z_$][\w$]*$/.test(key) ? path + '.' + key : path + '[' + JSON.stringify(key) + ']';
// Copy, or where the browser refuses, show the text selected below the button for Ctrl+C; either way it is announced
// and the label returns after a moment.
function jvCopy(button, text, idle) {
  return copyWithFeedback(button, text, {idle, select: () => {
    const pre = elt('pre', 'jv-copy-fallback', text()); button.after(pre);
    setTimeout(() => pre.remove(), 15000);
    return pre;
  }});
}
// Paths whose key or value contains the query. found.total counts every match; only as many as the shared budget
// allows (JV_LIMIT across all cards) are kept to draw, and found.cut says some were left out.
function jvMatches(value, path, query, found) {
  if (!(value && typeof value === 'object')) return;
  const array = Array.isArray(value);
  (array ? value.map((v, i) => [String(i), v]) : Object.entries(value)).forEach(([k, v]) => {
    const p = jvPath(path, k, array);
    const byKey = !array && k.toLowerCase().includes(query);
    const byValue = !byKey && !(v && typeof v === 'object') && String(v).toLowerCase().includes(query);
    if (byKey || byValue) {
      found.total++;
      if (found.budget.left > 0) {found.budget.left--; found.hits.push(p); if (byValue) found.leaves.push(p);}
      else found.cut = true;
    }
    jvMatches(v, p, query, found);
  });
}
// While filtering, `keep` holds every path to draw: the matches and the paths above them, the latter also entered
// with a trailing \u0000 to mark them open. Below a matched object that is not above another match, all is drawn;
// a path entered with a trailing \u0001 holds a matched value, and all its fields are drawn for context.
const jvKeep = (keep, hits, path) => keep && hits.has(path) && !keep.has(path + '\u0000') ? null : keep;
function jvNode(parent, key, value, path, depth, keep, hits) {
  const object = value !== null && typeof value === 'object';
  if (!object) {
    const row = append(parent, 'div', 'jv-leaf' + (hits && hits.has(path) ? ' is-match' : '')); tip(row, path);
    if (key !== null) {append(row, 'span', 'jv-key', key); row.append(': ');}
    const type = value === null ? 'null' : typeof value;
    append(row, 'span', 'jv-' + type, type === 'string' ? JSON.stringify(value) : String(value));
    return;
  }
  const array = Array.isArray(value), entries = array ? value.map((v, i) => [String(i), v]) : Object.entries(value);
  const node = append(parent, 'details', 'jv-node' + (hits && hits.has(path) ? ' is-match' : ''));
  node.id = 'jv-' + path.replace(/\s/g, '_');
  const summary = append(node, 'summary'); tip(summary, path);
  if (key !== null) append(summary, 'span', 'jv-key', key);
  append(summary, 'span', 'jv-count', array ? '[' + entries.length + ']' : '{' + entries.length + '}');
  // A short list of plain values is previewed on the closed line.
  if (array && entries.length && entries.length <= 12 && entries.every(([, v]) => v === null || typeof v !== 'object'))
    append(summary, 'span', 'jv-preview', entries.map(([, v]) => typeof v === 'string' ? v : String(v)).join(', '));
  const fill = () => {
    if (node.dataset.filled) return;
    node.dataset.filled = '1';
    const box = append(node, 'div', 'jv-children');
    const whole = keep && keep.has(path + '\u0001');
    entries.forEach(([k, v]) => {
      const p = jvPath(path, k, array);
      if (!keep || whole || keep.has(p)) jvNode(box, k, v, p, depth + 1, keep && keep.has(p) ? jvKeep(keep, hits, p) : null, hits);
    });
    if (!box.childNodes.length) append(box, 'div', 'jv-leaf muted', array ? '[]' : '{}');
  };
  if (keep ? keep.has(path) && keep.has(path + '\u0000') : depth < 1) {node.open = true; fill();}
  node.addEventListener('toggle', () => {if (node.open) fill();});
}
function renderJson() {
  title(result, '结构化 JSON 数据', '当前命盘与各工具最近一次结果 · 只在本机 · 复制或下载才离开页面');
  // Stale for any reason the export button knows (edited birth data, a scan or import check of an earlier chart).
  const data = jsonData(), birthStale = !!current && JSON.stringify(readInput()) !== JSON.stringify(currentInput);
  const stale = birthStale || $('#download-json').disabled;
  jsonDrawnStale = stale;
  const rank = k => JV_ORDER.includes(k) ? JV_ORDER.indexOf(k) : JV_ORDER.length;
  const sections = Object.entries(data).filter(([k, v]) => k !== 'birth_hour_unknown' && v !== null && v !== undefined)
    .sort(([a], [b]) => rank(a) - rank(b));
  const head = append(result, 'div', 'jv-head');
  const facts = append(head, 'p', 'jv-facts');
  texts(facts, sections.length === 1 ? '1 个工具有结果' : sections.length + ' 个工具有结果', ' · ', '共', ' ' + jvSize(jvBytes(data)));
  if (data.birth_hour_unknown) texts(facts, ' · ', '时辰不详');
  const tools = append(head, 'div', 'jv-tools');
  const copyAll = append(tools, 'button', 'tiny-button', '复制全部 JSON'); copyAll.type = 'button'; copyAll.id = 'json-copy';
  copyAll.addEventListener('click', () => jvCopy(copyAll, () => JSON.stringify(jsonData(), null, 2), '复制全部 JSON'));
  const saveAll = withIcon(append(tools, 'button', 'tiny-button', '下载全部 JSON'), 'download'); saveAll.type = 'button'; saveAll.id = 'json-download';
  saveAll.disabled = !current || stale;
  saveAll.addEventListener('click', () => $('#download-json').click());
  const views = append(tools, 'div', 'jv-views'); views.setAttribute('role', 'group'); views.setAttribute('aria-label', '显示方式');
  [['tree', '树状'], ['raw', '原始文本']].forEach(([key, label]) => {
    const b = append(views, 'button', 'tiny-button' + (jsonView === key ? ' is-active' : ''), label); b.type = 'button'; b.id = 'json-view-' + key;
    b.setAttribute('aria-pressed', String(jsonView === key));
    b.addEventListener('click', () => {jsonView = key; render();});
  });
  append(result, 'p', 'field-help', 'JSON 含出生日期和时间，以及用过的工具里填写的内容：咨询问题与现实条件、其他人的称呼与出生资料等，复制或下载后由你保管；备注不在其中。下载与命盘工作台右上角的「导出 JSON」相同，资料过期时不能下载。');
  if (birthStale) append(result, 'p', 'inline-msg', '出生资料已修改：下面仍是上一张命盘的数据。');
  else if (stale) append(result, 'p', 'inline-msg', '有结果属于上一张命盘（见上方提示）：重新运行后才能下载。');
  if (jsonView === 'raw') {append(result, 'pre', 'json-code', JSON.stringify(data, null, 2)).id = 'json-raw'; return;}
  if (!sections.length) {append(result, 'p', 'info-inline', '还没有任何结果：生成命盘或使用任一工具后，数据会出现在这里。'); return;}
  const row = append(result, 'div', 'inline-control jv-filter-row');
  const filter = createInput('筛选字段名或数值', 'search', jsonFilter, row); filter.id = 'json-filter'; filter.maxLength = 80;
  filter.setAttribute('aria-describedby', 'json-filter-count');
  const count = append(row, 'span', 'jv-filter-count'); count.id = 'json-filter-count'; count.setAttribute('role', 'status');
  const expand = elt('button', 'tiny-button', '全部收起'); expand.type = 'button'; expand.id = 'json-collapse';
  views.before(expand);
  const list = append(result, 'div', 'jv-list'); list.id = 'json-sections';
  const draw = () => {
    list.replaceChildren(); count.replaceChildren();
    const query = jsonFilter.trim().toLowerCase(), budget = {left: JV_LIMIT};
    let total = 0, shown = 0, cut = false;
    sections.forEach(([key, value]) => {
      let keep = null, hits = null;
      if (query) {
        const found = {hits: [], leaves: [], total: 0, cut: false, budget};
        jvMatches(value, key, query, found);
        total += found.total; cut = cut || found.cut;
        // A card found only by its name is shown whole; one with matches inside shows just those.
        const named = !found.total && (key.toLowerCase().includes(query) || exportLabel(key).toLowerCase().includes(query));
        if (named) total += 1;
        else if (!found.hits.length) return;
        if (!named) {
          hits = new Set(found.hits); keep = new Set();
          found.hits.forEach(p => {
            const parts = p.match(/^[^.[]+|\.[^.[]+|\[[^\]]*\]/g) || [p];
            let acc = '';
            parts.forEach((part, i) => {acc += part; keep.add(acc); if (i < parts.length - 1) keep.add(acc + '\u0000');});
          });
          found.leaves.forEach(p => keep.add(p.slice(0, p.length - p.match(/(\.[^.[]+|\[[^\]]*\])$/)[0].length) + '\u0001'));
        }
      }
      shown++;
      const card = append(list, 'section', 'jv-card'); card.id = 'json-section-' + key;
      const top = append(card, 'div', 'jv-card-head');
      const name = append(top, 'div', 'jv-name');
      append(name, 'b', null, exportLabel(key));
      append(name, 'code', null, key);
      const fields = value && typeof value === 'object' ? (Array.isArray(value) ? value.length : Object.keys(value).length) : 1;
      // The size is that of the file the card downloads ({key: value}).
      texts(append(name, 'small', 'jv-meta'), fields === 1 ? '1 个字段' : fields + ' 个字段', ' · ', jvSize(jvBytes({[key]: value})));
      const actions = append(top, 'div', 'jv-actions');
      const copy = append(actions, 'button', 'tiny-button', '复制本节'); copy.type = 'button';
      // Source text, so the label follows a later language switch.
      copy.setAttribute('aria-label', '复制本节 ' + (exportLabel(key)));
      copy.addEventListener('click', () => jvCopy(copy, () => JSON.stringify({[key]: value}, null, 2), '复制本节'));
      const save = withIcon(append(actions, 'button', 'tiny-button', '下载本节'), 'download'); save.type = 'button';
      save.setAttribute('aria-label', '下载本节 ' + (exportLabel(key)));
      save.disabled = stale;
      save.addEventListener('click', () => {
        if ($('#download-json').disabled) {render(); return;}
        downloadJSON({[key]: value}, 'xuanshu-' + key.replace(/_/g, '-') + '.json');
      });
      const tree = append(card, 'div', 'jv-tree'); tree.dataset.noI18n = '';  // keys and values are data, not interface text
      if (value === null || typeof value !== 'object') jvNode(tree, null, value, key, 0, null, hits);
      else {
        const array = Array.isArray(value), whole = keep && keep.has(key + '\u0001');
        (array ? value.map((v, i) => [String(i), v]) : Object.entries(value)).forEach(([k, v]) => {
          const p = jvPath(key, k, array);
          if (!keep || whole || keep.has(p)) jvNode(tree, k, v, p, 1, keep && keep.has(p) ? jvKeep(keep, hits, p) : null, hits);
        });
      }
    });
    if (query) {
      if (!shown) texts(count, '没有匹配的字段或数值');
      else if (cut) texts(count, '共', ' ' + total, ' 处匹配', ' · ', '只显示前', ' ' + JV_LIMIT, ' 处');
      else texts(count, total === 1 ? '1 处匹配' : total + ' 处匹配');
    }
  };
  let timer = null;
  // The text is kept at once (a redraw meanwhile must not drop it); the tree follows after a pause in typing.
  filter.addEventListener('input', () => {jsonFilter = filter.value; clearTimeout(timer); timer = setTimeout(draw, 200);});
  expand.addEventListener('click', () => list.querySelectorAll('details[open]').forEach(d => {d.open = false;}));
  draw();
}
// A long page lists its sections under its title; a click scrolls to the section and moves the focus to its heading.
// Pages with their own section navigation (the Agent page, the deep review's evidence groups) and short pages go without.
registerFeature('consult', {
  pages: {consult: renderConsultation},
  // A run still out belongs to the chart before, as does where the conversation had got to (its cursor, sent as the
  // next run's continuation). Leave to use the birth data, the second person and the real-world facts are about one
  // person: another person starts without them; the question and the scenario stay. What was filled in before the
  // first chart is kept for that chart.
  reset(previous) {
    consultTicket++; consultPending = false; consultResult = null; consultCursor = null; consultRunKey = null;
    if (previous && !samePerson(previous, currentInput)) consultDraft = {...consultDraft, useBirth: false, usePartner: false, partnerDate: '', facts: ''};
  },
  exports: {consultation: ['AI 咨询工作流', () => consultResult]},
});
registerFeature('integration', {pages: {integration: renderIntegration}, chartPages: {json: renderJson}});
