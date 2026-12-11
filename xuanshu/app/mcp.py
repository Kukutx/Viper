"""MCP JSON-RPC core shared by stdio and stateless Streamable HTTP.

Supports the 2026-07-28 stateless request-metadata dialect and older
2025 initialize-handshake revisions. No server-initiated SSE or sessions.
"""
from __future__ import annotations

import json
import logging
import re
from datetime import date
from typing import Any

from pydantic import ValidationError

from . import __version__
from .asset_paths import resource_root
from .astronomy import chinese_lunar_date
from .engines import PALACE_NAMES
from .mcp_skill_import import get_importable_skill, get_skill_resource, list_importable_skills
from .tools import BY_NAME, REGISTRY, solar_terms_of

PROTOCOL = '2025-11-25'  # legacy initialization fallback
MODERN_PROTOCOL = '2026-07-28'
SUPPORTED_PROTOCOLS = {'2025-03-26', '2025-06-18', '2025-11-25', MODERN_PROTOCOL}
ROOT = resource_root()

TOOL_DEFS = [{'name': tool.name, 'title': tool.title, 'description': tool.description, 'inputSchema': tool.schema()}
             for tool in REGISTRY]
# Every tool computes from its arguments alone: nothing is written or sent anywhere and the same call returns the
# same result, so a client may let an agent run them without asking each time.
for _tool in TOOL_DEFS:
    _tool['annotations'] = {'title': _tool['title'], 'readOnlyHint': True, 'destructiveHint': False,
                            'idempotentHint': True, 'openWorldHint': False}
TOOLS = {item['name']: item for item in TOOL_DEFS}
RESOURCE_TEXT = {
    'astro://rules/consultation': 'docs/rules/consultation.md',
    'astro://rules/evidence': 'docs/rules/evidence.md',
    'astro://rules/qimen': 'docs/rules/qimen.md',
    'astro://rules/oauth': 'docs/rules/oauth.md',
    'astro://rules/bazi': 'docs/rules/bazi.md',
    'astro://rules/ziwei': 'docs/rules/ziwei.md',
    'astro://rules/privacy': 'docs/rules/privacy.md',
    'astro://rules/solar-time': 'docs/rules/solar-time.md',
    'astro://rules/limitations': 'docs/rules/limitations.md',
    'astro://rules/lunar-inverse': 'docs/rules/lunar-inverse.md',
    'astro://rules/birth-window': 'docs/rules/birth-window.md',
    'astro://rules/quality': 'docs/rules/quality.md',
    'astro://rules/jianchu': 'docs/rules/jianchu.md',
    'astro://rules/timeline': 'docs/rules/timeline.md',
    'astro://rules/decision': 'docs/rules/decision.md',
    'astro://rules/dayun': 'docs/rules/dayun.md',
    'astro://rules/boundary-map': 'docs/rules/boundary-map.md',
    'astro://rules/glossary': 'docs/rules/glossary.md',
}
RESOURCES = [
    {'uri': uri, 'name': file.rsplit('/', 1)[-1].removesuffix('.md'), 'description': f'XuanShu rule reference: {uri}', 'mimeType': 'text/markdown'}
    for uri, file in RESOURCE_TEXT.items()
]
# The rule documents behind each tool. From 2025-06-18 a tool result links them as resource_link items, so an agent
# can read the rule a value came from without guessing which resource covers it.
TOOL_RULES = {tool.name: tool.rules for tool in REGISTRY if tool.rules}
RESOURCE_LINK_SINCE = '2025-06-18'


def rule_links(name: str) -> list[dict]:
    return [{'type': 'resource_link', 'uri': f'astro://rules/{doc}', 'name': doc, 'mimeType': 'text/markdown',
             'description': f'XuanShu rule reference for {name}'} for doc in TOOL_RULES.get(name, ())]


# Computed facts addressable as resources: a year's solar terms and one day's lunar date, both in China time.
RESOURCE_TEMPLATES = [
    {'uriTemplate': 'astro://solar-terms/{year}', 'name': 'solar-terms', 'title': '某年二十四节气',
     'description': 'China-time instants of the 24 solar terms in one Gregorian year (1901–2099), as solar_terms returns them.',
     'mimeType': 'application/json'},
    {'uriTemplate': 'astro://lunar/{date}', 'name': 'lunar-date', 'title': '某日农历',
     'description': 'Modern China lunar date of one Gregorian day (YYYY-MM-DD, 1901–2099), with the leap-month flag.',
     'mimeType': 'application/json'},
]


