"""Cross-check XuanShu's calendar and chart engines against independent open-source libraries.

Every day from 1901 to 2099 is compared for the lunar date and the four pillars;
every solar term and principal moon phase is compared for its instant; a fixed
random sample of births is compared for the Zi Wei Dou Shu chart and its
period layers. A full run
writes docs/evals/crosscheck.json, docs/evals/README.md and the page summary
static/crosscheck-summary.json together; a quick run writes only to
build/evals-quick/ so it never replaces the committed report.

The reference libraries are not XuanShu dependencies. Install the pinned set in
a separate environment, then run the script:

    pip install -r requirements.txt -r docs/evals/requirements.txt
    npm install --prefix docs/evals              # iztro, @soul-atelier/bazi and @lunisolar/plugin-char8ex (JavaScript)
    python scripts/eval_crosscheck.py            # full run
    python scripts/eval_crosscheck.py --quick    # every tenth year, smaller Zi Wei sample, build/evals-quick/
    python scripts/eval_crosscheck.py --only-shensha   # re-run the 神煞 section of the committed report on its own

The 神煞 section needs neither iztro-py nor lunar_python (it does need Node.js, @soul-atelier/bazi and
@lunisolar/plugin-char8ex, and the other Python references this script imports), so after a star is added it can be
re-run on its own; the other sections of the committed report are kept and the report says so.

References: sxtwl (寿星天文历 by 许剑伟), lunar_python (6tail), lunardate
(table based), PyEphem (libastro, VSOP87), iztro-py (port of iztro) and iztro
itself, run through Node.js (scripts/iztro_reference.cjs) for the stars and
period stars iztro-py does not provide, and @soul-atelier/bazi through Node.js
(scripts/bazi_shensha_reference.mjs) for the BaZi auxiliary stars (神煞), with @lunisolar/plugin-char8ex
(scripts/char8ex_shensha_reference.mjs) for the five stars taken from the transcribed 三命通会 and 渊海子平.
"""
from __future__ import annotations

import argparse
import json
import math
import os
import random
import statistics
import subprocess
import sys
from collections import Counter
from datetime import UTC, date, datetime, timedelta, timezone
from importlib.metadata import version
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import ephem  # noqa: E402
import lunardate  # noqa: E402
import swisseph as swe  # noqa: E402
import sxtwl  # noqa: E402

# Only the sections that use them need these two; --only-shensha runs without them.
try:
    from iztro_py import astro
except ImportError:
    astro = None
try:
    from lunar_python import Solar
except ImportError:
    Solar = None

from app.almanac import moon_phases  # noqa: E402
from app.astronomy import TERMS, _new_moons_between, calendar_zone, chinese_lunar_date, from_jd, solar_term_jd, to_jd  # noqa: E402
from app.engines import TIANFU_STARS, ZIWEI_STARS, BirthInput, calculate_ziwei, growth_stage, pillar_indices, xun_kong  # noqa: E402
from app.shensha import RULES as SHENSHA_RULES, SEASONS, natal_bases, natal_shensha, stars_on  # noqa: E402
from app.ziwei_horoscope import ZiweiHoroscopeRequest, ziwei_horoscope  # noqa: E402

CHINA = timezone(timedelta(hours=8))
STEMS, BRANCHES = '甲乙丙丁戊己庚辛壬癸', '子丑寅卯辰巳午未申酉戌亥'
LAST_OBSERVED_DELTA_T_YEAR = 2025  # later years rest on Delta T forecasts
EXAMPLES = 20
# Engine corrections this evaluation led to; kept in the report.
FIXES = [{'months': ['1914-11-17', '1916-02-03', '1920-11-10'], 'cause': 'beijing_meridian',
          'text': '1914、1916、1920 年各有一个月，玄枢原来一律按北京时间（东经 120°）编历，初一比三家参考都晚一天；'
                  '这三个月的朔在北京时间午夜后几分钟，按 1912–1928 年实际使用的北京地方平时（东经 116°25′）则在午夜前。'
                  '已改为这些年份按北京地方平时编历，重跑后三个月全部一致。'},
         {'cause': 'ziwei_star_tables',
          'text': '紫微辅星对照 iztro 时查出两张安星表与所引规则不符：辛年天魁、天钺互换（应为天魁在午、天钺在寅，“辛年午寅”），'
                  '封诰逆行（应从寅宫起子时顺数到生时）。辛年出生约占一成，封诰只有子时、午时出生原来恰好对。已改正，重跑后全部辅星一致。'}]


def gz(index: int) -> str:
    return STEMS[index % 10] + BRANCHES[index % 12]


def all_days(years):
    for year in years:
        day = date(year, 1, 1)
        while day.year == year:
            yield day
            day += timedelta(days=1)


def seconds_stats(deltas: list[float]) -> dict:
    absolute = sorted(abs(x) for x in deltas)
    if not absolute:
        return {'count': 0}
    return {
        'count': len(absolute),
        'mean_abs_seconds': round(statistics.fmean(absolute), 2),
        'p95_abs_seconds': round(absolute[int(0.95 * (len(absolute) - 1))], 2),
        'max_abs_seconds': round(absolute[-1], 2),
        'within_60s': sum(x <= 60 for x in absolute),
    }


def split_stats(rows: list[dict], key: str) -> dict:
    observed = [r[key] for r in rows if r['year'] <= LAST_OBSERVED_DELTA_T_YEAR]
    forecast = [r[key] for r in rows if r['year'] > LAST_OBSERVED_DELTA_T_YEAR]
    return {'all': seconds_stats([r[key] for r in rows]),
            f'through_{LAST_OBSERVED_DELTA_T_YEAR}': seconds_stats(observed),
            f'after_{LAST_OBSERVED_DELTA_T_YEAR}': seconds_stats(forecast)}


class Tally:
    """Mismatch counter with a few examples, per reference and field.

    With ``positives`` it also counts the checks where either side found something (a star present on one side at
    least), so that a star that never occurs in the sample cannot pass for one that always agrees.
    """

    def __init__(self, positives: bool = False):
        self.checked = Counter()
        self.mismatch = Counter()
        self.positive: Counter | None = Counter() if positives else None
        self.examples: dict[str, list] = {}

    def check(self, key: str, ours, theirs, example: dict) -> None:
        self.checked[key] += 1
        if self.positive is not None and (ours or theirs):
            self.positive[key] += 1
        if ours != theirs:
            self.mismatch[key] += 1
            bucket = self.examples.setdefault(key, [])
            if len(bucket) < EXAMPLES:
                bucket.append({**example, 'xuanshu': ours, 'reference': theirs})

    def report(self) -> dict:
        return {key: {'checked': self.checked[key], 'mismatches': self.mismatch[key],
                      **({'positives': self.positive[key]} if self.positive is not None else {}),
                      'examples': self.examples.get(key, [])} for key in sorted(self.checked)}


# ---------------------------------------------------------------- calendar

def sxtwl_lunar(day: date):
    d = sxtwl.fromSolar(day.year, day.month, day.day)
    return d.getLunarYear(), d.getLunarMonth(), d.getLunarDay(), bool(d.isLunarLeap()), gz(_sx_index(d.getDayGZ()))


def _sx_index(value) -> int:
    return next(i for i in range(60) if i % 10 == value.tg and i % 12 == value.dz)


def lunar_python_values(moment: datetime):
    lunar = Solar.fromYmdHms(moment.year, moment.month, moment.day, moment.hour, moment.minute, moment.second).getLunar()
    month = lunar.getMonth()
    return ((lunar.getYear(), abs(month), lunar.getDay(), month < 0),
            (lunar.getYearInGanZhiExact(), lunar.getMonthInGanZhiExact(), lunar.getDayInGanZhi(), lunar.getTimeInGanZhi()))


def lunar_python_stages(moment: datetime):
    """lunar_python's own four pillars at a moment, with its 地势 (the day master's growth stage) and 旬空."""
    chart = Solar.fromYmdHms(moment.year, moment.month, moment.day, moment.hour, moment.minute, moment.second).getLunar().getEightChar()
    return ((chart.getYear(), chart.getMonth(), chart.getDay(), chart.getTime()),
            (chart.getYearDiShi(), chart.getMonthDiShi(), chart.getDayDiShi(), chart.getTimeDiShi()),
            (chart.getYearXunKong(), chart.getMonthXunKong(), chart.getDayXunKong(), chart.getTimeXunKong()))


GZ_INDEX = {STEMS[i % 10] + BRANCHES[i % 12]: i for i in range(60)}


def lunardate_values(day: date):
    try:
        value = lunardate.LunarDate.from_solar_date(day.year, day.month, day.day)
    except ValueError:
        return None
    return value.year, value.month, value.day, bool(value.isLeapMonth)


def _new_moon_near(day: date) -> datetime:
    midnight = datetime(day.year, day.month, day.day, tzinfo=CHINA)
    moons = [from_jd(jd) for jd in _new_moons_between(to_jd(midnight) - 3, to_jd(midnight) + 3)]
    moment = min(moons, key=lambda t: abs((t - midnight).total_seconds()))
    return moment.astimezone(calendar_zone(moment))


