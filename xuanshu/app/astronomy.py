"""Astronomical dates for the Chinese calendar, using Swiss Ephemeris (AGPL).

Chinese lunar calendar: new moon *local date* in Asia/Shanghai starts a month;
winter solstice lies in month 11; the first month without a principal solar
term in a 13-month sui is leap. Supports Gregorian 1901–2099.

This computes dates dynamically, not using the Korean lunar-calendar tables.
Event dates use the 120°E meridian (UTC+08), as the Chinese calendar has since
1929. From 1912 to 1928 the calendar was computed for the Beijing meridian,
116°25'E (local mean time UTC+07:45:40), so those years use it. The Qing
calendar (1901-1911) used older astronomy that is not reproduced here.
"""
from __future__ import annotations

import math
from bisect import bisect_right
from collections.abc import Sequence
from datetime import UTC, date, datetime, timedelta, timezone
from functools import lru_cache

import swisseph as swe

CHINA = timezone(timedelta(hours=8))
# Before 1929 the calendar was computed for the Beijing meridian, 116°25'E
# (Aslaksen, "The Mathematics of the Chinese Calendar", sections 4.2 and 4.6).
# Applied from 1912, the first Republican calendar year.
BEIJING_MEAN = timezone(timedelta(hours=7, minutes=45, seconds=40))
BEIJING_MERIDIAN_START = datetime(1912, 1, 1, tzinfo=BEIJING_MEAN)
BEIJING_MERIDIAN_END = datetime(1929, 1, 1, tzinfo=CHINA)
FLAG = swe.FLG_MOSEPH | swe.FLG_SPEED

# Actual 24 solar terms with tropical geocentric solar longitudes.
TERMS = (
    ("小寒", 285, 1, 5), ("大寒", 300, 1, 20),
    ("立春", 315, 2, 4), ("雨水", 330, 2, 19),
    ("惊蛰", 345, 3, 5), ("春分", 0, 3, 20),
    ("清明", 15, 4, 4), ("谷雨", 30, 4, 20),
    ("立夏", 45, 5, 5), ("小满", 60, 5, 21),
    ("芒种", 75, 6, 5), ("夏至", 90, 6, 21),
    ("小暑", 105, 7, 7), ("大暑", 120, 7, 23),
    ("立秋", 135, 8, 7), ("处暑", 150, 8, 23),
    ("白露", 165, 9, 7), ("秋分", 180, 9, 23),
    ("寒露", 195, 10, 8), ("霜降", 210, 10, 23),
    ("立冬", 225, 11, 7), ("小雪", 240, 11, 22),
    ("大雪", 255, 12, 7), ("冬至", 270, 12, 21),
)


def to_jd(value: datetime) -> float:
    dt = value.astimezone(UTC)
    hours = dt.hour + dt.minute / 60 + dt.second / 3600 + dt.microsecond / 3600000000
    return swe.julday(dt.year, dt.month, dt.day, hours)


def from_jd(jd: float) -> datetime:
    year, month, day, hours = swe.revjul(jd)
    return datetime(year, month, day, tzinfo=UTC) + timedelta(hours=hours)


def signed_degrees(degrees: float) -> float:
    return (degrees + 180) % 360 - 180


def sun_data(jd: float) -> tuple[float, float]:
    info, _ = swe.calc_ut(jd, swe.SUN, FLAG)
    return info[0], info[3]


def moon_data(jd: float) -> tuple[float, float]:
    info, _ = swe.calc_ut(jd, swe.MOON, FLAG)
    return info[0], info[3]


def sun_longitude(value: datetime) -> float:
    return sun_data(to_jd(value))[0]