def read_template(uri: str) -> dict | None:
    """The contents of a templated resource, None when the URI matches no template, ValueError when out of range."""
    if match := re.fullmatch(r'astro://solar-terms/(\d{4})', uri):
        year = int(match.group(1))
        if not 1901 <= year <= 2099:
            raise ValueError('Solar-term years run from 1901 to 2099')
        data = solar_terms_of(year)
    elif match := re.fullmatch(r'astro://lunar/(\d{4}-\d{2}-\d{2})', uri):
        try:
            day = date.fromisoformat(match.group(1))
        except ValueError as exc:
            raise ValueError('astro://lunar/ takes a real Gregorian date as YYYY-MM-DD') from exc
        data = {'date': day.isoformat(), 'lunar': chinese_lunar_date(day)}
    else:
        return None
    return {'contents': [{'uri': uri, 'mimeType': 'application/json', 'text': json.dumps(data, ensure_ascii=False)}]}


# Suggestions for completion/complete: what each prompt's focus usually names, and the years a template accepts.
PROMPT_FOCUS = {
    'deep-evidence-review': PALACE_NAMES,
    'explain-ziwei': PALACE_NAMES,
    'explain-bazi': ('藏干', '十神', '纳音', '节气', '星运', '旬空', '神煞', '大运'),
    'explain-qimen': ('阴阳遁', '三元', '九宫', '八门', '九星', '八神', '值符', '值使'),
    'audit-solar-time': ('经度', '平太阳时', '真太阳时', '均时差', '夏令时'),
}
COMPLETION_LIMIT = 100  # the most values one completion result may carry


def complete(params: dict) -> dict:
    ref, argument = params.get('ref'), params.get('argument')
    if not isinstance(ref, dict) or not isinstance(argument, dict) or not isinstance(argument.get('name'), str) \
            or not isinstance(argument.get('value', ''), str):
        raise ValueError('completion/complete requires ref and argument {name, value}')
    typed = argument.get('value', '')
    if ref.get('type') == 'ref/prompt':
        if not isinstance(ref.get('name'), str) or not any(item['name'] == ref['name'] for item in PROMPTS):
            raise ValueError(f"Unknown prompt: {ref.get('name')}")
        options = PROMPT_FOCUS.get(ref['name'], ()) if argument['name'] == 'focus' else ()
        values = [v for v in options if v.startswith(typed)] or [v for v in options if typed in v]
    elif ref.get('type') == 'ref/resource':
        if not isinstance(ref.get('uri'), str) or ref['uri'] not in {t['uriTemplate'] for t in RESOURCE_TEMPLATES}:
            raise ValueError(f"Unknown resource template: {ref.get('uri')}")
        values = [str(y) for y in range(1901, 2100) if str(y).startswith(typed)] if argument['name'] == 'year' else []
    else:
        raise ValueError('ref.type must be ref/prompt or ref/resource')
    return {'completion': {'values': values[:COMPLETION_LIMIT], 'total': len(values), 'hasMore': len(values) > COMPLETION_LIMIT}}


