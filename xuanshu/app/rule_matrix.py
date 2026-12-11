"""Rule sensitivity matrix: one birth record under every common rule choice.

Programs differ on a few rules: whether the day changes at 23:00, which month
the second half of a leap month belongs to, clock versus mean or apparent solar
time, and whether daylight saving time is taken off first. This module
recomputes the chart under each choice (and each pair of choices) and shows,
field by field, what stays the same and what changes. It does not say which
rule is correct.
"""
from __future__ import annotations

from datetime import datetime
from typing import Any

from pydantic import BaseModel, ConfigDict, Field

from .almanac import lunar_label
from .chart_import import MAJOR_STARS, _variants
from .engines import BirthInput, calculate_bazi, calculate_ziwei, normalized_dt

FIELDS = (
    ('pillar.year', '年柱'), ('pillar.month', '月柱'), ('pillar.day', '日柱'), ('pillar.hour', '时柱'),
    ('lunar', '农历'), ('ming', '命宫'), ('shen', '身宫'), ('bureau', '五行局'),
    ('ming_stars', '命宫主星'), ('transformations', '生年四化'),
)
# Fields that depend on the birth hour; left out when the hour is unknown.
HOUR_FIELDS = frozenset({'pillar.hour', 'ming', 'shen', 'bureau', 'ming_stars'})
# With an unknown hour any time of the day is possible: these are checked at its first and last minute.
DAY_STARTS = ('00:00', '00:30', '01:00', '02:00')
DAY_ENDS = ('23:59', '23:30', '23:00', '22:00')


class RuleMatrixRequest(BaseModel):
    model_config = ConfigDict(extra='forbid')
    birth: BirthInput
    hour_unknown: bool = Field(False, description='Birth hour unknown: the time is a placeholder, so hour-dependent fields are left out.')


def _values(birth: BirthInput) -> tuple[dict[str, str], str]:
    bazi, ziwei = calculate_bazi(birth), calculate_ziwei(birth)
    ming = next(p for p in ziwei['palaces'] if p['is_ming'])
    shen = next(p for p in ziwei['palaces'] if p['is_shen'])
    values = {'pillar.' + key: bazi['pillars'][key]['text'] for key in ('year', 'month', 'day', 'hour')}
    values.update({
        'lunar': ziwei['year_pillar'] + '年' + lunar_label(ziwei['lunar_date']),
        'ming': ming['branch'],
        'shen': shen['branch'] + ' · ' + shen['name'],
        'bureau': ziwei['five_elements_bureau'],
        'ming_stars': '、'.join(sorted(ming['main_stars'], key=MAJOR_STARS.index)) or '空宫',
        'transformations': ' '.join(t['star'] + t['type'][1] for t in ziwei['birth_year_transformations']),
    })
    return values, bazi['time_basis']['effective_local_reading'][:16]


def _values_at(birth: BirthInput, times: tuple[str, ...]) -> dict[str, str]:
    """Values at the first of ``times`` on the birth date that exists in the zone."""
    day = normalized_dt(birth).date().isoformat()  # any ISO 8601 form, also 20000204T1200 or one with an offset
    for clock in times:
        try:
            return _values(birth.model_copy(update={'birth_datetime': f'{day}T{clock}'}))[0]
        except ValueError:
            continue
    raise ValueError(f'no valid local time found on {day}')


def _day_dependent(births: list[BirthInput], keys: list[str]) -> set[str]:
    """Fields that differ between the first and last minute of the birth date under any of the rule choices."""
    found = set()
    for birth in births:
        try:
            start, end = _values_at(birth, DAY_STARTS), _values_at(birth, DAY_ENDS)
        except ValueError:
            continue
        found |= {key for key in keys if start[key] != end[key]}
    return found