def _minutes_from_midnight(local: datetime) -> float:
    minutes = local.hour * 60 + local.minute + local.second / 60
    return round(min(minutes, 1440 - minutes), 1)


def compare_days(years) -> dict:
    lunar, pillars = Tally(), Tally()
    runs: list[dict] = []  # consecutive days on which some reference gives another lunar date
    for day in all_days(years):
        ours = chinese_lunar_date(day)
        xs = (ours['year'], ours['month'], ours['day'], ours['is_leap_month'])
        noon = datetime(day.year, day.month, day.day, 12, tzinfo=CHINA)
        (y, m, d, h), _, _ = pillar_indices(noon)
        ours_pillars = (gz(y), gz(m), gz(d), gz(h))
        example = {'date': day.isoformat()}
        sx = sxtwl_lunar(day)
        lunar.check('sxtwl', xs, sx[:4], example)
        lp_lunar, lp_pillars = lunar_python_values(noon)
        lunar.check('lunar_python', xs, lp_lunar, example)
        ld = lunardate_values(day)
        if ld is not None:
            lunar.check('lunardate', xs, ld, example)
        pillars.check('sxtwl.day', ours_pillars[2], sx[4], example)
        for name, ours_value, theirs in zip(('year', 'month', 'day', 'hour'), ours_pillars, lp_pillars, strict=True):
            pillars.check('lunar_python.' + name, ours_value, theirs, {'moment': noon.isoformat()})
        # Growth stages and voids, applied to lunar_python's own pillars so that only the tables are compared.
        lp_eight, lp_stages, lp_voids = lunar_python_stages(noon)
        indices = [GZ_INDEX[text] for text in lp_eight]
        for name, index, stage, void in zip(('year', 'month', 'day', 'hour'), indices, lp_stages, lp_voids, strict=True):
            where = {'moment': noon.isoformat(), 'pillar': name, 'ganzhi': gz(index)}
            pillars.check('lunar_python.growth_stage', growth_stage(indices[2] % 10, index % 12), stage, where)
            pillars.check('lunar_python.xun_kong', xun_kong(index), void, where)
        differing = [name for name, value in (('sxtwl', sx[:4]), ('lunar_python', lp_lunar), ('lunardate', ld))
                     if value is not None and value != xs]
        if differing:
            if runs and runs[-1]['references'] == differing and (day - date.fromisoformat(runs[-1]['last'])).days == 1:
                runs[-1]['last'], runs[-1]['days'] = day.isoformat(), runs[-1]['days'] + 1
            else:
                new_moon = _new_moon_near(day)
                runs.append({'first': day.isoformat(), 'last': day.isoformat(), 'days': 1, 'references': differing,
                             'xuanshu': xs, 'sxtwl': sx[:4], 'lunar_python': lp_lunar, 'lunardate': ld,
                             'new_moon_calendar_time': new_moon.isoformat(timespec='seconds'),
                             'minutes_from_midnight': _minutes_from_midnight(new_moon)})
    return {'lunar_dates': lunar.report(), 'lunar_month_differences': runs, 'pillars_at_noon': pillars.report()}


# Names @soul-atelier/bazi gives the stars XuanShu lists under another name. It splits 阴差阳错 by sex into 阴差 (its
# female list) and 阳错 (its male list); the reference script asks for both, and together they are the twelve days.
SHENSHA_ALIASES = {'桃花': '咸池', '阴差': '阴差阳错', '阳错': '阴差阳错'}
# Stars both list under one name but place by different rules: XuanShu takes 学堂 and 词馆 from the year's 纳音 (the
# 三命通会's 正位), @soul-atelier/bazi from the day stem. They are not compared at all.
SHENSHA_OTHER_RULES = ('学堂', '词馆')
# Stars @soul-atelier/bazi does not list; they are compared with @lunisolar/plugin-char8ex only.
SHENSHA_NOT_IN_SOUL = ('十恶大败', '孤鸾', '金神')
# 红艳 in the 三命通会 differs from the table @soul-atelier/bazi follows for these stems (乙午/申, 戊子/辰, 壬巳/子).
HONG_YAN_DIFFERS = '乙戊壬'
# 太极 in the 三命通会 gives 戊 and 己 申 as well as 辰戌丑未; @soul-atelier/bazi gives them 辰戌丑未 only.
TAI_JI_DIFFERS = '戊己'
SHENSHA_COMPARED = [rule['name'] for rule in SHENSHA_RULES if rule['name'] not in SHENSHA_OTHER_RULES + SHENSHA_NOT_IN_SOUL]
# Stars only on the natal day or hour pillar: XuanShu never puts them on a luck or year pillar.
SHENSHA_NATAL_ONLY = {rule['name'] for rule in SHENSHA_RULES if rule['bases'] == ('day_pillar',) or rule['looks_at'] == 'hour_pillar'}
# The five stars taken from the transcribed 三命通会 and 渊海子平, compared with @lunisolar/plugin-char8ex under its names.
CHAR8EX_NAMES = {'天厨贵人': '天廚貴人', '十恶大败': '十惡大敗', '阴差阳错': '陰陽差錯', '孤鸾': '孤鸞', '金神': '金神'}
GU_LUAN = set(next(rule['table'] for rule in SHENSHA_RULES if rule['name'] == '孤鸾'))
JIN_SHEN_HOURS = ('乙丑', '己巳', '癸酉')


def node_lines(script: str, queries: list[dict]) -> list[dict]:
    """Run one of the Node.js reference scripts on a batch of JSON-line queries."""
    run = subprocess.run(['node', str(ROOT / 'scripts' / script)], input='\n'.join(map(json.dumps, queries)),
                         capture_output=True, text=True, check=True, env=dict(os.environ, NODE_PATH=str(EVAL_NODE_MODULES)))
    return [json.loads(line) for line in run.stdout.splitlines()]


def shensha_js(queries: list[dict]) -> list[dict]:
    """神煞 from @soul-atelier/bazi for a batch of charts; see scripts/bazi_shensha_reference.mjs."""
    return node_lines('bazi_shensha_reference.mjs', queries)


def char8ex_js(queries: list[dict]) -> list[dict]:
    """神煞 from @lunisolar/plugin-char8ex for a batch of charts; see scripts/char8ex_shensha_reference.mjs."""
    return node_lines('char8ex_shensha_reference.mjs', [{'pillars': q['pillars']} for q in queries])


def _season(branch: str) -> str:
    return next(group for group in SEASONS if branch in group)


def compare_shensha(years) -> dict:
    """XuanShu's 神煞 against @soul-atelier/bazi, one chart a day: the noon year, month and day pillars, an hour pillar
    that steps through the twelve branches from day to day, and a luck or year pillar that steps through all sixty.
    Both also move on by one with every sixty-day round of the day pillar, so each day pillar meets all twelve hours
    (all 720 day and hour pairs) and all sixty luck pillars (all 3,600 pairs); otherwise the hour branch would always
    sit at the same distance from the day branch, a 甲 day would never see 丑, 巳 or 酉, and a star read from the day
    and the hour pillar, such as 金神, would never occur.

    Both read the same bases, so the comparison covers the tables and which pillars carry each star. Where the two
    follow different rules the star is not compared: @soul-atelier/bazi also gives the five yin stems a 羊刃 (阴刃),
    reads 孤辰 and 寡宿 from the day branch as well as the year branch, also puts 魁罡 on luck and year pillars, gives
    戊 and 己 no 申 for 太极, uses another 红艳 table for 乙, 戊 and 壬, and reads 学堂 and 词馆 from the day stem.
    It reads 天厨贵人 from the day stem only, so only the places the day stem gives are compared. The same charts go
    to @lunisolar/plugin-char8ex for the five stars from the transcribed 三命通会 and 渊海子平 (``char8ex``).
    """
    charts, ours = [], []
    for day in all_days(years):
        (y, m, d, _), _, _ = pillar_indices(datetime(day.year, day.month, day.day, 12, tzinfo=CHINA))
        ordinal = day.toordinal()
        rounds = ordinal // 60  # sixty-day rounds of the day pillar; shifts the hour and the luck pillar against it
        branch = (ordinal + rounds) % 12
        hour = GZ_INDEX[STEMS[(2 * (d % 5) + branch) % 10] + BRANCHES[branch]]
        pillars = {'year': gz(y), 'month': gz(m), 'day': gz(d), 'hour': gz(hour)}
        fortune = gz((ordinal * 7 + rounds) % 60)
        natal, by_day_stem = {}, {}
        for key, stars in natal_shensha(pillars).items():
            for star in stars:
                natal.setdefault(star['name'], []).append(key)
                if any(b['basis'] == 'day_stem' for b in star['by']):
                    by_day_stem.setdefault(star['name'], []).append(key)
        fortune_stars = stars_on(fortune, natal_bases(pillars))
        charts.append({'pillars': pillars, 'fortune': fortune})
        ours.append((natal, {star['name'] for star in fortune_stars}, by_day_stem,
                     {star['name'] for star in fortune_stars if any(b['basis'] == 'day_stem' for b in star['by'])}))
    tally, skipped, others = Tally(positives=True), Counter(), set()
    for chart, (natal, fortune, by_day_stem, fortune_by_day_stem), theirs in zip(charts, ours, shensha_js(charts), strict=True):
        others |= {*theirs['natal'], *theirs['fortune']}
        reference = {SHENSHA_ALIASES.get(name, name): where for name, where in theirs['natal'].items()}
        reference_fortune = {SHENSHA_ALIASES.get(name, name) for name in theirs['fortune']}
        p = chart['pillars']
        for name in SHENSHA_COMPARED:
            if name == '羊刃' and STEMS.index(p['day'][0]) % 2:
                skipped['羊刃'] += 1
                continue
            if name in ('孤辰', '寡宿') and _season(p['day'][1]) != _season(p['year'][1]):
                skipped[name] += 1
                continue
            if name == '红艳' and {p['day'][0], p['year'][0]} & set(HONG_YAN_DIFFERS):
                skipped[name] += 1
                continue
            if name == '太极贵人' and {p['day'][0], p['year'][0]} & set(TAI_JI_DIFFERS):
                skipped[name] += 1
                continue
            example = {'pillars': p, 'star': name}
            mine, mine_fortune = (by_day_stem, fortune_by_day_stem) if name == '天厨贵人' else (natal, fortune)
            tally.check('natal.' + name, mine.get(name, []), reference.get(name, []), example)
            if name not in SHENSHA_NATAL_ONLY:
                tally.check('fortune.' + name, name in mine_fortune, name in reference_fortune, {**example, 'fortune': chart['fortune']})
    # Stars only the reference lists: XuanShu leaves out those it has no citable table for.
    return {'charts': len(charts), 'results': tally.report(), 'not_compared': dict(skipped),
            'reference_only': sorted({SHENSHA_ALIASES.get(n, n) for n in others} - {rule['name'] for rule in SHENSHA_RULES}),
            'char8ex': compare_char8ex(charts, [item[0] for item in ours])}