PROMPTS: list[dict[str, Any]] = [
    {'name': 'deep-evidence-review', 'title': '有来源的结构推演与反证', 'description': 'Use computed BaZi and Zi Wei to trace each conclusion to rule and field evidence.', 'arguments': [{'name': 'focus', 'description': 'Selected palace or specific question', 'required': False}]},
    {'name':'explain-qimen', 'title':'奇门九宫结构解读', 'description':'Explain the specified rotating school labels without predicting outcomes.', 'arguments':[{'name':'focus','description':'Optional palace or rule','required':False}]},
    {'name': 'explain-bazi', 'title': '八字结构解释', 'description': 'Explain stems, branches, hidden stems and rules from a computed BaZi chart.', 'arguments': [{'name': 'focus', 'description': 'Optional focus, e.g. 藏干 / 节气', 'required': False}]},
    {'name': 'explain-ziwei', 'title': '紫微重点宫位说明', 'description': 'Use a computed palace and four-transformation data to describe traditional symbols.', 'arguments': [{'name': 'focus', 'description': 'Optional palace name or question', 'required': False}]},
    {'name': 'audit-solar-time', 'title': '经度与时制核对', 'description': 'Compare clock / mean / apparent solar time rules.', 'arguments': [{'name': 'focus', 'description': 'Longitude or time-sensitive concern', 'required': False}]},
    {'name': 'prepare-report', 'title': '编排计算报告', 'description': 'Build an auditable cultural dossier from computed tools.', 'arguments': [{'name': 'focus', 'description': 'Optional audit concern', 'required': False}]},
    {'name': 'audit-birth-window', 'title': '时刻误差采样', 'description': 'Sample plausible birth times around an uncertain minute.', 'arguments': [{'name': 'focus', 'description': 'Time uncertainty concern', 'required': False}]},
    {'name': 'convert-lunar', 'title': '农历日期反查', 'description': 'Convert a lunar date with an explicit leap-month option.', 'arguments': [{'name': 'focus', 'description': 'Lunar month/date to check', 'required': False}]},
    {'name': 'audit-quality', 'title': '排盘数据质量与日界核验', 'description': 'Review astronomical boundaries and HKO-published future lunar uncertainties.', 'arguments': [{'name': 'focus', 'description': 'Boundary concern, e.g. 2057 lunar leap date', 'required': False}]},
    {'name': 'explore-day-officers', 'title': '建除十二值日', 'description': 'Review twelve officer tags, solar term month rules and boundary flags.', 'arguments': [{'name': 'focus', 'description': 'Optional date selection focus', 'required': False}]},
    {'name': 'explore-annual-timeline', 'title': '连续农历年份的四化标签', 'description': 'Trace named lunar-year stem transformations on the same natal chart.', 'arguments': [{'name': 'focus', 'description': 'Optional palace or period of interest', 'required': False}]},
    {'name': 'compare-options', 'title': '透明决策方案对照', 'description': 'Compare factual options using explicit user criteria and ratings.', 'arguments': [{'name': 'focus', 'description': 'Optional decision question', 'required': False}]},
    {'name': 'explain-dayun', 'title': '大运干支排法', 'description': 'Verify direction, month pillar and adjacent jie without forecasts.', 'arguments': [{'name':'focus','description':'Optional school rule','required':False}]},
    {'name': 'audit-birth-boundaries', 'title': '生时误差临界时刻核查', 'description': 'Locate modeled switches across uncertain birth times.', 'arguments': [{'name':'focus','description':'Optional birth-time concern','required':False}]},
    {'name': 'compare-charts', 'title': '双人盘文化对照', 'description': 'Ask for two birth records and show only structural comparisons.', 'arguments': [{'name': 'focus', 'description': 'Optional comparison focus', 'required': False}]},
]


def inventory() -> dict[str, int]:
    """How many MCP tools, resources and prompts the server offers and how many Agent Skills ship in skills/, counted
    from the live registries. The one source of these numbers: /api/capabilities reports it, tests and smoke scripts
    compare against it, and tests/test_inventory.py pins it and checks every count the documents mention."""
    return {'mcp_tools': len(TOOL_DEFS), 'mcp_resources': len(RESOURCES), 'mcp_prompts': len(PROMPTS),
            'agent_skills': len(list((ROOT / 'skills').glob('*/SKILL.md')))}


def call_tool(name: str, args: dict) -> Any:
    tool = BY_NAME.get(name)
    if tool is None:
        raise ValueError(f'Unknown MCP tool: {name}')
    return tool.run(tool.model.model_validate(args))


def error_response(id_: Any, code: int, message: str, data: dict | None = None) -> dict:
    err = {'code': code, 'message': message}
    if data is not None:
        err['data'] = data
    return {'jsonrpc': '2.0', 'id': id_, 'error': err}


def unsupported_version(id_: Any, version: str | None) -> dict:
    return error_response(id_, -32022, 'Unsupported protocol version',
                          {'supported': sorted(SUPPORTED_PROTOCOLS, reverse=True), 'requested': version})


