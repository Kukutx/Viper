"""Heavenly stems, earthly branches, the sexagenary cycle and the names of lunar months and days.

The one place these tables and the two counting formulas live; every calculation imports them from here.
"""
from __future__ import annotations

# Indices: 甲 = 0 ... 癸 = 9, 子 = 0 ... 亥 = 11, and the sexagenary index 0 = 甲子 ... 59 = 癸亥.

from datetime import date

STEMS = tuple('甲乙丙丁戊己庚辛壬癸')
BRANCHES = tuple('子丑寅卯辰巳午未申酉戌亥')
SEXAGENARY = tuple(STEMS[i % 10] + BRANCHES[i % 12] for i in range(60))
_INDEX_BY_PAIR = {(i % 10, i % 12): i for i in range(60)}

# The four three-harmony groups (三合: 水 火 金 木) and the four seasonal groups (三会: 木 火 金 水) of branches, in
# the order the classical star tables list them.
TRIADS = ('申子辰', '寅午戌', '巳酉丑', '亥卯未')
SEASONS = ('寅卯辰', '巳午未', '申酉戌', '亥子丑')

LUNAR_MONTH_NAMES = ('正月', '二月', '三月', '四月', '五月', '六月', '七月', '八月', '九月', '十月', '冬月', '腊月')
LUNAR_DAY_NAMES = ('初一', '初二', '初三', '初四', '初五', '初六', '初七', '初八', '初九', '初十',
                   '十一', '十二', '十三', '十四', '十五', '十六', '十七', '十八', '十九', '二十',
                   '廿一', '廿二', '廿三', '廿四', '廿五', '廿六', '廿七', '廿八', '廿九', '三十')

# Independently verified anchor of the day count: 2000-01-01 was a 戊午 day (index 54).
DAY_ANCHOR, DAY_ANCHOR_INDEX = date(2000, 1, 1), 54
# 1984 began a sexagenary cycle: its 立春 year (and its lunar year) is 甲子.
CYCLE_START_YEAR = 1984


def sexagenary_by_pair(stem: int, branch: int) -> int:
    """The sexagenary index of a stem and a branch index of the same parity (yang with yang, yin with yin)."""
    return _INDEX_BY_PAIR[stem % 10, branch % 12]


def sexagenary_index(text: str) -> int:
    """Sexagenary index (0 = jia-zi) of a two-character stem-branch pair; ValueError if impossible."""
    if len(text) != 2 or text[0] not in STEMS or text[1] not in BRANCHES:
        raise ValueError(f'{text!r} is not a heavenly stem followed by an earthly branch')
    stem, branch = STEMS.index(text[0]), BRANCHES.index(text[1])
    if stem % 2 != branch % 2:
        raise ValueError(f'{text} never occurs: a yang stem pairs only with a yang branch')
    return sexagenary_by_pair(stem, branch)


def day_index(day: date) -> int:
    """The sexagenary index of a civil day's pillar (the day count runs unbroken through calendar reforms)."""
    return (DAY_ANCHOR_INDEX + (day - DAY_ANCHOR).days) % 60


def year_index(year: int) -> int:
    """The sexagenary index of a year's pillar; the caller chooses the year (Lichun year or lunar year)."""
    return (year - CYCLE_START_YEAR) % 60
