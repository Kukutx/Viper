"""The tool registry: every calculation offered as an MCP tool, with its REST route and the other places it is listed.

One entry per tool, in the order of MCP ``tools/list``. ``mcp`` builds the tool list and ``tools/call`` from it,
``main`` registers each REST route with one handler and one exception mapping, and ``chat`` takes from it which
panel specialists may call a tool and which argument of a tool holds another person's birth data.
"""
from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

from pydantic import BaseModel, ConfigDict, Field

from .advanced import BirthBoundaryRequest, DayunRequest, birth_boundary_map, dayun_sequence
from .almanac import DailyAlmanacRequest, daily_almanac
from .analysis import symbolic_reading
from .astronomy import get_solar_terms
from .chart_audit import QimenAuditRequest, qimen_reference_audit
from .chart_import import ChartImportRequest, chart_import_check
from .consultation import ConsultationRequest, execute_consultation
from .date_selection import DateScanRequest, date_candidate_scan
from .engines import BirthInput, calculate_bazi, calculate_ziwei, combined_chart
from .evidence import DeepReviewRequest, deep_evidence_review
from .extended import BirthWindowRequest, LunarToGregorianRequest, birth_window, lunar_to_gregorian
from .features import (
    AnnualRequest,
    CalendarRequest,
    PairComparisonInput,
    PairInput,
    PalaceRequest,
    RuleComparisonRequest,
    TimeAuditRequest,
    annual_transformations,
    calendar_days,
    compare_charts,
    palace_detail,
    rule_comparison,
    time_audit,
)
from .group import GroupRequest, group_relations
from .life_path import LifePathRequest, life_path_review
from .pillar_search import PillarSearchRequest, pillars_to_dates
from .professional_ziwei import ProfessionalZiweiRequest, professional_ziwei_chart
from .qimen import QimenRequest, qimen_chart
from .quality import QualityAuditRequest, calculation_quality_audit
from .report import ReportRequest, structured_report
from .rule_matrix import RuleMatrixRequest, rule_matrix
from .workflows import DayOfficerRequest, DecisionMatrixRequest, TimelineRequest, annual_timeline, day_officer_calendar, decision_matrix
from .ziwei_horoscope import ZiweiHoroscopeRequest, ziwei_horoscope
from .ziwei_pair import ziwei_pair_overlay


class SolarTermsArgs(BaseModel):
    model_config = ConfigDict(extra='forbid', strict=True)
    year: int = Field(ge=1901, le=2099)


def solar_terms_of(year: int) -> dict:
    """The 24 solar terms of a Gregorian year (China time), as /api/solar-terms/{year} and the solar_terms tool give them."""
    return {'year': year, 'timezone': 'Asia/Shanghai', 'terms': get_solar_terms(year)}


def solar_terms_table(args: SolarTermsArgs) -> dict:
    return solar_terms_of(args.year)


@dataclass(frozen=True)
class Tool:
    name: str                          # MCP tool name
    title: str
    description: str
    model: type[BaseModel]             # validates the arguments (REST body, MCP arguments)
    run: Callable[[Any], Any]          # the calculation, called with a validated model
    route: str | None = None           # REST path (POST); solar_terms has its own GET route
    handler: str | None = None         # REST endpoint name: the OpenAPI operationId and summary come from it
    rules: tuple[str, ...] = ()        # rule documents (astro://rules/<doc>) a result links to
    panel: tuple[str, ...] = ()        # chat panel: 'shared' (every specialist) or the specialists that may call it
    partner_field: str | None = None   # argument holding another person's birth data: needs consent in chat
    input_schema: dict | None = None   # published JSON schema, when it is not the model's own

    def __post_init__(self) -> None:
        if (self.route is None) != (self.handler is None):
            raise ValueError(f'{self.name}: a REST route and its handler name go together')

    def schema(self) -> dict:
        return self.input_schema if self.input_schema is not None else self.model.model_json_schema()