def _prompt_get(params: dict) -> dict:
    name = params.get('name')
    prompt = next((item for item in PROMPTS if item['name'] == name), None)
    if not prompt:
        raise ValueError(f'Unknown prompt: {name}')
    args = params.get('arguments', {})
    if not isinstance(args, dict):
        raise ValueError('Prompt arguments must be an object')
    focus = args.get('focus', '无特定方向')
    if not isinstance(focus, str) or len(focus) > 200:
        raise ValueError('focus must be text no longer than 200 characters')
    prompts = {
        'deep-evidence-review': '先调用 deep_evidence_review，选择关注宫位，逐条展示 observation、evidence.path、rule_ids、对应公开规则及 limit。对照八字立春年界与紫微农历年界，明示同源数据不算外部验证。可调用 structured_report(include_deep_evidence=true) 导出 Markdown。所有引用是方法参考，不要冒充权威逐盘验算或推断人生。',
        'explain-qimen': '先调用 qimen_hour_chart，只解释节气、阴阳遁、三元局数、九宫、八门、九星及八神的传统排布。说明本实现只涵盖时家拆补转盘配置，不含置闰或其他流派，不作现实吉凶预测。',
        'explain-bazi': '请先调用 bazi_chart 工具，用出生地当地时间核对四柱和节令，再解释藏干、纳音及十神的计算含义。',
        'explain-ziwei': '请先调用 ziwei_chart，必要时调用 palace_detail；区分生年四化和宫干飞化，注明流派及未实现的星曜。',
        'prepare-report': '这是问题驱动的执行流程。优先调用 consultation_execute 来执行真实的 Clarify/Compute/Verify 工作流（不要仅凭提示编造工具调用）；工具会返回 intent/status/missing_inputs/tool_trace/observations/continuation 与限制。若 status=needs_input 或 partial，先请用户确认所需输入；可用 continuation 跨次承接主题，但出生参数仍须重新提供。需要 LLM 表达时只据返回的证据分析，不得冒充执行器调用了语言模型。此前的指引仍适用：先明确用户实际问题、时间范围及必要出生输入，再判断是本命、年度职业、关系合盘、多候选择时、方案比较还是流派争议。先检查需要的出生数据质量；按需求选择 bazi_chart、ziwei_chart、deep_evidence_review、pair_comparison、annual_transformations、qimen_hour_chart、decision_matrix 等真实工具，不要每次全部调用。需要报告时调用 structured_report(include_deep_evidence=true)，有经度才启用 include_time_audit，完整保留 tool_trace、provenance、limitations。将计算事实、传统解释、用户提供的现实事实和推测分层陈述；检查流派差异与不完整紫微运限，不输出科学预测、无来源现实信息或虚构成功率。当前没有服务器长期记忆、真人账户及在线自主 Agent，不得假装已保存人生事件或完成真实联网核验。',
        'audit-birth-window': '请确认估计的出生时间、时区及误差分钟，再调用 birth_time_window，并明确指出这是离散采样、可能漏掉采样点之间的边界。',
        'convert-lunar': '请确认农历年月日及是否闰月，再调用 lunar_to_gregorian；不存在的闰月或农历三十日应明确报错。',
        'explore-day-officers': '先调用 day_officers，并明确选择的时区为北京时间、节令日可能存在日内变化。只讲建除十二值日的传统名称，不输出吉凶结论或宜忌保证。',
        'explore-annual-timeline': '先调用 annual_timeline 查看连续农历年四化映射，列出年份范围与关注宫位；四化次数不是命运概率或年份好坏。',
        'compare-options': '先让使用者定义方案、核验过的评价维度、权重和0至5评分，再调用 decision_matrix。解释评分主观性与剔除单一指标敏感性，不引用出生数据来决定现实结果。',
        'explain-dayun': '先确认出生信息和大运顺逆（性别未指定时要求显式方向），调用 bazi_dayun，核对本命月柱、十二节交接、三日一岁折算，清楚标明公历投影仅为近似，不能预测事件。',
        'audit-birth-boundaries': '先调用 birth_boundary_map 按模型边界分段，说明1秒定位精度仅是算法数值，不等于实际出生时刻已知；对每段比较八字和部分紫微，禁止作命运预测。',
        'compare-charts': '请先分别确认两个人的出生资料，再调用 pair_comparison（八字四柱）和 ziwei_pair_overlay（紫微宫位叠盘），只呈现结构对照和传统关系标签，不给匹配分数。',
        'audit-solar-time': '先确认出生时区及出生地经度，再调用 time_basis_audit 比较三种时制的有效时间与四柱/命宫差异。',
        'audit-quality': '先核对出生信息、时区及流派配置，再调用 chart_quality_audit；如位于香港天文台发布的远期不确定新月区间，必须披露差异，禁止未经证实地调整日期。',
    }
    body = prompts[prompt['name']] + f'\n关注点：{focus}\n严格区分算法结果、传统象征和未经证实的推断；不预测现实人生结果。'
    return {'description': prompt['description'], 'messages': [{'role': 'user', 'content': {'type': 'text', 'text': body}}]}


