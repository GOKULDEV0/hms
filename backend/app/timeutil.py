import os
import re
from datetime import date, datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

_DEFAULT_TZ_NAME = "Asia/Kolkata"
_IST_FALLBACK = timezone(timedelta(hours=5, minutes=30))
_HHMM_RE = re.compile(r"^([01]\d|2[0-3]):([0-5]\d)$")

# Cached day cutoff ("HH:MM"), default noon (12:00 PM) per hotel convention.
_day_cutoff_str: str = "12:00"


def _load_tz():
    name = os.environ.get("HOTEL_TZ", _DEFAULT_TZ_NAME).strip() or _DEFAULT_TZ_NAME
    try:
        return ZoneInfo(name)
    except (ZoneInfoNotFoundError, KeyError):
        if name == _DEFAULT_TZ_NAME:
            return _IST_FALLBACK
        return timezone.utc


HOTEL_TZ = _load_tz()


def validate_hhmm(value: str | None) -> str | None:
    if not value:
        return None
    s = value.strip()
    if _HHMM_RE.match(s):
        return s
    return None


def parse_hhmm(value: str | None, fallback: time = time(12, 0)) -> time:
    s = validate_hhmm(value)
    if not s:
        return fallback
    hh, mm = map(int, s.split(":"))
    return time(hh, mm)


def set_day_cutoff(hhmm: str | None) -> None:
    global _day_cutoff_str
    valid = validate_hhmm(hhmm)
    if valid:
        _day_cutoff_str = valid


def get_day_cutoff_str() -> str:
    return _day_cutoff_str


def get_day_cutoff() -> time:
    return parse_hhmm(_day_cutoff_str, fallback=time(12, 0))


def hotel_now() -> datetime:
    """Naive current timestamp in the hotel's timezone (matches existing naive DB columns)."""
    return datetime.now(HOTEL_TZ).replace(tzinfo=None)


def hotel_today(cutoff: time | None = None, now: datetime | None = None) -> date:
    """Current hotel business date respecting the configured day cutoff time.

    For example, with cutoff 12:00 (noon), 2026-12-20 11:30 belongs to 2026-12-19,
    while 2026-12-20 12:00 or later belongs to 2026-12-20.
    """
    current = now or hotel_now()
    cut = cutoff if cutoff is not None else get_day_cutoff()
    if current.time() < cut:
        return current.date() - timedelta(days=1)
    return current.date()


def day_bounds(d: date, cutoff: time | None = None) -> tuple[datetime, datetime]:
    """[start, end) naive datetimes covering one hotel business day."""
    cut = cutoff if cutoff is not None else get_day_cutoff()
    start = datetime.combine(d, cut)
    return start, start + timedelta(days=1)