REGISTRY: tuple[Tool, ...] = (
    Tool('consultation_execute', '真实问题驱动的可执行咨询工作流',
         'Execute a stateless, deterministic plan over existing tools; return missing inputs, trace, rule-backed observations, safe continuation cursor and markdown. No model inference or personal data persistence.',
         ConsultationRequest, execute_consultation, route='/api/consultation', handler='consultation',
         rules=('consultation', 'limitations'), partner_field='partner'),
    Tool('deep_evidence_review', '有规则引用的八字紫微跨体系深度分析',
         'Evidence-backed structural review with exact source-field pointers, rule references, trines/opposition, natal/annual transformations, boundary audit and explicit non-independent cross-method checks. No predictions.',
         DeepReviewRequest, deep_evidence_review, route='/api/deep-review', handler='deep_review',
         rules=('evidence', 'bazi', 'ziwei')),
    Tool('ziwei_professional_chart', '可选专业紫微星盘与运限',
         'Local iztro-py provider for an extended natal chart and optional horoscope overlay. Requires optional installed provider; no silent fallback.',
         ProfessionalZiweiRequest, professional_ziwei_chart, route='/api/ziwei-professional', handler='ziwei_professional',
         rules=('ziwei',), panel=('ziwei',)),
    Tool('qimen_reference_audit', '奇门全盘逐字段核对',
         'Compare documented external reference fields including any supplied nine-palace star/door/deity/stems, report all mismatches, never assume unprovided fields agree. fields lists every compared field (root fields, then palaces in number order) with ours, reference and match; mismatches is the subset that differs; moment and instant echo the moment the plate was raised for.',
         QimenAuditRequest, qimen_reference_audit, route='/api/qimen-reference-audit', handler='audit_qimen_reference',
         rules=('qimen',), panel=('qimen',)),
    Tool('qimen_hour_chart', '时家奇门拆补转盘',
         'Specified hour-chabu rotating Qimen: 24 solar terms, three yuan bureaus, nine palaces, three wonders/six instruments, eight doors, nine stars and eight deities. With include_day_hours, day_hours summarizes the same day once per double hour (early and late Zi apart; the hour of the chart itself uses the chart moment): slot index, clock moment, effective_reading (the solar-time reading when solar time is used), hour pillar, bureau, yuan, Zhi Fu star and Zhi Shi door; day_hours_date is the day the chart uses and missing_hours names hours that no unambiguous clock time reaches on a daylight-saving day. step_days casts the same double hour that many days away (same zone and time basis) and returns stepped, which says when a daylight-saving switch forced the nearest hour instead. Unverified school variants omitted.',
         QimenRequest, qimen_chart, route='/api/qimen', handler='qimen',
         rules=('qimen',), panel=('qimen',)),
    Tool('bazi_chart', '八字排盘与藏干',
         'BaZi four pillars, hidden stems with ten gods, Na Yin, twelve growth stages (day master per branch and each stem on its own branch), void branches (xun kong, with branches in the day or year void marked), stem combinations and clashes, branch pair labels and three-harmony or seasonal groups, twenty-six traditional auxiliary stars (shensha) per pillar with the natal values that place them and the rule and source of each star (shensha_rules: a San Ming Tong Hui or Yuan Hai Zi Ping chapter, or the Zi Wei placement table for Hong Luan and Tian Xi; Tian Chu, Shi E Da Bai, Yin Cha Yang Cuo, Gu Luan and Jin Shen cite a public transcription that names no edition), and adjacent jie solar terms. Shi E Da Bai, Yin Cha Yang Cuo, Gu Luan and Kui Gang are day pillars from a fixed list; Jin Shen marks an hour pillar Yi Chou, Ji Si or Gui You on a Jia day without judging whether the pattern is formed. Labels only, no good-or-bad reading and no life predictions.',
         BirthInput, calculate_bazi, route='/api/bazi', handler='bazi',
         rules=('bazi',), panel=('bazi',)),
    Tool('ziwei_chart', '紫微排盘与四化',
         'Partial Zi Wei chart with 12 palaces, 14 major stars, 44 selected auxiliary and minor stars, star brightness (庙旺得利平不陷, from iztro\'s published table) for the major stars and 文昌, 文曲, 火星, 铃星, 擎羊, 陀罗, natal transformations and palace flying mappings. School-specific; brightness is not a luck score.',
         BirthInput, calculate_ziwei, route='/api/ziwei', handler='ziwei',
         rules=('ziwei',), panel=('ziwei',)),
    Tool('combined_chart', '八字紫微联合排盘',
         'Calculate both BaZi and partial Zi Wei charts, preserving method metadata.',
         BirthInput, combined_chart, route='/api/combined', handler='combined',
         rules=('bazi', 'ziwei')),
    Tool('symbolic_reading', '文化规则说明',
         'Explain fields and traditional symbolic labels without inventing predictions.',
         BirthInput, symbolic_reading, route='/api/analyze', handler='analysis',
         rules=('bazi', 'ziwei'), panel=('shared',)),
    Tool('solar_terms', '二十四节气',
         'Get China-time instants of 24 solar terms in one Gregorian year.',
         SolarTermsArgs, solar_terms_table,
         panel=('shared',), input_schema={'type': 'object', 'properties': {'year': {'type': 'integer', 'minimum': 1901, 'maximum': 2099}}, 'required': ['year'], 'additionalProperties': False}),
    Tool('calendar_days', '连续农历日历',
         'List 1–31 days with lunar dates, day stems/branches, solar-term occurrences (time_china in UTC+8; for 1912–1928 the day a term is listed under follows Beijing local mean time, as the calendar of those years did) and the traditional festivals, three fu periods and nine nines of each day, every mark with its rule; no auspicious-day claims.',
         CalendarRequest, calendar_days, route='/api/calendar', handler='calendar',
         panel=('qimen',)),
    Tool('pair_comparison', '双人四柱对照',
         'Compare two sets of pillars: the day-stem ten god in both directions, the day-stem five combination, the zodiac labels and every labelled branch link across the four pillars (same branch, six harmony, six clash, six harm, punishment), plus the same-position table. person_a_hour_unknown / person_b_hour_unknown leave that hour pillar out (and any pillar that changes during an unknown-hour birth day). With year, year_view lists the year pillar read against both charts, each person\'s luck pillar in that year (needs gender; with an unknown hour both possibilities when they differ) and the labels between the two luck pillars, with luck_timeline, as in group_relations. No compatibility score.',
         PairComparisonInput, compare_charts, route='/api/pair', handler='pair',
         rules=('bazi',), panel=('bazi',), partner_field='person_b'),
    Tool('ziwei_pair_overlay', '双人紫微宫位叠盘',
         'Overlay two Zi Wei charts on the shared twelve-branch grid: palace-by-palace comparison, where each Ming/Shen palace lands in the other chart, and each birth-year stem four-transformation looked up in the other chart. Both birth hours are required: an hour_unknown flag is refused. No compatibility score.',
         PairInput, ziwei_pair_overlay, route='/api/ziwei-pair', handler='ziwei_pair',
         rules=('ziwei',), panel=('ziwei',), partner_field='person_b'),
    Tool('annual_transformations', '指定农历年干四化',
         'Map a named lunar year stem four-transformations to natal star positions (not a complete annual chart). Also returns gregorian_span (first and last Gregorian day of that lunar year; end is null for 2099), year_branch_palace (the natal palace on the year branch, a position only), natal_type per transformation (the birth-year transformation of the same star, if any) and natal_transformations.',
         AnnualRequest, annual_transformations, route='/api/annual', handler='annual',
         rules=('ziwei',), panel=('ziwei',)),
    Tool('time_basis_audit', '时制敏感性分析',
         'Compare clock, longitude-based mean solar and apparent solar time for a birth with longitude. Each mode returns its effective reading, shift and equation of time, pillars, Life/Body palaces and lunar date; dst_minutes and longitude_vs_standard_meridian_minutes split the solar shift into daylight saving and the longitude offset from the zone standard meridian.',
         TimeAuditRequest, time_audit, route='/api/time-audit', handler='audit',
         rules=('solar-time',), panel=('shared',)),
    Tool('rule_comparison', '两套排盘规则对照',
         'Compare BaZi pillars and Zi Wei major natal indices using two parameter configurations.',
         RuleComparisonRequest, rule_comparison, route='/api/rules-compare', handler='rules_compare',
         rules=('bazi', 'ziwei'), panel=('shared',)),
    Tool('structured_report', '跨工具可追溯综合报告',
         'Reproducible BaZi + partial Zi Wei dossier with optional named-year and solar-time audit; tool provenance and downloadable Markdown, no predictions. glossary explains each term the report uses (what it is, how XuanShu computes it, its rule document); the full list is the astro://rules/glossary resource.',
         ReportRequest, structured_report, route='/api/report', handler='report',
         rules=('glossary',)),
    Tool('lunar_to_gregorian', '农历反查公历',
         'Convert a modern China lunar year/month/day with leap-month flag back to Gregorian date; reject invalid leap dates.',
         LunarToGregorianRequest, lunar_to_gregorian, route='/api/lunar-to-gregorian', handler='inverse_lunar',
         rules=('lunar-inverse',), panel=('shared',)),
    Tool('birth_time_window', '出生时间误差区间',
         'Sample BaZi and partial Zi Wei charts across a time uncertainty range, listing distinct observed structures and sampling limitations. A range that runs past 1901-2099 is sampled only on the side that can be charted; clipped_to_supported_range names the dropped side.',
         BirthWindowRequest, birth_window, route='/api/birth-window', handler='time_window',
         rules=('birth-window',), panel=('shared',)),
    Tool('chart_quality_audit', '排盘输入与边界审计',
         'Audit birth-time and solar-term boundaries (with the names and instants of the adjacent jie), time-zone assumptions, and published lunar uncertainties without silently changing astronomical data.',
         QualityAuditRequest, calculation_quality_audit, route='/api/quality-audit', handler='quality_audit',
         rules=('quality',), panel=('shared',)),
    Tool('day_officers', '建除十二值日查询',
         'Traditional twelve-day-officer calendar derived from solar-term month branch and sexagenary day branch; on a jie day, jie_on_date names the term, its China time (UTC+8), and the month branch and officer before and after it. Explicitly not auspicious-day advice.',
         DayOfficerRequest, day_officer_calendar, route='/api/day-officers', handler='day_officers',
         rules=('jianchu',), panel=('qimen',)),
    Tool('annual_timeline', '连续农历年四化轨迹',
         'Consecutive named lunar-year stem four-transformations mapped to one natal chart; no annual fate forecast.',
         TimelineRequest, annual_timeline, route='/api/annual-timeline', handler='annual_timeline_api',
         rules=('timeline',), panel=('ziwei',)),
    Tool('decision_matrix', '透明多方案决策矩阵',
         'Compare user-scored options with transparent normalized weights, leave-one-out sensitivity and, for a single leader, the exact weight of each criterion (others fixed) at which another option takes the lead; entirely non-astrological.',
         DecisionMatrixRequest, decision_matrix, route='/api/decision-matrix', handler='decision_matrix_api',
         rules=('decision',)),
    Tool('bazi_dayun', '八字大运十年干支',
         'Traditional direction, adjacent jie, nominal age and 10-year pillars, each read against the natal chart (natal_interactions: ten god, the hidden stems of its branch with their ten gods, Na Yin, growth stages, day/year void, stem and branch relations with each natal pillar, three-harmony or seasonal groups it completes, the auxiliary stars it carries by the natal bases); shensha_rules gives the rule and source of each star; include_years adds every civil year of each period read the same way; month_year adds the twelve month pillars of one year from Lichun (each from its jie, stems by the five-tiger rule) read the same way, and day_month the civil days of one of those months; hour_date adds the thirteen double-hours of one civil day by the clock in the birth zone (stems by the five-rat rule); hour_unknown leaves out the hour pillar. Cultural labels without predictions.',
         DayunRequest, dayun_sequence, route='/api/dayun', handler='dayun_api',
         rules=('dayun',), panel=('bazi',)),
    Tool('birth_boundary_map', '出生时间边界地图',
         'Locate modeled hour, day, solar-term and DST transitions across a birth uncertainty interval; each segment gives its UTC and birth-zone local start and end, its four pillars and its Zi Wei Life/Body palaces, bureau and lunar date. A window reaching past the supported years 1901–2099 stops at their edge: clipped_to_supported_range names the side cut and birth_utc gives the birth instant.',
         BirthBoundaryRequest, birth_boundary_map, route='/api/birth-boundaries', handler='birth_boundaries_api',
         rules=('boundary-map',), panel=('shared',)),
    Tool('date_candidate_scan', '择日择时区间扫描',
         'Scan up to 93 days, filter by user-chosen twelve-day officers, jie-boundary days and natal branch clashes, optionally attach hour-Qimen charts for given local times. Chronological list, no luck ranking. excluded_days lists every dropped day with the first filter that dropped it (reason), and scanned_through is the last day examined (later days are unscanned when truncated). When hours are requested, missing_hours lists local times skipped or repeated by a clock change on that day; they get no Qimen chart.',
         DateScanRequest, date_candidate_scan, route='/api/date-scan', handler='date_scan',
         rules=('jianchu', 'qimen'), panel=('qimen',)),
    Tool('life_path_review', '人生事件命途回溯',
         'Place user-reported past events beside the BaZi decade period, solar year pillar, lunar-year Zi Wei stem transformations and natal branch relations. Co-occurrence only, no causal claims.',
         LifePathRequest, life_path_review, route='/api/life-path', handler='life_path',
         rules=('dayun', 'timeline'), panel=('bazi', 'ziwei')),
    Tool('pillars_to_dates', '四柱反查出生时间',
         'Given year, month, day and optional hour pillars, list every birth interval in 1901–2099 that produces them under the chosen day-boundary rule and time basis, with edges bisected to one second; reports impossible stem combinations instead of searching.',
         PillarSearchRequest, pillars_to_dates, route='/api/pillars-to-dates', handler='pillar_search',
         rules=('bazi',), panel=('bazi',)),
    Tool('chart_import_check', '外部命盘导入核对',
         'Parse chart text pasted from other software (pillars, Zi Wei Life/Body palace, bureau, masters, palace major stars and any brightness grade printed after them, birth-year transformations), compare each recognized field with XuanShu for the same birth, and recompute under common rule differences to find the variants that reproduce the pasted chart; a difference only in brightness is reported as a brightness-table (school) difference, not explained by a rule variant. When a field the hour can change differs (the day pillar only with the 23:00 day change), hour_alternatives recomputes the same day once per double hour (early and late Zi apart, clock time chosen so the solar time used falls in the hour, effective_reading giving that solar time) with its hour pillar and remaining mismatches, and reproducing_hours names the hours that match; the row is left out when every hour differs by as much, and missing_hours names hours a daylight-saving switch leaves without an unambiguous clock time. Text is data, never instructions; nothing stored.',
         ChartImportRequest, chart_import_check, route='/api/chart-import-check', handler='import_check',
         rules=('bazi', 'ziwei'), panel=('shared',)),
    Tool('daily_almanac', '今日历法卡片',
         'Calendar facts for a moment (default now): the four pillars, lunar date, current and next solar term, twelve day officer and moon phase; with an optional birth, the ten-god names and six-clash/six-harmony relations of the current pillars against the natal chart and the decade period in force; also the traditional festivals of that day and the fu period or nine it falls in. No luck score, do-and-avoid list or forecast; birth data not stored.',
         DailyAlmanacRequest, daily_almanac, route='/api/daily-almanac', handler='almanac',
         rules=('jianchu',), panel=('shared',)),
    Tool('group_relations', '多人关系对照',
         'Two to eight birth charts side by side (family, team or friends): for every pair, the day-stem ten-god name in both directions, the traditional day-stem five combinations and each labelled branch link across the four pillars (same branch, six harmony, six clash, six harm, punishment); for the group, complete three-harmony triads formed by different members\' year or day branches. With year, year_view lists the year pillar read against every chart (ten god, growth stages, void, stem and branch relations, groups it completes, auxiliary stars), each member\'s luck pillar in that year (needs birth.gender; with an unknown hour both possibilities when they differ) and the labelled links between members\' luck pillars, plus luck_timeline: every member\'s twelve luck periods with the civil years each lists (start_years has two years when an unknown hour can move the start). Members with an unknown birth hour are left out of hour-pillar comparisons. Symbolic labels only: no compatibility score, ranking or forecast; birth data not stored.',
         GroupRequest, group_relations, route='/api/group-relations', handler='group',
         rules=('bazi',), panel=('bazi',), partner_field='members'),
    Tool('rule_sensitivity_matrix', '规则差异对照表',
         'Recompute one birth record under every common rule choice and each pair of them: 23:00 day change, leap-month half assignment, clock versus mean or apparent solar time (when a longitude is given) and removing daylight saving time. Returns, field by field (four pillars, lunar date, life and body palace, five-element bureau, life-palace major stars, birth-year transformations), which values stay the same and which rule changes them, plus context hints such as a nearby jie boundary. Does not say which rule is correct; birth data not stored.',
         RuleMatrixRequest, rule_matrix, route='/api/rule-matrix', handler='rules_matrix',
         rules=('solar-time',), panel=('shared',)),
    Tool('ziwei_horoscope', '紫微运限（大限到流时）',
         'Zi Wei period layers for one date: decade, small limit, year, month (斗君 rule), day and, with a clock time, hour. For each layer: the palace serving as that period\'s Life palace, the names it gives the twelve palaces, the four transformations of the period\'s stem placed on the natal stars, and the layer\'s ten period stars (流曜: 魁钺昌曲禄羊陀马鸾喜 from the layer\'s own stem and branch, named 运/流/月/日/时; none for the small limit), each with its natal and layer palace; the year also gets 年解 and that year\'s 岁前 and 将前 twelve gods. The decade, month, day and hour layers depend on the birth hour and are left out when it is unknown. Traditional symbolic labels only: no event forecast; birth data not stored.',
         ZiweiHoroscopeRequest, ziwei_horoscope, route='/api/ziwei-horoscope', handler='ziwei_periods',
         rules=('ziwei',), panel=('ziwei',)),
    Tool('palace_detail', '十二宫重点查看',
         'Get a selected palace, included stars, natal transformation markers, flying mappings and traditional topic. star_notes gives, for each star in the palace and each birth-year transformation here that the Zi Wei Dou Shu Quan Shu describes, what its vol. 2 chapter on the stars of the two dippers writes: five phase, dipper, star class, transformed nature (hua qi, as written: Zi Wei is the imperial seat) and what it governs (for Zuo Fu and You Bi, whose vol. 2 line is garbled in the transcription, the phase from the verse in vol. 1), with the quoted line in the original characters and, where vol. 1 (questions and answers on the stars) says otherwise, that line and the difference; each note says it comes from a public transcription that names no edition, and star_notes_basis states the same. No yin-yang polarity (neither chapter gives one) and no reading of the chart.',
         PalaceRequest, palace_detail, route='/api/palace', handler='palace',
         rules=('ziwei',), panel=('ziwei',)),
)
BY_NAME: dict[str, Tool] = {tool.name: tool for tool in REGISTRY}
REST_TOOLS: tuple[Tool, ...] = tuple(tool for tool in REGISTRY if tool.route)


def panel_tools(member: str) -> tuple[str, ...]:
    """The tools a chat panel member ('shared', 'bazi', 'ziwei' or 'qimen') may call."""
    return tuple(tool.name for tool in REGISTRY if member in tool.panel)