# 24 terms x 203 years (1899-2101, the neighbours the lunar and jie tables reach) fit without eviction.
@lru_cache(maxsize=8192)
def solar_term_jd(year: int, longitude: int) -> float:
    rough = next((x for x in TERMS if x[1] == longitude), None)
    if rough is None:
        raise ValueError("Solar term longitude must be a multiple of 15 degrees")
    jd = to_jd(datetime(year, rough[2], rough[3], 12, tzinfo=UTC))
    for _ in range(12):
        solar, speed = sun_data(jd)
        step = signed_degrees(solar - longitude) / speed
        jd -= step
        if abs(step) < 1e-10:
            break
    return jd


def get_solar_terms(year: int) -> list[dict]:
    return [
        {"name": name, "longitude": lon, "time_china": china_time_text(from_jd(solar_term_jd(year, lon)), "seconds")}
        for name, lon, _, __ in TERMS
    ]


@lru_cache(maxsize=4096)
def new_moon_jd(k: int) -> float:
    jd = 2451550.09765 + k * 29.530588853  # Mean new moon, J2000 epoch
    for _ in range(16):
        sun, sun_speed = sun_data(jd)
        moon, moon_speed = moon_data(jd)
        step = signed_degrees(moon - sun) / (moon_speed - sun_speed)
        jd -= step
        if abs(step) < 1e-9:
            break
    return jd


def calendar_zone(moment: datetime) -> timezone:
    """The time zone whose dates the Chinese calendar used at an instant."""
    return BEIJING_MEAN if BEIJING_MERIDIAN_START <= moment < BEIJING_MERIDIAN_END else CHINA


def calendar_time(jd: float) -> datetime:
    """An event instant in the zone whose dates the Chinese calendar used then (see ``calendar_zone``)."""
    moment = from_jd(jd)
    return moment.astimezone(calendar_zone(moment))


# Said wherever a range of China calendar days with solar-term times touches 1912-1928.
BEIJING_MERIDIAN_NOTE = '1912–1928 年节气落在哪一天按当时编历所用的北京地方平时（东经 116°25′）确定，time_china 仍写北京时间（UTC+8）；交节离午夜不到一刻钟时，time_china 的日期会比所在日期晚一天。'


def beijing_meridian_notes(first: date, last: date) -> list[str]:
    """``[BEIJING_MERIDIAN_NOTE]`` when the days ``first``..``last`` reach into 1912-1928, else nothing."""
    return [BEIJING_MERIDIAN_NOTE] if first < date(1929, 1, 1) and last >= date(1912, 1, 1) else []


def china_time_text(moment: datetime, timespec: str = 'minutes') -> str:
    """An instant as China standard time text (UTC+8), as every ``time_china`` field gives it.

    For 1912-1928 the day a term is placed on still follows ``calendar_zone`` (the Beijing meridian), but its time is
    written at UTC+8 like any other year: an offset with seconds (+07:45:40) is not valid RFC 3339.
    """
    return moment.astimezone(CHINA).isoformat(timespec=timespec)


def day_calendar_zone(day: date) -> timezone:
    """The zone of a China calendar day: Beijing local mean time for 1912-1928 days, UTC+8 otherwise."""
    return BEIJING_MEAN if date(1912, 1, 1) <= day < date(1929, 1, 1) else CHINA


def _local_date(jd: float) -> date:
    return calendar_time(jd).date()


def _new_moons_between(jd_start: float, jd_end: float) -> list[float]:
    k0 = math.floor((jd_start - 2451550.09765) / 29.530588853) - 2
    k1 = math.ceil((jd_end - 2451550.09765) / 29.530588853) + 2
    return [new_moon_jd(k) for k in range(k0, k1 + 1)]


def _find_month_index(moons: Sequence[date], day: date) -> int:
    for i in range(len(moons) - 1):
        if moons[i] <= day < moons[i + 1]:
            return i
    raise ValueError(f"Could not assign date to lunar month: {day}")


# 2099-12-31 23:00-23:59 with the 23:00 day change reads the next day's lunar date.
ROLLOVER_DAY_AFTER_RANGE = date(2100, 1, 1)
# A birth early on 1901-01-01 read in solar time west of its zone's meridian can fall on a December 1900 day.
FIRST_READING_DAY = date(1900, 12, 1)


