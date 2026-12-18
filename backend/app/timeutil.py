import os
from datetime import date, datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

_DEFAULT_TZ_NAME = "Asia/Kolkata"
_IST_FALLBACK = timezone(timedelta(hours=5, minutes=30))


def _load_tz():
    name = os.environ.get("HOTEL_TZ", _DEFAULT_TZ_NAME).strip() or _DEFAULT_TZ_NAME
    try:
        return ZoneInfo(name)
    except (ZoneInfoNotFoundError, KeyError):
        if name == _DEFAULT_TZ_NAME:
            return _IST_FALLBACK
        return timezone.utc


HOTEL_TZ = _load_tz()


def hotel_now() -> datetime:
    """Naive current timestamp in the hotel's timezone (matches existing naive DB columns)."""
    return datetime.now(HOTEL_TZ).replace(tzinfo=None)


def hotel_today() -> date:
    """Current calendar date in the hotel's timezone (avoids UTC midnight drift)."""
    return hotel_now().date()


def day_bounds(d: date) -> tuple[datetime, datetime]:
    """[start, end) naive datetimes covering one hotel calendar day."""
    start = datetime.combine(d, time.min)
    return start, start + timedelta(days=1)