def compare_char8ex(charts: list[dict], natal: list[dict]) -> dict:
    """The five stars from the transcribed 三命通会 and 渊海子平 on the same charts against @lunisolar/plugin-char8ex,
    which takes 天厨贵人 from the year and the day stem like XuanShu. Where it follows another rule the chart is not
    compared for that star: it marks 孤鸾 only when the day and the hour pillar are both among the eight (XuanShu reads
    the day pillar, after 「又丙午、戊午、壬子等日」), so only the day pillar is compared and charts whose day is one of
    the eight but whose hour is not are left out; it marks 金神 on any day or hour pillar 乙丑, 己巳 or 癸酉 whatever the
    day stem (XuanShu labels the three hours on 甲 days only), so only the hour pillar is compared and 己 days with one of
    those hours are left out.
    """
    tally, skipped = Tally(positives=True), Counter()
    for chart, mine, theirs in zip(charts, natal, char8ex_js(charts), strict=True):
        p = chart['pillars']
        for name, their_name in CHAR8EX_NAMES.items():
            ours_at, theirs_at = mine.get(name, []), theirs['natal'].get(their_name, [])
            if name == '孤鸾':
                if p['day'] in GU_LUAN and p['hour'] not in GU_LUAN:
                    skipped[name] += 1
                    continue
                ours_at, theirs_at = 'day' in ours_at, 'day' in theirs_at
            elif name == '金神':
                if p['day'][0] == '己' and p['hour'] in JIN_SHEN_HOURS:
                    skipped[name] += 1
                    continue
                ours_at, theirs_at = 'hour' in ours_at, 'hour' in theirs_at
            tally.check('natal.' + name, ours_at, theirs_at, {'pillars': p, 'star': name})
    return {'charts': len(charts), 'results': tally.report(), 'not_compared': dict(skipped)}


def compare_jie_boundaries(years, offset_seconds: int = 120) -> dict:
    """Month pillar just before and just after each of the twelve jie, versus lunar_python."""
    tally = Tally()
    for year in years:
        for name, longitude, _, _ in TERMS:
            if longitude % 30 != 15:
                continue
            instant = from_jd(solar_term_jd(year, longitude))
            for side, delta in (('before', -offset_seconds), ('after', offset_seconds)):
                moment = (instant + timedelta(seconds=delta)).astimezone(CHINA)
                (y, m, _, _), _, _ = pillar_indices(moment)
                _, lp = lunar_python_values(moment)
                example = {'term': name, 'side': side, 'moment': moment.isoformat(timespec='seconds')}
                tally.check('month', gz(m), lp[1], example)
                if longitude == 315:
                    tally.check('year', gz(y), lp[0], example)
    return {'offset_seconds': offset_seconds, 'results': tally.report()}


# ---------------------------------------------------------------- instants

def _ephem_sun_longitude(moment: datetime) -> float:
    when = ephem.Date(moment.astimezone(UTC).replace(tzinfo=None))
    sun = ephem.Sun()
    sun.compute(when)
    return math.degrees(ephem.Ecliptic(ephem.Equatorial(sun.g_ra, sun.g_dec, epoch=when), epoch=when).lon)


def ephem_term(longitude: int, guess: datetime) -> datetime:
    moment = guess
    for _ in range(8):
        diff = (_ephem_sun_longitude(moment) - longitude + 180) % 360 - 180
        moment -= timedelta(days=diff / 0.98565)
        if abs(diff) < 1e-7:
            break
    return moment


def sxtwl_terms(years) -> dict[int, list[datetime]]:
    found: dict[int, list[datetime]] = {}
    for year in range(min(years) - 1, max(years) + 2):
        for item in sxtwl.getJieQiByYear(year):
            t = sxtwl.JD2DD(item.jd - 8 / 24)  # sxtwl works in Beijing time
            moment = datetime(int(t.Y), int(t.M), int(t.D), int(t.h), int(t.m), tzinfo=UTC) + timedelta(seconds=t.s)
            found.setdefault((270 + 15 * item.jqIndex) % 360, []).append(moment)
    return found


def compare_solar_terms(years) -> dict:
    reference = sxtwl_terms(years)
    rows, china_dates = [], []
    for year in years:
        for name, longitude, _, _ in TERMS:
            ours = from_jd(solar_term_jd(year, longitude))
            sx = min(reference[longitude], key=lambda t: abs((t - ours).total_seconds()))
            ep = ephem_term(longitude, ours)
            row = {'year': year, 'term': name, 'xuanshu_utc': ours.isoformat(timespec='seconds'),
                   'sxtwl': (sx - ours).total_seconds(), 'ephem': (ep - ours).total_seconds()}
            rows.append(row)
            if sx.astimezone(CHINA).date() != ours.astimezone(CHINA).date():
                china_dates.append({'year': year, 'term': name,
                                    'xuanshu_china': ours.astimezone(CHINA).isoformat(timespec='seconds'),
                                    'sxtwl_china': sx.astimezone(CHINA).isoformat(timespec='seconds')})
    worst = sorted(rows, key=lambda r: -abs(r['sxtwl']))[:EXAMPLES]
    return {'events': len(rows), 'sxtwl': split_stats(rows, 'sxtwl'), 'ephem': split_stats(rows, 'ephem'),
            'china_date_differs_from_sxtwl': china_dates,
            'worst_vs_sxtwl': [{**r, 'sxtwl': round(r['sxtwl'], 1), 'ephem': round(r['ephem'], 1)} for r in worst]}


EPHEM_PHASES = {0: ephem.next_new_moon, 90: ephem.next_first_quarter_moon,
                180: ephem.next_full_moon, 270: ephem.next_last_quarter_moon}


def compare_moon_phases(years, near_midnight_minutes: int = 10) -> dict:
    rows, near_midnight = [], []
    for year in years:
        for phase in moon_phases(year):
            ours = phase['instant'].astimezone(UTC)
            start = ephem.Date((ours - timedelta(days=2)).replace(tzinfo=None))
            theirs = EPHEM_PHASES[phase['elongation']](start).datetime().replace(tzinfo=UTC)
            rows.append({'year': year, 'ephem': (theirs - ours).total_seconds()})
            if phase['elongation'] == 0:
                local = ours.astimezone(calendar_zone(ours))
                gap = _minutes_from_midnight(local)
                if gap < near_midnight_minutes:
                    near_midnight.append({'new_moon_calendar_time': local.isoformat(timespec='seconds'),
                                          'minutes_from_midnight': gap})
    return {'events': len(rows), 'ephem': split_stats(rows, 'ephem'),
            'near_midnight_minutes': near_midnight_minutes, 'new_moons_near_china_midnight': near_midnight}


def delta_t_table() -> dict:
    return {str(year): round(swe.deltat(to_jd(datetime(year, 7, 1, tzinfo=UTC))) * 86400, 1)
            for year in (1901, 1950, 2000, 2025, 2026, 2050, 2075, 2099)}


# ---------------------------------------------------------------- Zi Wei

STAR_KEYS = {'ziweiMaj': '紫微', 'tianjiMaj': '天机', 'taiyangMaj': '太阳', 'wuquMaj': '武曲', 'tiantongMaj': '天同',
             'lianzhenMaj': '廉贞', 'tianfuMaj': '天府', 'taiyinMaj': '太阴', 'tanlangMaj': '贪狼', 'jumenMaj': '巨门',
             'tianxiangMaj': '天相', 'tianliangMaj': '天梁', 'qishaMaj': '七杀', 'pojunMaj': '破军'}