def reading_day_supported(day: date) -> bool:
    """Whether a chart's effective reading (clock or solar time) falls on a day the engines can place: 1901-2099,
    plus the December 1900 days a solar-time reading of an early-1901 birth reaches."""
    return FIRST_READING_DAY <= day and day.year <= 2099


@lru_cache(maxsize=256)
def _sui_table(prior_year: int) -> tuple[tuple[date, ...], int, int, dict[int, tuple[int, bool]]]:
    """The sui from the winter solstice of ``prior_year`` to the next one: new-moon dates (calendar zone),
    the indices of the two solstice months and the (month, is_leap) label of every month between them."""
    solstice_prev = solar_term_jd(prior_year, 270)
    solstice_next = solar_term_jd(prior_year + 1, 270)
    moons = _new_moons_between(solstice_prev - 40, solstice_next + 65)
    days = [_local_date(jd) for jd in moons]
    start = _find_month_index(days, _local_date(solstice_prev))
    end = _find_month_index(days, _local_date(solstice_next))

    # Twelve principal solar terms, starting with winter solstice, are within
    # month 11 to (but not including) the next winter-solstice month 11.
    principal_dates = []
    for year in (prior_year, prior_year + 1):
        for longitude in range(0, 360, 30):
            event = solar_term_jd(year, longitude)
            if solstice_prev <= event < solstice_next:
                principal_dates.append(_local_date(event))
    principal_dates.append(_local_date(solstice_prev))

    leap_index = None
    if end - start == 13:
        for i in range(start + 1, end):
            has_principal = any(days[i] <= x < days[i + 1] for x in principal_dates)
            if not has_principal:
                leap_index = i
                break
        if leap_index is None:
            raise ValueError("Intercalary lunar month not found for 13-month lunar year")
    elif end - start != 12:
        raise ValueError("Unexpected lunar months between solstices")

    labels = {start: (11, False)}
    month, is_leap = 11, False
    for i in range(start + 1, end + 1):
        if i == end:
            month, is_leap = 11, False
        elif i == leap_index:
            is_leap = True
        else:
            month = month % 12 + 1
            is_leap = False
        labels[i] = (month, is_leap)
    return tuple(days), start, end, labels


@lru_cache(maxsize=1024)
def _lunar_date(solar_date: date) -> dict:
    solstice_this_year = _local_date(solar_term_jd(solar_date.year, 270))
    prior_year = solar_date.year if solar_date >= solstice_this_year else solar_date.year - 1
    days, start, end, labels = _sui_table(prior_year)
    target = _find_month_index(days, solar_date)
    if not start <= target <= end:
        raise ValueError("Lunar calendar assignment failed at winter-solstice boundary")
    month, is_leap = labels[target]
    lunar_year = prior_year + (1 if month < 11 else 0)
    if target == end:
        lunar_year = prior_year + 1
    return {
        "year": lunar_year,
        "month": month,
        "day": (solar_date - days[target]).days + 1,
        "is_leap_month": is_leap,
        "month_days": (days[target + 1] - days[target]).days,
        "method": "astronomical-new-moon-beijing-116e25" if 1912 <= solar_date.year <= 1928 else "astronomical-new-moon-china-utc8",
    }


def chinese_lunar_date(solar_date: date, allow_rollover_day: bool = False, allow_december_1900: bool = False) -> dict:
    """Computes modern Chinese lunar day/month/year, including leap month.

    ``allow_rollover_day`` also accepts 2100-01-01, the day a 23:00 day change
    moves the last supported hour to; it lies in a lunar year already computed.
    ``allow_december_1900`` accepts the December 1900 days a chart's solar-time
    reading of a birth early on 1901-01-01 can fall on.
    Returns a new dict on every call; callers may change it.
    """
    if not (1901 <= solar_date.year <= 2099 or (allow_rollover_day and solar_date == ROLLOVER_DAY_AFTER_RANGE)
            or (allow_december_1900 and FIRST_READING_DAY <= solar_date < date(1901, 1, 1))):
        raise ValueError("Supported Gregorian years: 1901–2099")
    return dict(_lunar_date(solar_date))


