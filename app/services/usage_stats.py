"""Group completed analyses over time for the public usage chart.

The landing page shows how the number of analyzed papers grows. The period
size follows the age of the data, so the chart stays readable as the app
gets older: days for the first month, weeks for the first year, then months.
"""

from __future__ import annotations

from datetime import date, datetime, timedelta, timezone


DAILY_UNTIL_DAYS = 31
WEEKLY_UNTIL_DAYS = 366


def _as_date(value: datetime | date) -> date:
    if isinstance(value, datetime):
        if value.tzinfo is not None:
            value = value.astimezone(timezone.utc)
        return value.date()
    return value


def _period_start(day: date, granularity: str) -> date:
    if granularity == "week":
        return day - timedelta(days=day.weekday())  # Monday
    if granularity == "month":
        return day.replace(day=1)
    return day


def _next_period(start: date, granularity: str) -> date:
    if granularity == "week":
        return start + timedelta(days=7)
    if granularity == "month":
        year, month = (start.year + 1, 1) if start.month == 12 else (start.year, start.month + 1)
        return date(year, month, 1)
    return start + timedelta(days=1)


def choose_granularity(first: date, today: date) -> str:
    """Return ``"day"``, ``"week"`` or ``"month"`` for data starting on ``first``."""
    age = (today - first).days
    if age < DAILY_UNTIL_DAYS:
        return "day"
    if age < WEEKLY_UNTIL_DAYS:
        return "week"
    return "month"


def build_usage_timeline(timestamps, today: date | None = None) -> dict:
    """Count analyses per period and the running total up to each period.

    Args:
        timestamps: When each analysis finished (datetimes or dates).
        today: The last day to show; defaults to today in UTC.

    Returns:
        dict: ``granularity`` and ``points``, a list of
        ``{"start": "YYYY-MM-DD", "count": int, "total": int}`` without gaps,
        from the first period with data up to the current one.
    """
    today = today or datetime.now(timezone.utc).date()
    days = sorted(_as_date(value) for value in timestamps if value is not None)
    if not days:
        return {"granularity": "day", "points": []}

    granularity = choose_granularity(days[0], today)
    counts: dict[date, int] = {}
    for day in days:
        start = _period_start(day, granularity)
        counts[start] = counts.get(start, 0) + 1

    points = []
    total = 0
    current = _period_start(days[0], granularity)
    last = max(_period_start(today, granularity), max(counts))
    while current <= last:
        count = counts.get(current, 0)
        total += count
        points.append({"start": current.isoformat(), "count": count, "total": total})
        current = _next_period(current, granularity)

    return {"granularity": granularity, "points": points}
