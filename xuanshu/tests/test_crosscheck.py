"""Calendar meridian before 1929, and the committed cross-check report."""
from __future__ import annotations

import json
from datetime import date
from pathlib import Path

from app.astronomy import chinese_lunar_date
from app.extended import LunarToGregorianRequest, lunar_to_gregorian
from frontend_source import workbench_js

ROOT = Path(__file__).resolve().parents[1]


def lunar(day: date) -> tuple:
    value = chinese_lunar_date(day)
    return value['year'], value['month'], value['day'], value['is_leap_month']


def test_republican_calendar_uses_the_beijing_meridian():
    # New moons a few minutes after midnight at UTC+8 fall before midnight at 116°25'E.
    # sxtwl, lunar_python and lunardate all start these months a day earlier.
    assert lunar(date(1914, 11, 17)) == (1914, 10, 1, False)
    assert lunar(date(1916, 2, 3)) == (1916, 1, 1, False)
    assert lunar(date(1920, 11, 10)) == (1920, 10, 1, False)
    assert chinese_lunar_date(date(1920, 11, 10))['method'] == 'astronomical-new-moon-beijing-116e25'
    # The Qing calendar and every year since 1929 keep UTC+8.
    assert lunar(date(1906, 4, 24)) == (1906, 4, 1, False)
    assert chinese_lunar_date(date(1929, 1, 1))['method'] == 'astronomical-new-moon-china-utc8'
    assert lunar(date(2057, 9, 29)) == (2057, 9, 1, False)
    inverse = lunar_to_gregorian(LunarToGregorianRequest(lunar_year=1914, lunar_month=10, lunar_day=1))
    assert inverse['gregorian_date'] == '1914-11-17' and inverse['method'] == 'astronomical-new-moon-beijing-116e25'