@lru_cache(maxsize=256)
def _term_window(year: int) -> tuple[tuple[tuple[datetime, str], ...], tuple[datetime, ...]]:
    """The 72 solar terms of year-1..year+1 sorted by instant, and their instants for bisect."""
    events = tuple(sorted(
        ((from_jd(solar_term_jd(y, lon)), name) for y in (year - 1, year, year + 1) for name, lon, _, _ in TERMS),
        key=lambda item: item[0],
    ))
    return events, tuple(time for time, _ in events)


def term_neighbors(instant: datetime) -> tuple[tuple[str, datetime], tuple[str, datetime]]:
    """The latest of the 24 solar terms at or before an aware instant (inclusive) and the one after it, as
    (name, UTC instant). The one search for the current solar term."""
    events, instants = _term_window(instant.year)
    i = bisect_right(instants, instant)
    if i == 0 or i == len(events):
        raise ValueError('No previous solar term')
    (start, name), (end, following) = events[i - 1], events[i]
    return (name, start), (following, end)


@lru_cache(maxsize=1024)
def _jie_around_year(year: int) -> tuple[tuple[str, datetime], ...]:
    """The 12 solar-term month boundaries (jie), as UTC-aware instants."""
    return tuple(
        (name, from_jd(solar_term_jd(year, longitude)))
        for name, longitude, _month, _day in TERMS if longitude % 30 == 15
    )


def jie_months(year: int) -> tuple[tuple[str, datetime], ...]:
    """The 13 jie that bound the twelve solar months of a 立春 year: 立春 of `year` through 小寒 of the next, then
    the next 立春 (where the twelfth month ends)."""
    following = _jie_around_year(year + 1)
    return _jie_around_year(year)[1:] + following[:2]


@lru_cache(maxsize=256)
def _jie_window(year: int) -> tuple[tuple[tuple[str, datetime], ...], tuple[datetime, ...]]:
    """The 36 jie of year-1..year+1 sorted by instant, and their instants for bisect."""
    events = tuple(sorted(
        ((name, event) for y in (year - 1, year, year + 1) for name, event in _jie_around_year(y)),
        key=lambda item: item[1],
    ))
    return events, tuple(event for _, event in events)


def jie_neighbors(instant: datetime) -> tuple[tuple[str, datetime], tuple[str, datetime]]:
    """Find the previous/current and next 12-jie boundaries by UTC instant.

    The previous term is inclusive. Comparing against event times rather than
    flooring a rounded solar longitude avoids a wrong month at the exact jie.
    """
    if instant.tzinfo is None or instant.utcoffset() is None:
        raise ValueError('An aware datetime is required for jie comparison')
    events, instants = _jie_window(instant.year)
    i = bisect_right(instants, instant)
    if i == 0 or i == len(events):
        raise ValueError('Cannot determine solar-term month boundary')
    return events[i - 1], events[i]


_LONGITUDE_BY_NAME = {name: longitude for name, longitude, _, _ in TERMS}


def solar_month_offset(instant: datetime) -> int:
    """Zero-based Jie month since 立春; exact term instant belongs to new month."""
    previous, _ = jie_neighbors(instant)
    return ((_LONGITUDE_BY_NAME[previous[0]] - 315) % 360) // 30


def nearest_jie(birth_time: datetime) -> dict:
    """Adjacent jie boundaries; useful for auditing a BaZi month pillar."""
    previous, following = jie_neighbors(birth_time)
    return {
        'previous': {'name': previous[0], 'instant': previous[1].astimezone(birth_time.tzinfo).isoformat(timespec='seconds')},
        'next': {'name': following[0], 'instant': following[1].astimezone(birth_time.tzinfo).isoformat(timespec='seconds')},
    }