TRANSFORMED_MINOR = {'zuofuMin': '左辅', 'youbiMin': '右弼', 'wenchangMin': '文昌', 'wenquMin': '文曲'}
BRANCH_KEYS = {key + 'Earthly': BRANCHES[i] for i, key in
               enumerate(('zi', 'chou', 'yin', 'mao', 'chen', 'si', 'wu', 'wei', 'shen', 'you', 'xu', 'hai'))}


def _iztro_values(birth: datetime, gender: str, hour_index: int | None = None) -> dict:
    if hour_index is None:
        hour_index = 12 if birth.hour == 23 else (birth.hour + 1) // 2
    # fix_leap=True matches XuanShu's default: the second half of a leap month counts as the next month.
    chart = astro.by_solar(f'{birth.year}-{birth.month}-{birth.day}', hour_index, '男' if gender == 'male' else '女',
                           True, 'zh-CN').model_dump(mode='json', exclude_none=True)
    stars, transformations = {}, {}
    for palace in chart['palaces']:
        for star in palace.get('major_stars', []) + palace.get('minor_stars', []):
            name = STAR_KEYS.get(star['name']) or TRANSFORMED_MINOR.get(star['name'], star['name'])
            if star['name'] in STAR_KEYS:
                stars[name] = BRANCH_KEYS[palace['earthly_branch']]
            if star.get('mutagen'):
                transformations[name] = star['mutagen']
    lunar = chart['raw_lunar_date']
    return {'lunar': (lunar['year'], lunar['month'], lunar['day'], lunar['is_leap_month']),
            'ming': BRANCH_KEYS[chart['earthly_branch_of_soul_palace']],
            'shen': BRANCH_KEYS[chart['earthly_branch_of_body_palace']],
            'bureau': chart['five_elements_class'], 'stars': stars,
            'transformations': dict(sorted(transformations.items()))}


def _xuanshu_values(birth: datetime, gender: str, rollover: bool = False) -> dict:
    chart = calculate_ziwei(BirthInput(birth_datetime=birth.isoformat(timespec='minutes'), timezone='Asia/Shanghai',
                                       gender=gender, late_zi_day_rollover=rollover))
    stars = {}
    for palace in chart['palaces']:
        for star in palace['main_stars']:
            stars[star] = palace['branch']
    lunar = chart['lunar_date']
    return {'lunar': (lunar['year'], lunar['month'], lunar['day'], lunar['is_leap_month']),
            'ming': next(p['branch'] for p in chart['palaces'] if p['is_ming']),
            'shen': next(p['branch'] for p in chart['palaces'] if p['is_shen']),
            'bureau': chart['five_elements_bureau'], 'stars': stars,
            'transformations': dict(sorted((t['star'], t['type'][1]) for t in chart['birth_year_transformations']))}


EVAL_NODE_MODULES = ROOT / 'docs' / 'evals' / 'node_modules'
MAIN_STARS = {name for name, _ in ZIWEI_STARS + TIANFU_STARS}
IZTRO_ALIASES = {'解神': '月解'}  # iztro's 解神 is the month-based 月解; its 年解 is separate
CYCLE_KEYS = (('changsheng', 'changsheng'), ('boshi', 'boshi'), ('natal_suiqian', 'suiqian'), ('natal_jiangqian', 'jiangqian'))


def iztro_js(queries: list[dict]) -> list[dict]:
    """Charts from iztro (JavaScript) for a batch of queries; see scripts/iztro_reference.cjs."""
    run = subprocess.run(['node', str(ROOT / 'scripts' / 'iztro_reference.cjs')], input='\n'.join(map(json.dumps, queries)),
                         capture_output=True, text=True, check=True, env=dict(os.environ, NODE_PATH=str(EVAL_NODE_MODULES)))
    return [json.loads(line) for line in run.stdout.splitlines()]


def _iztro_query(birth: datetime, gender: str) -> dict:
    return {'date': f'{birth.year}-{birth.month}-{birth.day}', 'hour': 12 if birth.hour == 23 else (birth.hour + 1) // 2,
            'gender': '男' if gender == 'male' else '女'}


def _iztro_js_values(row: dict, names) -> dict:
    """Branch of each named star, and the four twelve-god cycles per branch, from one iztro (JavaScript) chart."""
    where = {IZTRO_ALIASES.get(star, star): palace['branch'] for palace in row['palaces'] for star in palace['stars']}
    return {'other_stars': {name: where.get(name) for name in names},
            'cycles': {palace['branch']: [palace[key] for _, key in CYCLE_KEYS] for palace in row['palaces']},
            'brightness': {star: level for palace in row['palaces'] for star, level in palace['brightness'].items()}}


def _xuanshu_other_values(birth: datetime, gender: str) -> dict:
    chart = calculate_ziwei(BirthInput(birth_datetime=birth.isoformat(timespec='minutes'), timezone='Asia/Shanghai', gender=gender))
    return {'other_stars': {name: branch for name, branch in chart['star_positions'].items() if name not in MAIN_STARS},
            'cycles': {p['branch']: [p['natal_cycles'].get(key) for key, _ in CYCLE_KEYS] for p in chart['palaces']},
            'brightness': {star: level for p in chart['palaces'] for star, level in p['star_brightness'].items()}}


def _sample_births(count: int, seed: int, late: bool) -> list[tuple[datetime, str]]:
    rng = random.Random(seed)
    births = []
    while len(births) < count:
        day = date(1930, 1, 1) + timedelta(days=rng.randrange((date(2049, 12, 31) - date(1930, 1, 1)).days))
        hour = 23 if late else rng.randrange(23)
        births.append((datetime(day.year, day.month, day.day, hour, rng.randrange(60)), rng.choice(('male', 'female'))))
    return births


def _iztro_keeps_month(birth: datetime) -> bool:
    """True when iztro's late-Zi index 12 and XuanShu's 23:00 rollover use different lunar months.

    iztro adds one to the day number but keeps the birth day's lunar month and skips the leap-month fix at
    index 12 (``fix_lunar_month_index`` and ``fix_lunar_day_index``); XuanShu takes the whole next lunar date.
    The two only part ways at the end of a month and in the second half of a leap month.
    """
    today, following = chinese_lunar_date(birth.date()), chinese_lunar_date(birth.date() + timedelta(days=1))
    ours = following['month'] + (1 if following['is_leap_month'] and following['day'] > 15 else 0)
    return ours != today['month']


ZIWEI_KEYS = ('lunar', 'ming', 'shen', 'bureau', 'stars', 'transformations')


def compare_ziwei(count: int, late_count: int) -> dict:
    def run(births, hour_index: int | None = None, rollover: bool = False, keys=ZIWEI_KEYS) -> dict:
        tally = Tally()
        for birth, gender in births:
            ours, theirs = _xuanshu_values(birth, gender, rollover), _iztro_values(birth, gender, hour_index)
            example = {'birth': birth.isoformat(timespec='minutes'), 'gender': gender}
            for key in keys:
                tally.check(key, ours[key], theirs[key], example)
        return tally.report()
    def run_other(births) -> tuple[dict, dict]:
        # Every other star and the four twelve-god cycles, against iztro itself (iztro-py lacks some of them).
        tally, stars = Tally(), Counter()
        for (birth, gender), row in zip(births, iztro_js([_iztro_query(*item) for item in births]), strict=True):
            ours = _xuanshu_other_values(birth, gender)
            theirs = _iztro_js_values(row, ours['other_stars'])
            example = {'birth': birth.isoformat(timespec='minutes'), 'gender': gender}
            for key in ('other_stars', 'cycles', 'brightness'):
                # Only the entries that differ go into the examples.
                differ = sorted(set(ours[key]) | set(theirs[key]), key=str)
                differ = [k for k in differ if ours[key].get(k) != theirs[key].get(k)]
                tally.check(key, {k: ours[key].get(k) for k in differ}, {k: theirs[key].get(k) for k in differ}, example)
            stars.update(name for name, branch in ours['other_stars'].items() if theirs['other_stars'][name] != branch)
        return tally.report(), {'star_count': len(ours['other_stars']), 'mismatching_stars': dict(stars.most_common())}
    main = _sample_births(count, 20261011, late=False)
    other, other_detail = run_other(main)
    late = _sample_births(late_count, 1123, late=True)
    kept = [item for item in late if _iztro_keeps_month(item[0])]
    # iztro reports the birth day's lunar date while placing stars by the next day, so the date is not compared.
    next_day_keys = tuple(key for key in ZIWEI_KEYS if key != 'lunar')
    return {
        'sample': {'births': count, 'years': '1930–2049', 'hours': '00:00–22:59', 'seed': 20261011,
                   'rules': 'clock time; second half of a leap month as the next month'},
        'results': {**run(main), **other},
        'other_stars': other_detail,
        'late_zi': {'births': late_count,
                    'note': "By default XuanShu keeps the same lunar day for 23:00-23:59 (iztro's early-Zi index 0); "
                            "with late_zi_day_rollover it takes the next day's whole lunar date. iztro's late-Zi "
                            "index 12 adds one to the day but keeps the month, so births on the last day of a month "
                            "or in the second half of a leap month are counted separately.",
                    'default_vs_iztro_same_day_zi': run(late, 0),
                    'rollover_vs_iztro_late_zi': run([item for item in late if item not in kept], 12, rollover=True,
                                                     keys=next_day_keys),
                    'iztro_keeps_month': {'births': len(kept),
                                          'examples': [item[0].isoformat(timespec='minutes') for item in kept[:EXAMPLES]],
                                          'comparison': run(kept, 12, rollover=True, keys=next_day_keys)},
                    'default_vs_iztro_late_zi': run(late, 12, keys=next_day_keys)},
    }