def test_committed_report_matches_its_data():
    data = json.loads((ROOT / 'docs/evals/crosscheck.json').read_text(encoding='utf-8'))
    readme = (ROOT / 'docs/evals/README.md').read_text(encoding='utf-8')
    assert data['system'] == 'xuanshu-crosscheck' and data['quick'] is False and data['years'] == [1901, 2099]
    days = data['days']
    assert days['pillars_at_noon']['sxtwl.day']['mismatches'] == 0
    for key in ('sxtwl', 'lunar_python', 'lunardate'):
        item = days['lunar_dates'][key]
        assert f"| 农历日期 vs {key} | {item['checked']:,} | {item['mismatches']:,} |" in readme
    for item in data['ziwei']['results'].values():
        assert item['checked'] == 3000
    # With the 23:00 day change XuanShu matches iztro's late Zi except where iztro keeps the month.
    late = data['ziwei']['late_zi']
    assert all(item['mismatches'] == 0 for item in late['rollover_vs_iztro_late_zi'].values())
    assert late['rollover_vs_iztro_late_zi']['stars']['checked'] + late['iztro_keeps_month']['births'] == late['births']
    assert set(data['references']) == {'sxtwl', 'lunar_python', 'lunardate', 'ephem', 'iztro_py', 'pyswisseph', 'iztro', '@soul-atelier/bazi',
                                      '@lunisolar/plugin-char8ex'}
    # Every other star, the four twelve-god cycles and every star's brightness agree with iztro itself.
    assert all(data['ziwei']['results'][key]['mismatches'] == 0 for key in ('other_stars', 'cycles', 'brightness'))
    assert data['ziwei']['other_stars'] == {'star_count': 44, 'mismatching_stars': {}}
    # The page summary is written from the same run.
    page = json.loads((ROOT / 'static/crosscheck-summary.json').read_text(encoding='utf-8'))
    assert page['generated'] == data['generated'] and page['references'] == data['references']
    lunar_rows = {row['reference']: row for row in page['daily'] if row['field'] == 'lunar'}
    assert {k: (v['checked'], v['mismatches']) for k, v in lunar_rows.items()} == {
        k: (v['checked'], v['mismatches']) for k, v in days['lunar_dates'].items()}
    assert [d['first'] for d in page['differences']] == [d['first'] for d in days['lunar_month_differences']]
    assert all(d['cause'] in {'forecast', 'old_almanac', 'table'} for d in page['differences'])
    assert [fix['cause'] for fix in page['fixes']] == ['beijing_meridian', 'ziwei_star_tables']
    assert len(page['daily']) + len(page['ziwei']['rows']) == 21
    # Growth stages and voids: lunar_python's own pillars through XuanShu's tables, four per day.
    for key in ('growth_stage', 'xun_kong'):
        item = days['pillars_at_noon']['lunar_python.' + key]
        assert item['mismatches'] == 0 and item['checked'] == 4 * days['pillars_at_noon']['lunar_python.day']['checked']
    assert page['ziwei']['late_zi_month_kept'] == late['iztro_keeps_month']['births']
    # Period layers: every difference from iztro falls in a month where lunar_python's calendar differs.
    horoscope = data['horoscope']
    layers = {'decade', 'small_limit', 'year', 'month', 'day', 'hour'}
    flows = {'flow_decade', 'flow_year', 'flow_month', 'flow_day', 'flow_hour', 'year_twelve'}
    assert horoscope['sample']['pairs'] == 1000 and set(horoscope['results']) == layers | flows
    # Period stars depend only on each layer's stem and branch: no difference at all, not even in the calendar months.
    assert all(horoscope['results'][key]['mismatches'] == 0 for key in flows)
    assert set(horoscope['lunar_python_calendar_differs']) <= {'day', 'hour'}
    mismatches = sum(item['mismatches'] for item in horoscope['results'].values())
    assert mismatches == sum(horoscope['lunar_python_calendar_differs'].values())
    assert page['horoscope']['unexplained'] == 0 and page['horoscope']['calendar_differs'] == mismatches
    assert [(row['field'], row['mismatches']) for row in page['horoscope']['rows']] == [
        (key, horoscope['results'][key]['mismatches']) for key in ('decade', 'small_limit', 'year', 'month', 'day', 'hour')]
    assert [row['field'] for row in page['horoscope']['flow_rows']] == ['flow_decade', 'flow_year', 'flow_month', 'flow_day', 'flow_hour', 'year_twelve']
    assert '| 主星与昌曲、火铃、羊陀庙旺利陷（iztro） | 3,000 | 0 | 100.000% |' in readme
    # 神煞: every star on one chart a day agrees with @soul-atelier/bazi wherever both follow the same rule; 学堂 and 词馆
    # are placed by different rules (the year's 纳音 here, the day stem there) and not compared.
    from app.shensha import RULES
    shensha = data['shensha']
    assert shensha['charts'] == days['pillars_at_noon']['lunar_python.day']['checked']
    assert {k.split('.', 1)[1] for k in shensha['results']} == {rule['name'] for rule in RULES} - {'学堂', '词馆', '十恶大败', '孤鸾', '金神'}
    assert all(shensha['results']['natal.' + name]['checked'] + shensha['not_compared'][name] == shensha['charts'] for name in ('红艳', '太极贵人'))
    assert not {'太极贵人', '金舆', '红艳', '学堂', '词馆'} & set(shensha['reference_only'])
    assert all(item['mismatches'] == 0 for item in shensha['results'].values())
    # Every star occurs in the sample: the hour and the luck pillar move against the day pillar, so a star read from the
    # day and the hour pillar (金神) or from a luck pillar (孤辰) is not compared on charts that never carry it.
    assert all(item['positives'] > 0 for item in shensha['results'].values())
    assert shensha['results']['natal.天乙贵人']['checked'] == shensha['charts'] and 'fortune.魁罡' not in shensha['results']
    assert 'fortune.阴差阳错' not in shensha['results'] and shensha['results']['natal.天厨贵人']['checked'] == shensha['charts']
    # The five stars from the transcribed 三命通会 and 渊海子平 against @lunisolar/plugin-char8ex: no difference; 孤鸾 and
    # 金神 leave out only the charts where the plugin follows another rule (both day and hour for 孤鸾, any day for 金神).
    char8ex = shensha['char8ex']
    assert set(char8ex['results']) == {'natal.' + n for n in ('天厨贵人', '十恶大败', '阴差阳错', '孤鸾', '金神')}
    assert all(item['mismatches'] == 0 for item in char8ex['results'].values()) and set(char8ex['not_compared']) == {'孤鸾', '金神'}
    assert all(char8ex['results']['natal.' + n]['checked'] + char8ex['not_compared'].get(n, 0) == shensha['charts'] for n in ('孤鸾', '金神', '十恶大败'))
    assert all(item['positives'] > 0 for item in char8ex['results'].values()) and char8ex['results']['natal.金神']['positives'] > 1000
    ten = char8ex['results']['natal.十恶大败']
    assert '### 后加五种神煞对照 @lunisolar/plugin-char8ex' in readme and f"| 十恶大败 | 72,684 | {ten['positives']:,} | 0 | 0 |" in readme
    assert shensha['results']['natal.羊刃']['checked'] + shensha['not_compared']['羊刃'] == shensha['charts']
    # A section re-run on its own (--only-shensha) carries its own date into the page summary and the report.
    assert ('generated' in page['shensha']) == ('generated' in shensha) and page['shensha'].get('generated') == shensha.get('generated')
    assert (f"这一节于 {shensha['generated']} 单独重跑" in readme) if 'generated' in shensha else '单独重跑' not in readme
    assert {k: v for k, v in page['shensha'].items() if k != 'generated'} == {'charts': shensha['charts'], 'stars': 21, 'natal': {'checked': sum(v['checked'] for k, v in shensha['results'].items() if k.startswith('natal.')), 'mismatches': 0},
                                                                              'fortune': {'checked': sum(v['checked'] for k, v in shensha['results'].items() if k.startswith('fortune.')), 'mismatches': 0},
                                                                              'char8ex': {'stars': 5, 'natal': {'checked': sum(v['checked'] for v in char8ex['results'].values()), 'mismatches': 0}}}
    noble = (shensha['results']['natal.天乙贵人']['positives'], shensha['results']['fortune.天乙贵人']['positives'])
    assert '## 八字神煞对照 @soul-atelier/bazi' in readme and f"| 天乙贵人 | 72,684 | {noble[0]:,} | 0 | 72,684 | {noble[1]:,} | 0 |" in readme
    assert '## 紫微运限对照 iztro' in readme and '| 流年流曜（流魁至流喜、年解） | 1,000 | 0 |' in readme
    app_js = workbench_js()
    assert "fetch('/static/crosscheck-summary.json')" in app_js and 'id="crosscheck-open"' in (ROOT / 'static/index.html').read_text(encoding='utf-8')
    pins = (ROOT / 'docs/evals/requirements.txt').read_text(encoding='utf-8')
    node = ('iztro', '@soul-atelier/bazi', '@lunisolar/plugin-char8ex')
    # @lunisolar/plugin-takesound is pinned beside the plugin only because the plugin imports it.
    deps = json.loads((ROOT / 'docs/evals/package.json').read_text(encoding='utf-8'))['dependencies']
    assert deps == {**{n: data['references'][n] for n in node}, '@lunisolar/plugin-takesound': '0.1.2'}
    for name, version in data['references'].items():
        if name not in ('pyswisseph', *node):
            assert f"{name.replace('_', '-') if name == 'iztro_py' else name}=={version}" in pins
