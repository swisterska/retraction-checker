"""Tests for grouping analyses over time for the landing page chart."""

from datetime import date, datetime, timezone

from app.services.usage_stats import build_usage_timeline, choose_granularity


def test_empty_history_has_no_points():
    assert build_usage_timeline([], today=date(2026, 11, 28)) == {
        "granularity": "day",
        "points": [],
    }


def test_first_month_is_shown_per_day_without_gaps():
    timeline = build_usage_timeline(
        [
            datetime(2026, 11, 25, 10),
            datetime(2026, 11, 25, 18),
            datetime(2026, 11, 27, tzinfo=timezone.utc),
        ],
        today=date(2026, 11, 28),
    )

    assert timeline == {
        "granularity": "day",
        "points": [
            {"start": "2026-11-25", "count": 2, "total": 2},
            {"start": "2026-11-26", "count": 0, "total": 2},
            {"start": "2026-11-27", "count": 1, "total": 3},
            {"start": "2026-11-28", "count": 0, "total": 3},
        ],
    }


def test_first_year_is_shown_per_week_starting_on_monday():
    timeline = build_usage_timeline(
        [date(2026, 10, 28), date(2026, 11, 1), date(2026, 11, 10)],
        today=date(2026, 11, 28),
    )

    assert timeline["granularity"] == "week"
    assert timeline["points"][0] == {"start": "2026-10-26", "count": 2, "total": 2}
    assert timeline["points"][-1] == {"start": "2026-11-23", "count": 0, "total": 3}
    assert len(timeline["points"]) == 5


def test_older_history_is_shown_per_month():
    timeline = build_usage_timeline(
        [date(2025, 1, 15), date(2025, 12, 31), date(2026, 11, 2)],
        today=date(2026, 11, 28),
    )

    assert timeline["granularity"] == "month"
    assert timeline["points"][0] == {"start": "2025-01-01", "count": 1, "total": 1}
    assert timeline["points"][-1] == {"start": "2026-11-01", "count": 1, "total": 3}
    assert len(timeline["points"]) == 23


def test_granularity_thresholds():
    today = date(2026, 11, 28)
    assert choose_granularity(date(2026, 10, 29), today) == "day"
    assert choose_granularity(date(2026, 10, 28), today) == "week"
    assert choose_granularity(date(2025, 11, 27), today) == "month"