HOROSCOPE_LAYERS = {'decade': 'decadal', 'small_limit': 'age', 'year': 'yearly', 'month': 'monthly', 'day': 'daily', 'hour': 'hourly'}
STEM_KEYS = {key + 'Heavenly': STEMS[i] for i, key in enumerate(('jia', 'yi', 'bing', 'ding', 'wu', 'ji', 'geng', 'xin', 'ren', 'gui'))}


def _one_palace_shift(value, reference) -> bool:
    """The mismatch a one-day lunar date difference makes: the same stem and stars, the palace one step away."""
    return (value is not None and reference is not None and value[1:] == reference[1:]
            and (BRANCHES.index(value[0]) - BRANCHES.index(reference[0])) % 12 in (1, 11))


FLOW_LAYERS = ('decade', 'year', 'month', 'day', 'hour')


def _iztro_flow(item: dict) -> dict:
    """Period stars of one iztro layer by name, and the year's twelve gods by branch; palace index 0 is 寅."""
    stars = {star: BRANCHES[(i + 2) % 12] for i, names in enumerate(item['stars'] or []) for star in names}
    twelve = item['twelve'] and {BRANCHES[(i + 2) % 12]: [item['twelve']['suiqian12'][i], item['twelve']['jiangqian12'][i]]
                                 for i in range(12)}
    return {'stars': stars, 'twelve': twelve}


