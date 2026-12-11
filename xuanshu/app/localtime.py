"""Time zone names and local clock readings: the one place that decides whether a zone exists, whether a wall-clock
reading names exactly one instant (daylight-saving gaps and repeats, and whole skipped days), and where a local
day begins."""
from __future__ import annotations

from datetime import UTC, date, datetime, time, timedelta
from typing import Annotated
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import AfterValidator


def valid_zone(value: str) -> str:
    """An IANA time zone name the server's tz database knows."""
    try:
        ZoneInfo(value)
    except (ZoneInfoNotFoundError, ValueError) as exc:
        raise ValueError(f'Unknown IANA timezone: {value}') from exc
    return value


IanaZone = Annotated[str, AfterValidator(valid_zone)]


def utc_offset(moment: datetime) -> timedelta:
    """The UTC offset of an aware datetime; every chart instant is aware, so a naive one is refused."""
    offset = moment.utcoffset()
    if offset is None:
        raise ValueError('An aware datetime is required')
    return offset


def local_time_issue(reading: datetime, zone) -> str | None:
    """Whether a naive wall-clock reading names exactly one instant in ``zone``: 'skipped' when a daylight-saving
    (or calendar) jump leaves it out, 'repeated' when a fall-back shows it twice, None when it is unambiguous."""
    local = reading.replace(tzinfo=zone, fold=0)
    if local.astimezone(UTC).astimezone(zone).replace(tzinfo=None) != reading.replace(fold=0):
        return 'skipped'
    if local.utcoffset() != local.replace(fold=1).utcoffset():
        return 'repeated'
    return None


def day_exists(day: date, zone) -> bool:
    """Whether a civil day happened in ``zone``: Samoa went from 29 to 31 December 2011. Read at local noon."""
    return datetime.combine(day, time(12), tzinfo=zone).astimezone(UTC).astimezone(zone).date() == day


def day_start(zone: ZoneInfo, day: date) -> datetime:
    """The first instant (UTC) of the local ``day``: a daylight-saving jump at midnight can skip local 00:00 (the day
    then begins at the later clock reading) or repeat it (the day begins at the first 00:00)."""
    found = []
    for fold in (0, 1):
        moment = datetime.combine(day, time(0), tzinfo=zone).replace(fold=fold).astimezone(UTC)
        if moment.astimezone(zone).date() == day:
            found.append(moment)
    if not found:
        raise ValueError(f'{day} does not exist in {zone.key}')
    return min(found)