def process_rpc(payload: Any, protocol: str | None = None) -> dict | None:
    """protocol is the version the transport knows (the HTTP header, or what stdio negotiated); a version in the
    request's own metadata takes precedence. An unexpected failure answers -32603 under the request's own id, so
    the client can match it; the details go to the server log only."""
    try:
        return _dispatch(payload, protocol)
    except Exception:
        logging.getLogger(__name__).exception('MCP request failed')
        id_ = payload.get('id') if isinstance(payload, dict) else None
        if isinstance(id_, bool) or not isinstance(id_, (str, int)):
            id_ = None
        return error_response(id_, -32603, 'Internal error')


def _dispatch(payload: Any, protocol: str | None) -> dict | None:
    if not isinstance(payload, dict) or payload.get('jsonrpc') != '2.0' or not isinstance(payload.get('method'), str):
        return error_response(payload.get('id') if isinstance(payload, dict) else None, -32600, 'Invalid JSON-RPC request')
    method, id_ = payload['method'], payload.get('id')
    if 'id' in payload and (isinstance(id_, bool) or not isinstance(id_, (str, int))):
        return error_response(None, -32600, 'Invalid JSON-RPC id')
    raw_params = payload.get('params')
    if raw_params is not None and not isinstance(raw_params, dict):
        return error_response(id_, -32602, 'params must be an object')
    raw_params = raw_params or {}
    meta = raw_params.get('_meta')
    if meta is not None and not isinstance(meta, dict):
        return error_response(id_, -32602, 'params._meta must be an object')
    declared_version = meta.get('io.modelcontextprotocol/protocolVersion') if meta else None
    if declared_version is not None and not isinstance(declared_version, str):
        return error_response(id_, -32602, 'protocolVersion must be a string')
    if declared_version is not None and declared_version not in SUPPORTED_PROTOCOLS:
        return unsupported_version(id_, declared_version)
    modern = declared_version == MODERN_PROTOCOL
    version = declared_version or (protocol if protocol in SUPPORTED_PROTOCOLS else None)
    if modern and (not isinstance(meta, dict) or not isinstance(meta.get('io.modelcontextprotocol/clientCapabilities'), dict)):
        return error_response(id_, -32602, '2026-07-28 requests require object clientCapabilities in params._meta')
    if 'id' not in payload:
        return None  # notifications are one-way
    params = raw_params
    if modern and method in ('initialize', 'ping', 'resources/subscribe', 'resources/unsubscribe'):
        return error_response(id_, -32601, f'Method retired in {MODERN_PROTOCOL}: {method}')
    result: dict[str, Any] | None
    if method == 'server/discover':
        result = {
            'supportedVersions': sorted(SUPPORTED_PROTOCOLS, reverse=True),
            'capabilities': {'tools': {}, 'resources': {}, 'prompts': {}, 'completions': {}, 'extensions': {'io.modelcontextprotocol/skills': {}}},
            'instructions': 'Deterministic cultural calculations; Zi Wei is partial and all prediction claims are unverified.',
            'ttlMs': 300000, 'cacheScope': 'public',
        }
    elif method == 'initialize':
        desired = params.get('protocolVersion')
        if desired is not None and not isinstance(desired, str):
            return error_response(id_, -32602, 'initialize.protocolVersion must be a string')
        negotiated = desired if desired in SUPPORTED_PROTOCOLS - {MODERN_PROTOCOL} else PROTOCOL
        result = {
            'protocolVersion': negotiated,
            'capabilities': {'tools': {'listChanged': False}, 'resources': {'subscribe': False, 'listChanged': False}, 'prompts': {'listChanged': False}, 'completions': {}, 'extensions': {'io.modelcontextprotocol/skills': {}}},
            'serverInfo': {'name': 'xuanshu', 'version': __version__},
            'instructions': 'Traditional calendar algorithms and symbolic labels; Zi Wei is partial and school-specific. No scientifically verified fortune predictions.',
        }
    elif method == 'ping':
        result = {}
    elif method == 'tools/list':
        result = {'tools': TOOL_DEFS}
        if modern:
            result.update({'ttlMs': 300000, 'cacheScope': 'public'})
    elif method == 'resources/list':
        result = {'resources': RESOURCES}
        if modern:
            result.update({'ttlMs': 300000, 'cacheScope': 'public'})
    elif method == 'resources/templates/list':
        result = {'resourceTemplates': RESOURCE_TEMPLATES}
        if modern:
            result.update({'ttlMs': 300000, 'cacheScope': 'public'})
    elif method == 'skills/list':
        try:
            cursor = params.get('cursor')
            if cursor is not None and not isinstance(cursor, str):
                raise ValueError('skills/list cursor must be a string')
            result = list_importable_skills(cursor)
        except ValueError as exc:
            return error_response(id_, -32602, str(exc))
    elif method == 'skills/get':
        try:
            if not isinstance(params.get('uri'), str):
                raise ValueError('skills/get uri must be a string')
            result = get_importable_skill(params['uri'])
        except ValueError as exc:
            return error_response(id_, -32602, str(exc))
    elif method == 'resources/read':
        uri = params.get('uri')
        if not isinstance(uri, str):
            return error_response(id_, -32602, 'Unknown resource URI')
        if uri in RESOURCE_TEXT:
            result = {'contents': [{'uri': uri, 'mimeType': 'text/markdown', 'text': (ROOT / RESOURCE_TEXT[uri]).read_text(encoding='utf-8')}]}
        else:
            try:
                result = read_template(uri)
            except ValueError as exc:
                return error_response(id_, -32602, str(exc))
            if result is None:
                result = get_skill_resource(uri)
            if result is None:
                return error_response(id_, -32602, 'Unknown resource URI')
        if modern:
            result.update({'ttlMs': 300000, 'cacheScope': 'public'})
    elif method == 'prompts/list':
        result = {'prompts': PROMPTS}
        if modern:
            result.update({'ttlMs': 300000, 'cacheScope': 'public'})
    elif method == 'completion/complete':
        try:
            result = complete(params)
        except ValueError as exc:
            return error_response(id_, -32602, str(exc))
    elif method == 'prompts/get':
        try:
            result = _prompt_get(params)
        except ValueError as exc:
            return error_response(id_, -32602, str(exc))
    elif method == 'tools/call':
        name, args = params.get('name'), params.get('arguments', {})
        if not isinstance(name, str) or not isinstance(args, dict):
            return error_response(id_, -32602, 'tools/call requires name and object arguments')
        if name not in TOOLS:
            return error_response(id_, -32602, f'Unknown tool: {name}')
        try:
            data = call_tool(name, args)
            links = rule_links(name) if version and version >= RESOURCE_LINK_SINCE else []
            result = {
                'content': [{'type': 'text', 'text': json.dumps(data, ensure_ascii=False)}, *links],
                'structuredContent': data,
                'isError': False,
            }
        except ValidationError as exc:
            # One line per bad field, so an agent can correct exactly those arguments and call again.
            fields = [{'path': '.'.join(str(part) for part in item['loc']),
                       'message': item['msg'].removeprefix('Value error, '), 'type': item['type']}
                      for item in exc.errors(include_url=False)]
            text = 'Invalid arguments: ' + '; '.join(f"{f['path'] or '(arguments)'}: {f['message']}" for f in fields)
            result = {'content': [{'type': 'text', 'text': text}], 'isError': True,
                      'structuredContent': {'error': {'code': 'invalid_arguments', 'message': text, 'fields': fields}}}
        except ValueError as exc:
            result = {'content': [{'type': 'text', 'text': str(exc)}], 'isError': True,
                      'structuredContent': {'error': {'code': 'calculation_refused', 'message': str(exc)}}}
    else:
        return error_response(id_, -32601, f'Method not found: {method}')
    if modern:
        result = {'resultType': 'complete', **result, '_meta': {
            'io.modelcontextprotocol/serverInfo': {'name': 'xuanshu', 'version': __version__}}}
    return {'jsonrpc': '2.0', 'id': id_, 'result': result}