def compare_horoscope(count: int) -> dict:
    """Period layers (decade to hour) for random birth and target pairs: Life palace, stem, the four stars and the period stars."""
    rng = random.Random(20261012)
    tally, explained = Tally(), Counter()
    samples = []
    while len(samples) < count:
        day = date(1930, 1, 1) + timedelta(days=rng.randrange((date(2049, 12, 31) - date(1930, 1, 1)).days))
        birth = datetime(day.year, day.month, day.day, rng.randrange(23), rng.randrange(60))
        gender = rng.choice(('male', 'female'))
        target = day + timedelta(days=rng.randrange(1, 100 * 365))
        hour = rng.randrange(23)
        if target.year <= 2099:
            samples.append((birth, gender, target, hour))
    # Period stars come from iztro itself: iztro-py 0.5.0 leaves them out.
    flows = iztro_js([{**_iztro_query(birth, gender), 'target': f'{target.year}-{target.month}-{target.day}',
                       'target_hour': (hour + 1) // 2} for birth, gender, target, hour in samples])
    for (birth, gender, target, hour), flow in zip(samples, flows, strict=True):
        chart = astro.by_solar(f'{birth.year}-{birth.month}-{birth.day}', (birth.hour + 1) // 2, '男' if gender == 'male' else '女',
                               True, 'zh-CN')
        theirs = chart.horoscope(f'{target.year}-{target.month}-{target.day}', (hour + 1) // 2).model_dump(mode='json')
        ours = ziwei_horoscope(ZiweiHoroscopeRequest(birth=BirthInput(birth_datetime=birth.isoformat(timespec='minutes'), gender=gender),
                                                     target_date=target, target_time=f'{hour:02d}:30'))
        # iztro takes its lunar dates from lunar_python; in the months where that calendar differs, the day and hour
        # palaces move one step and nothing else changes. Only that exact shape counts as explained.
        lunar = chinese_lunar_date(target)
        calendar_differs = lunar_python_values(datetime(target.year, target.month, target.day, 12))[0] != (
            lunar['year'], lunar['month'], lunar['day'], lunar['is_leap_month'])
        example = {'birth': birth.isoformat(timespec='minutes'), 'gender': gender, 'target': f'{target.isoformat()}T{hour:02d}:30'}
        for key, name in HOROSCOPE_LAYERS.items():
            item, layer = theirs[name], ours['layers'][key]
            # iztro's index -1 means no palace; XuanShu lists no childhood limit (童限) either.
            reference = None if item['index'] == -1 or item['name'] == '童限' else (
                BRANCHES[(item['index'] + 2) % 12], STEM_KEYS[item['heavenly_stem']],
                [STAR_KEYS.get(star) or TRANSFORMED_MINOR.get(star, star) for star in item['mutagen']])
            value = (layer['ming_branch'], layer['stem'], [t['star'] for t in layer['transformations']]) if layer['available'] else None
            tally.check(key, value, reference, example)
            if key in ('day', 'hour') and calendar_differs and _one_palace_shift(value, reference):
                explained[key] += 1
            if key in FLOW_LAYERS and layer['available'] and reference is not None:
                theirs_flow = _iztro_flow(flow['horoscope'][name])
                ours_flow = {star['name']: star['branch'] for star in layer['stars']}
                tally.check('flow_' + key, ours_flow, theirs_flow['stars'], example)
                if key == 'year':
                    tally.check('year_twelve', {p['branch']: [p['suiqian'], p['jiangqian']] for p in layer['palaces']},
                                theirs_flow['twelve'], example)
    return {'sample': {'pairs': count, 'birth_years': '1930–2049', 'targets': 'up to 100 years after birth, through 2099',
                       'hours': '00:00–22:59', 'seed': 20261012},
            'results': tally.report(), 'lunar_python_calendar_differs': dict(explained)}


# ---------------------------------------------------------------- report

def references() -> dict:
    names = {'sxtwl': 'sxtwl', 'lunar_python': 'lunar_python', 'lunardate': 'lunardate', 'ephem': 'ephem',
             'iztro_py': 'iztro-py', 'pyswisseph': 'pyswisseph'}
    found = {key: version(dist) for key, dist in names.items()}
    return {**found, **node_references()}


# The JavaScript references, read from docs/evals/node_modules. @lunisolar/plugin-takesound is installed beside
# @lunisolar/plugin-char8ex only because the plugin imports it; nothing is compared with it.
NODE_REFERENCES = ('iztro', '@soul-atelier/bazi', '@lunisolar/plugin-char8ex')


def node_references() -> dict:
    return {name: json.loads((EVAL_NODE_MODULES / name / 'package.json').read_text(encoding='utf-8'))['version']
            for name in NODE_REFERENCES}


HOROSCOPE_LABELS = {'decade': '大限', 'small_limit': '小限', 'year': '流年', 'month': '流月（斗君）', 'day': '流日', 'hour': '流时'}
FLOW_LABELS = {'flow_decade': '大限流曜（运魁至运喜）', 'flow_year': '流年流曜（流魁至流喜、年解）', 'flow_month': '流月流曜',
               'flow_day': '流日流曜', 'flow_hour': '流时流曜', 'year_twelve': '流年岁前、将前十二神'}


def horoscope_note(horoscope: dict) -> str:
    mismatches = sum(item['mismatches'] for item in horoscope['results'].values())
    explained = sum(horoscope['lunar_python_calendar_differs'].values())
    if not mismatches:
        return '各层全部一致。'
    text = (f'共 {mismatches} 处不一致，其中 {explained} 处的目标日期落在玄枢与 lunar_python 农历日期不同的月份'
            '（iztro 的农历取自 lunar_python，见上文“逐日对照”），流日、流时随农历日数相差一宫')
    return text + ('；没有其他不一致。' if explained == mismatches else f'；另有 {mismatches - explained} 处尚未解释，清单见 JSON。')


def total(section: dict, key: str) -> tuple[int, int]:
    item = section[key]
    return item['mismatches'], item['checked']


def write_markdown(result: dict, path: Path) -> None:
    days, jie, terms, moons, ziwei = (result['days'], result['jie_boundaries'], result['solar_terms'],
                                      result['moon_phases'], result['ziwei'])
    horoscope = result['horoscope']
    observed, forecast = f'through_{LAST_OBSERVED_DELTA_T_YEAR}', f'after_{LAST_OBSERVED_DELTA_T_YEAR}'

    def agree(section, key):
        return f"{section[key]['checked'] - section[key]['mismatches']}/{section[key]['checked']}"

    def late_agreement(section):
        names = {'ming': '命宫', 'shen': '身宫', 'bureau': '五行局', 'stars': '十四主星', 'transformations': '生年四化'}
        if not any(section[key]['mismatches'] for key in names):
            return f"{'、'.join(names.values())}全部一致（{agree(section, 'stars')}）"
        return '，'.join(f'{label}一致 {agree(section, key)}' for key, label in names.items())

    def row(label, mismatches_checked):
        mismatches, checked = mismatches_checked
        return f'| {label} | {checked:,} | {mismatches:,} | {100 * (checked - mismatches) / checked:.3f}% |'

    def instant_row(label, stats):
        return (f"| {label} | {stats['count']:,} | {stats['mean_abs_seconds']} | {stats['p95_abs_seconds']} | "
                f"{stats['max_abs_seconds']} | {stats['within_60s']:,} |")

    lunar, pillars = days['lunar_dates'], days['pillars_at_noon']
    zr = ziwei['results']
    shensha = result['shensha']

    def shensha_row(name):
        natal, fortune = shensha['results']['natal.' + name], shensha['results'].get('fortune.' + name)
        tail = f"{fortune['checked']:,} | {fortune['positives']:,} | {fortune['mismatches']:,}" if fortune else '— | — | —'
        return f"| {name} | {natal['checked']:,} | {natal['positives']:,} | {natal['mismatches']:,} | {tail} |"
    char8ex = shensha['char8ex']

    def char8ex_row(name):
        item = char8ex['results']['natal.' + name]
        return (f"| {name} | {item['checked']:,} | {item['positives']:,} | {item['mismatches']:,} | "
                f"{char8ex['not_compared'].get(name, 0):,} |")
    lines = [
        '# 玄枢计算交叉核验评测',
        '',
        f"这份报告由 `scripts/eval_crosscheck.py` 生成（{result['generated']}，年份 {result['years'][0]}–{result['years'][1]}"
        f"{'，快速模式' if result['quick'] else ''}）。脚本把玄枢的历法和排盘结果与几个独立的开源库逐项对照，"
        '原始数据在 [crosscheck.json](crosscheck.json)。任何人装上 [requirements.txt](requirements.txt) 里固定版本的参考库，都能重跑并得到相同结果。',
        '',
        '参考库：' + '，'.join(f'{k} {v}' for k, v in result['references'].items()) + '。'
        '玄枢自己用 Swiss Ephemeris（Moshier 星历）计算天象，sxtwl 和 lunar_python 源自许剑伟的寿星天文历，'
        'PyEphem 基于 libastro，lunardate 是查表实现，iztro-py 是 iztro 的 Python 移植；iztro-py 没有的辅星、杂曜、十二神和流曜'
        '直接对照 iztro 原版（JavaScript，经 Node.js 运行 `scripts/iztro_reference.cjs`）；八字神煞对照 @soul-atelier/bazi'
        '（JavaScript，经 Node.js 运行 `scripts/bazi_shensha_reference.mjs`）。',
        '',
        '这只核验“算得对不对”，不评价命理解读是否应验；玄枢不对吉凶、预测准确率做任何声明。',
        '',
        '编历规则：1929 年起按东经 120°（北京时间）；1912–1928 年按北京地方平时（东经 116°25′）编历'
        '（Aslaksen, *The Mathematics of the Chinese Calendar*, 4.2、4.6 节）；1901–1911 年清朝时宪历用的是旧天文法，'
        '玄枢按现代天文与北京时间计算，不复现旧法。',
        '',
        '## 逐日对照：农历日期与四柱',
        '',
        '| 对照项 | 核对数 | 不一致 | 一致率 |',
        '| --- | ---: | ---: | ---: |',
        row('农历日期 vs sxtwl', total(lunar, 'sxtwl')),
        row('农历日期 vs lunar_python', total(lunar, 'lunar_python')),
        row('农历日期 vs lunardate', total(lunar, 'lunardate')),
        row('日柱 vs sxtwl', total(pillars, 'sxtwl.day')),
        row('年柱（正午，按立春） vs lunar_python', total(pillars, 'lunar_python.year')),
        row('月柱（正午，按节） vs lunar_python', total(pillars, 'lunar_python.month')),
        row('日柱 vs lunar_python', total(pillars, 'lunar_python.day')),
        row('时柱（正午） vs lunar_python', total(pillars, 'lunar_python.hour')),
        row('日主十二长生（四柱各一，同一四柱） vs lunar_python', total(pillars, 'lunar_python.growth_stage')),
        row('旬空（四柱各一，同一四柱） vs lunar_python', total(pillars, 'lunar_python.xun_kong')),
        '',
        '十二长生与旬空把 lunar_python 自己排出的四柱代入玄枢的规则，只比对规则表本身，不受交节时刻差异影响。',
        '',
        f"交节前后 {jie['offset_seconds']} 秒的月柱与年柱（立春）对照 lunar_python：",
        '',
        '| 对照项 | 核对数 | 不一致 | 一致率 |',
        '| --- | ---: | ---: | ---: |',
        row('交节前后月柱', total(jie['results'], 'month')),
        row('立春前后年柱', total(jie['results'], 'year')),
        '',
        '## 八字神煞对照 @soul-atelier/bazi',
        '',
        # Set only by --only-shensha, which re-runs this section and keeps the others.
        (f"这一节于 {shensha['generated']} 单独重跑，其余各节仍是 {result['generated']} 的结果。"
         if 'generated' in shensha else '') +
        f"每天一张盘，共 {shensha['charts']:,} 张：当天正午的年、月、日柱，时柱逐日轮换十二个时辰，另配一个逐日轮换六十甲子的大运或流年干支；"
        '日柱每走完一轮六十天，时辰和大运流年干支各再错开一位，所以每个日柱都配到全部十二个时辰（720 种日柱与时柱的组合）和全部六十个大运流年干支（3,600 种组合）。'
        '两边按同样的原局日干、年干、年支、日支、月支查，比较每种神煞在原局落在哪几柱（柱位完全相同才算一致），以及大运流年干支带不带它。'
        '表中「有此星」是至少一边标出该星的盘数，不一致为 0 而有此星的盘数也多，才说明这颗星确实核对过。'
        '参考库在几处与玄枢所引规则不同，这些盘上该星不比较：五阴干的羊刃（阴刃，'
        f"{shensha['not_compared'].get('羊刃', 0):,} 张盘），孤辰、寡宿兼以日支查（日支与年支不在同一方的 {shensha['not_compared'].get('孤辰', 0):,} 张盘），"
        f"大运流年上的魁罡（玄枢只看原局日柱），太极贵人在日干或年干为戊、己时（玄枢按《三命通会》原文戊己见申和辰戌丑未，参考库只取辰戌丑未，{shensha['not_compared'].get('太极贵人', 0):,} 张盘），"
        f"红艳在日干或年干为乙、戊、壬时（玄枢按《三命通会》原文乙见午、戊见子、壬见巳，参考库按今通行表乙见申、戊见辰、壬见子，{shensha['not_compared'].get('红艳', 0):,} 张盘）。"
        '学堂、词馆两边取法不同（玄枢按年柱纳音的正位，参考库按日干），不比较。'
        '天厨贵人参考库只以日干查，这里只比较玄枢由日干查出的柱位；阴差阳错参考库按男女分作阴差（坤造）、阳错（乾造）两组，参考脚本两样都取，合起来比较。'
        '十恶大败、孤鸾、金神参考库没有，只在下一节对照 @lunisolar/plugin-char8ex。',
        '',
        '| 神煞 | 原局核对 | 有此星 | 不一致 | 大运流年核对 | 有此星 | 不一致 |',
        '| --- | ---: | ---: | ---: | ---: | ---: | ---: |',
    ] + [shensha_row(name) for name in SHENSHA_COMPARED] + [
        '',
        '参考库另列、玄枢暂未收录的神煞（找到可引用的统一安法前不收）：' + '、'.join(shensha['reference_only']) + '。',
        '',
        '### 后加五种神煞对照 @lunisolar/plugin-char8ex',
        '',
        f"天厨贵人、十恶大败、阴差阳错、孤鸾、金神五种据网上公开的《三命通会》《渊海子平》录文（未注明底本），在同样的 {char8ex['charts']:,} 张盘上"
        '再对照 @lunisolar/plugin-char8ex（JavaScript，经 Node.js 运行 `scripts/char8ex_shensha_reference.mjs`；插件本来从 lunisolar 的日期排出四柱，'
        '这里把玄枢的同一组四柱直接交给它的 Char8Ex 类，两边读的是同样的干支，不用 lunisolar 本体；同时安装的 @lunisolar/plugin-takesound 只因插件引用它，不参与比较）。只比原局。'
        '天厨贵人两边都以日干、年干查，比较柱位；十恶大败、阴差阳错比较日柱。参考库在两处与玄枢所引规则不同：'
        f"孤鸾要日柱和时柱都在八个干支里才标（玄枢依原文「又丙午、戊午、壬子等日」只看日柱），只比较日柱，日柱在八日之内而时柱不在的 {char8ex['not_compared'].get('孤鸾', 0):,} 张盘不比较；"
        f"金神不论日干，日柱、时柱是乙丑、己巳、癸酉都标（玄枢依「此格六甲日为主」只标甲日的时柱），只比较时柱，己日而时柱为这三个干支的 {char8ex['not_compared'].get('金神', 0):,} 张盘不比较。"
        '十恶大败两边都是己丑，没有《渊海子平》歌诀的乙丑。',
        '',
        '| 神煞 | 原局核对 | 有此星 | 不一致 | 规则不同未比较 |',
        '| --- | ---: | ---: | ---: | ---: |',
    ] + [char8ex_row(name) for name in CHAR8EX_NAMES] + [
        '',
        '## 节气与月相时刻',
        '',
        '时刻差以秒计（参考库减玄枢）。'
        f'{LAST_OBSERVED_DELTA_T_YEAR} 年以前地球自转差 ΔT 已有观测值；之后各库用各自的 ΔT 预报，差距随年份变大。'
        '玄枢所用 Swiss Ephemeris 的 ΔT：' + '，'.join(f'{y} 年 {v} 秒' for y, v in result['delta_t_seconds'].items()) + '。',
        '',
        '| 对照项 | 事件数 | 平均差 | 95% 分位 | 最大差 | 60 秒以内 |',
        '| --- | ---: | ---: | ---: | ---: | ---: |',
        instant_row(f'节气 vs sxtwl（{result["years"][0]}–{LAST_OBSERVED_DELTA_T_YEAR}）', terms['sxtwl'][observed]),
        instant_row(f'节气 vs sxtwl（{LAST_OBSERVED_DELTA_T_YEAR + 1}–{result["years"][1]}）', terms['sxtwl'][forecast]),
        instant_row(f'节气 vs PyEphem（{result["years"][0]}–{LAST_OBSERVED_DELTA_T_YEAR}）', terms['ephem'][observed]),
        instant_row(f'节气 vs PyEphem（{LAST_OBSERVED_DELTA_T_YEAR + 1}–{result["years"][1]}）', terms['ephem'][forecast]),
        instant_row(f'月相 vs PyEphem（{result["years"][0]}–{LAST_OBSERVED_DELTA_T_YEAR}）', moons['ephem'][observed]),
        instant_row(f'月相 vs PyEphem（{LAST_OBSERVED_DELTA_T_YEAR + 1}–{result["years"][1]}）', moons['ephem'][forecast]),
        '',
        f"与 sxtwl 相比，节气落在北京时间不同日期的有 {len(terms['china_date_differs_from_sxtwl'])} 个"
        f"；朔离编历所用午夜不到 {moons['near_midnight_minutes']} 分钟的有 {len(moons['new_moons_near_china_midnight'])} 个，"
        '这些月份的初一在不同软件里容易差一天，清单见 JSON。',
        '',
        '## 紫微斗数对照 iztro',
        '',
        f"随机抽取 {ziwei['sample']['births']:,} 个出生时刻（{ziwei['sample']['years']}，{ziwei['sample']['hours']}，"
        f"种子 {ziwei['sample']['seed']}），默认规则（钟表时间，闰月后半月按下月；iztro 设 fix_leap=True）。",
        '',
        '| 对照项 | 核对数 | 不一致 | 一致率 |',
        '| --- | ---: | ---: | ---: |',
        row('农历日期', total(zr, 'lunar')),
        row('命宫', total(zr, 'ming')),
        row('身宫', total(zr, 'shen')),
        row('五行局', total(zr, 'bureau')),
        row('十四主星落宫', total(zr, 'stars')),
        row('生年四化', total(zr, 'transformations')),
        row(f"其余 {ziwei['other_stars']['star_count']} 颗辅星、杂曜落宫（iztro）", total(zr, 'other_stars')),
        row('长生、博士、岁前、将前十二神（iztro）', total(zr, 'cycles')),
        row('主星与昌曲、火铃、羊陀庙旺利陷（iztro）', total(zr, 'brightness')),
        '',
        '前六项对照 iztro-py；辅星、杂曜、十二神与亮度对照 iztro 原版，每个出生的全部星曜、全部十二神或全部亮度都相同才算一致'
        + ('。' if not ziwei['other_stars']['mismatching_stars'] else
           '；不一致的星：' + '、'.join(f'{k} {v}' for k, v in ziwei['other_stars']['mismatching_stars'].items()) + '。'),
        '',
        f"23:00–23:59 出生另抽 {ziwei['late_zi']['births']} 个。玄枢默认 23:00 不换日，用当天的农历日，"
        f"与 iztro 的“早子时”（时辰序号 0）对照，十四主星一致 {agree(ziwei['late_zi']['default_vs_iztro_same_day_zi'], 'stars')}；"
        f"选择「23:00 换日」后按次日的农历日期排，与 iztro 的“晚子时”（序号 12）对照，{late_agreement(ziwei['late_zi']['rollover_vs_iztro_late_zi'])}。"
        f"另有 {ziwei['late_zi']['iztro_keeps_month']['births']} 个出生在月末最后一天或闰月后半月：iztro 晚子时只把日数加一、"
        '不进月，也不按闰月后半月进位（源码 `fix_lunar_month_index`、`fix_lunar_day_index`），玄枢按次日完整的农历日期排，'
        f"这些出生里命宫不同的有 {ziwei['late_zi']['iztro_keeps_month']['comparison']['ming']['mismatches']} 个。"
        '晚子时算当日还是次日是流派规则的不同，两种规则玄枢都支持。',
        '',
        '## 紫微运限对照 iztro',
        '',
        f"随机抽取 {horoscope['sample']['pairs']:,} 组出生时刻与目标时刻（出生 {horoscope['sample']['birth_years']}，"
        f"目标在出生后 100 年内且不晚于 2099 年，时刻 {horoscope['sample']['hours']}，种子 {horoscope['sample']['seed']}），"
        '逐层比较运限命宫所在地支、运限天干和四化星（对照 iztro-py），以及各层的流曜和流年十二神（对照 iztro 原版，iztro-py 没有流曜）。'
        '样本都选了性别（大限、小限的顺逆取决于性别）；未到第一个大限的童限两边都不列，所以大限流曜的核对数少一些。',
        '',
        '| 运限层 | 核对数 | 不一致 | 一致率 |',
        '| --- | ---: | ---: | ---: |',
    ] + [row(label, total(horoscope['results'], key)) for key, label in HOROSCOPE_LABELS.items()] + [
        row(label, total(horoscope['results'], key)) for key, label in FLOW_LABELS.items()] + [
        '',
        horoscope_note(horoscope),
        '',
        '## 不一致的原因',
        '',
    ]
    lines += result['findings'] or ['- 没有发现不一致。']
    lines += ['', '## 评测带来的修正', ''] + ['- ' + fix['text'] for fix in FIXES]
    lines += ['', '## 重跑', '', '```', 'pip install -r requirements.txt -r docs/evals/requirements.txt',
              'npm install --prefix docs/evals', 'python scripts/eval_crosscheck.py', '```', '']
    path.write_text('\n'.join(lines), encoding='utf-8')


def findings(result: dict) -> list[str]:
    """Plain-language causes for the mismatches, filled in from the data."""
    out = []
    terms = result['solar_terms']
    observed, forecast = terms['sxtwl'][f'through_{LAST_OBSERVED_DELTA_T_YEAR}'], terms['sxtwl'][f'after_{LAST_OBSERVED_DELTA_T_YEAR}']
    if observed.get('count'):
        out.append(f"- 节气时刻：{LAST_OBSERVED_DELTA_T_YEAR} 年以前与寿星天文历最大相差 {observed['max_abs_seconds']} 秒。"
                   f"之后最大相差 {forecast.get('max_abs_seconds', 0)} 秒，来自两边对未来 ΔT 的预报不同"
                   f"（Swiss Ephemeris 预报 2026 年 ΔT 为 {result['delta_t_seconds'].get('2026')} 秒）。"
                   '只有出生或事件离交节只差这么几分钟时，月柱才可能因此不同。')
    for run in result['days']['lunar_month_differences']:
        year = int(run['first'][:4])
        span = f"{run['first']} 至 {run['last']}（{run['days']} 天）"
        moon = f"朔在 {run['new_moon_calendar_time'].replace('T', ' ')}，离午夜 {run['minutes_from_midnight']} 分钟"
        who = '、'.join(run['references'])
        if year > LAST_OBSERVED_DELTA_T_YEAR:
            out.append(f'- {span}：{moon}，{who} 与玄枢差一天。离午夜太近，要看 ΔT 预报，现在无法确定哪边对。')
        elif run['references'] == ['lunardate'] and run['minutes_from_midnight'] < 15:
            out.append(f'- {span}：{moon}。只有 lunardate 不同，sxtwl 和 lunar_python 都与玄枢一致。'
                       '旧算法容易把这样的朔算到午夜另一侧（Aslaksen 记载 1978 年以前香港、台湾历书仍沿用 1908 年的旧历法）。')
        elif run['references'] == ['lunardate']:
            out.append(f'- {span}：{moon}，按天象这一天就是初一。只有 lunardate 不同，sxtwl 和 lunar_python 都与玄枢一致，'
                       '是这份表的月份长度与天象不符。')
        else:
            out.append(f'- {span}：{moon}，{who} 与玄枢不同，尚未解释。')
    month = result['days']['pillars_at_noon'].get('lunar_python.month', {})
    for example in month.get('examples', []):
        if int(example['moment'][:4]) > LAST_OBSERVED_DELTA_T_YEAR:
            out.append(f"- {example['moment'][:10]} 正午的月柱（玄枢 {example['xuanshu']}，lunar_python {example['reference']}）："
                       '这天正午前后交节，两边的 ΔT 预报差一两分钟。')
    for item in result['solar_terms']['china_date_differs_from_sxtwl']:
        out.append(f"- {item['year']} 年{item['term']}：玄枢 {item['xuanshu_china'][:19].replace('T', ' ')}，"
                   f"sxtwl {item['sxtwl_china'][:19].replace('T', ' ')}，落在午夜两侧，同样是 ΔT 预报不同。")
    shensha = sum(item['mismatches'] for item in result['shensha']['results'].values())
    if shensha:
        out.append(f'- 八字神煞：{shensha} 处与 @soul-atelier/bazi 不同，尚未解释，清单见 JSON。')
    char8ex = sum(item['mismatches'] for item in result['shensha']['char8ex']['results'].values())
    if char8ex:
        out.append(f'- 八字神煞：{char8ex} 处与 @lunisolar/plugin-char8ex 不同，尚未解释，清单见 JSON。')
    return out


def _cause(run: dict) -> str:
    if int(run['first'][:4]) > LAST_OBSERVED_DELTA_T_YEAR:
        return 'forecast'
    if run['references'] == ['lunardate']:
        return 'old_almanac' if run['minutes_from_midnight'] < 15 else 'table'
    return 'unexplained'


def summary(result: dict) -> dict:
    """Compact, label-free summary for the web page (static/crosscheck-summary.json)."""
    days, jie, ziwei = result['days'], result['jie_boundaries']['results'], result['ziwei']
    observed, forecast = f'through_{LAST_OBSERVED_DELTA_T_YEAR}', f'after_{LAST_OBSERVED_DELTA_T_YEAR}'

    def counts(item):
        return {'checked': item['checked'], 'mismatches': item['mismatches']}

    def instants(section, reference):
        return [{'field': section, 'reference': reference, 'period': period,
                 **{k: stats[k] for k in ('count', 'mean_abs_seconds', 'p95_abs_seconds', 'max_abs_seconds')}}
                for period, stats in ((f"{result['years'][0]}–{LAST_OBSERVED_DELTA_T_YEAR}", result[section][reference][observed]),
                                      (f"{LAST_OBSERVED_DELTA_T_YEAR + 1}–{result['years'][1]}", result[section][reference][forecast]))]
    late = ziwei['late_zi']
    return {
        'generated': result['generated'], 'years': result['years'], 'references': result['references'],
        'delta_t_2026': result['delta_t_seconds'].get('2026'),
        'daily': [{'field': 'lunar', 'reference': key, **counts(days['lunar_dates'][key])} for key in ('sxtwl', 'lunar_python', 'lunardate')]
        + [{'field': 'day', 'reference': 'sxtwl', **counts(days['pillars_at_noon']['sxtwl.day'])}]
        + [{'field': name, 'reference': 'lunar_python', **counts(days['pillars_at_noon']['lunar_python.' + name])} for name in ('year', 'month', 'day', 'hour')]
        + [{'field': name, 'reference': 'lunar_python', **counts(days['pillars_at_noon']['lunar_python.' + name])} for name in ('growth_stage', 'xun_kong')]
        + [{'field': 'jie_month', 'reference': 'lunar_python', **counts(jie['month'])},
           {'field': 'jie_year', 'reference': 'lunar_python', **counts(jie['year'])}],
        'instants': instants('solar_terms', 'sxtwl') + instants('solar_terms', 'ephem') + instants('moon_phases', 'ephem'),
        'ziwei': {'births': ziwei['sample']['births'],
                  'rows': [{'field': key, 'reference': 'iztro_py', **counts(ziwei['results'][key])}
                           for key in ('lunar', 'ming', 'shen', 'bureau', 'stars', 'transformations')]
                  + [{'field': key, 'reference': 'iztro', **counts(ziwei['results'][key])} for key in ('other_stars', 'cycles', 'brightness')],
                  'other_star_count': ziwei['other_stars']['star_count'],
                  'late_zi_births': late['births'],
                  'late_zi_same_day': counts(late['default_vs_iztro_same_day_zi']['stars']),
                  'late_zi_next_day': counts(late['rollover_vs_iztro_late_zi']['stars']),
                  'late_zi_month_kept': late['iztro_keeps_month']['births']},
        'horoscope': {'pairs': result['horoscope']['sample']['pairs'],
                      'rows': [{'field': key, **counts(result['horoscope']['results'][key])} for key in HOROSCOPE_LAYERS],
                      'flow_rows': [{'field': key, **counts(result['horoscope']['results'][key])} for key in FLOW_LABELS],
                      'calendar_differs': sum(result['horoscope']['lunar_python_calendar_differs'].values()),
                      'unexplained': sum(item['mismatches'] for item in result['horoscope']['results'].values())
                      - sum(result['horoscope']['lunar_python_calendar_differs'].values())},
        'shensha': {'charts': result['shensha']['charts'], 'stars': len(SHENSHA_COMPARED),
                    **({'generated': result['shensha']['generated']} if 'generated' in result['shensha'] else {}),
                    **{part: {'checked': sum(v['checked'] for k, v in result['shensha']['results'].items() if k.startswith(part + '.')),
                              'mismatches': sum(v['mismatches'] for k, v in result['shensha']['results'].items() if k.startswith(part + '.'))}
                       for part in ('natal', 'fortune')},
                    'char8ex': {'stars': len(CHAR8EX_NAMES),
                                'natal': {'checked': sum(v['checked'] for v in result['shensha']['char8ex']['results'].values()),
                                          'mismatches': sum(v['mismatches'] for v in result['shensha']['char8ex']['results'].values())}}},
        'differences': [{'first': run['first'], 'last': run['last'], 'references': run['references'],
                         'minutes_from_midnight': run['minutes_from_midnight'], 'cause': _cause(run)}
                        for run in days['lunar_month_differences']],
        'fixes': [{'months': fix.get('months', []), 'cause': fix['cause']} for fix in FIXES],
    }


def write_outputs(result: dict, output: Path, committed: Path) -> None:
    output.mkdir(parents=True, exist_ok=True)
    (output / 'crosscheck.json').write_text(json.dumps(result, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
    write_markdown(result, output / 'README.md')
    # The page summary must stay in step with the committed report, so only a full run into docs/evals writes it.
    if not result['quick'] and output.resolve() == committed.resolve():
        (ROOT / 'static' / 'crosscheck-summary.json').write_text(
            json.dumps(summary(result), ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
    print('wrote', output / 'crosscheck.json')


def only_shensha(committed: Path) -> None:
    """Re-run the 神煞 section of the committed report, dated on its own, and keep every other section as it is."""
    result = json.loads((committed / 'crosscheck.json').read_text(encoding='utf-8'))
    if result['quick']:
        raise SystemExit('the committed report is a quick run; make a full run first')
    print('shensha…', flush=True)
    result['shensha'] = {**compare_shensha(list(range(result['years'][0], result['years'][1] + 1))),
                         'generated': date.today().isoformat()}
    result['references'].update(node_references())
    result['findings'] = findings(result)
    write_outputs(result, committed, committed)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--quick', action='store_true', help='every tenth year and a smaller Zi Wei sample')
    parser.add_argument('--output', type=Path, help='default: docs/evals, or build/evals-quick with --quick')
    parser.add_argument('--only-shensha', action='store_true',
                        help='re-run only the 神煞 section of the committed full report and rewrite its outputs')
    args = parser.parse_args()
    committed = ROOT / 'docs' / 'evals'
    if args.only_shensha:
        if args.quick or args.output:
            parser.error('--only-shensha rewrites the committed full report; it takes no --quick or --output')
        only_shensha(committed)
        return
    if astro is None or Solar is None:
        parser.error('a full run needs iztro-py and lunar_python: pip install -r docs/evals/requirements.txt')
    output = args.output or (ROOT / 'build' / 'evals-quick' if args.quick else committed)
    years = list(range(1901, 2100, 10)) + [2099] if args.quick else list(range(1901, 2100))
    result = {
        'system': 'xuanshu-crosscheck', 'generated': date.today().isoformat(), 'quick': args.quick,
        'years': [1901, 2099], 'references': references(), 'delta_t_seconds': delta_t_table(),
    }
    print('days…', flush=True)
    result['days'] = compare_days(years)
    print('jie boundaries…', flush=True)
    result['jie_boundaries'] = compare_jie_boundaries(years)
    print('solar terms…', flush=True)
    result['solar_terms'] = compare_solar_terms(years)
    print('moon phases…', flush=True)
    result['moon_phases'] = compare_moon_phases(years)
    print('shensha…', flush=True)
    result['shensha'] = compare_shensha(years)
    print('zi wei…', flush=True)
    result['ziwei'] = compare_ziwei(300 if args.quick else 3000, 50 if args.quick else 300)
    print('zi wei periods…', flush=True)
    result['horoscope'] = compare_horoscope(100 if args.quick else 1000)
    result['findings'] = findings(result)
    write_outputs(result, output, committed)


if __name__ == '__main__':
    main()