def _hints(birth: BirthInput, hour_unknown: bool) -> list[str]:
    bazi = calculate_bazi(birth)
    dt = normalized_dt(birth)
    hints = []
    if hour_unknown:
        hints.append('出生时辰不详：填写的时间只是占位，时柱、命宫、身宫、五行局和命宫主星不参与对照。')
    for side in ('previous', 'next'):
        jie = bazi['jie_boundaries'][side]
        hours = abs((dt - datetime.fromisoformat(jie['instant'])).total_seconds()) / 3600
        if hours < 48:
            hints.append(f'出生时刻离{jie["name"]}交节约 {hours:.1f} 小时：节气时刻或时区处理稍有不同，月柱就可能不同。')
    hour = int(bazi['time_basis']['effective_local_reading'][11:13])
    if hour == 23 and not hour_unknown:
        hints.append('出生在 23:00 之后：各家对子时是否换日（早晚子时）规则不同，日柱和紫微所用的农历日可能不同。')
    if bazi['lunar_date']['is_leap_month']:
        hints.append('出生在农历闰月：闰月前后半月归属哪个月，各家规则不同，紫微命盘可能不同。')
    if dt.dst():
        hints.append('出生时当地实行夏令时：有的软件会先扣除夏令时再排盘。')
    if birth.longitude is None:
        hints.append('没有填写出生地经度，表中不含平太阳时与真太阳时；在出生资料里填写经度后会一起比较。')
    return hints


def rule_matrix(req: RuleMatrixRequest) -> dict:
    fields = [(key, name) for key, name in FIELDS if not (req.hour_unknown and key in HOUR_FIELDS)]
    base = req.birth.model_dump()
    baseline, reading = _values(req.birth)
    rows: list[dict[str, Any]] = [{'label': '当前设置', 'is_baseline': True, 'changes': {}, 'settings': base,
             'effective_reading': reading, 'values': baseline, 'differs': []}]
    computed, skipped = [], []
    for label, variant in _variants(req.birth):
        try:
            computed.append((label, variant, *_values(variant)))
        except ValueError as exc:
            # For example a solar-time shift that leaves 1901-2099; the reason is kept.
            skipped.append(f'{label}（{exc}）')
    uncertain = []
    if req.hour_unknown:
        moving = _day_dependent([req.birth] + [item[1] for item in computed], [key for key, _ in fields])
        uncertain = [name for key, name in fields if key in moving]
        fields = [(key, name) for key, name in fields if key not in moving]
    for label, variant, values, reading in computed:
        settings = variant.model_dump()
        changes = {k: v for k, v in settings.items() if base.get(k) != v}
        rows.append({
            'label': label, 'is_baseline': False, 'changes': changes,
            # Rules that only flip a setting can be applied to the birth form; a reading of the time itself cannot.
            'applicable': not {'birth_datetime', 'timezone'} & set(changes),
            'settings': settings, 'effective_reading': reading, 'values': values,
            'differs': [key for key, _ in fields if values[key] != baseline[key]],
        })
    sensitive = []
    for key, name in fields:
        changed_by = [row['label'] for row in rows if key in row['differs']]
        if changed_by:
            sensitive.append({'field': key, 'label': name, 'changed_by': changed_by})
    stable = [name for key, name in fields if not any(key in row['differs'] for row in rows)]
    notes = [
        '每一行把当前出生资料换成一种常见的不同规则（或两种规则的组合）重新排盘，标出与当前设置不同的格子。',
        '这只说明规则选择会改变哪些字段，不判断哪种规则正确；以出生资料和你采用的流派为准。',
        '紫微按农历正月初一换年，八字按立春换年，两者的年柱可能不同，这是规则本身的差别。',
    ]
    if skipped:
        notes.append('以下规则换算后无法排盘，未列出：' + '；'.join(skipped))
    hints = _hints(req.birth, req.hour_unknown)
    if uncertain:
        hints.append('出生当天的不同时刻这些字段也会不同（当天交节、按 23:00 换日或换用太阳时），同样不参与对照：' + '、'.join(uncertain))
    return {
        'system': 'rule-sensitivity-matrix',
        'hour_unknown': req.hour_unknown,
        'uncertain_fields': uncertain,
        'fields': [{'key': key, 'label': name} for key, name in fields],
        'rows': rows,
        'summary': {'variants': len(rows) - 1, 'identical_variants': sum(not r['differs'] for r in rows[1:]),
                    'stable_fields': stable, 'sensitive_fields': sensitive},
        'hints': hints,
        'notes': notes,
    }
