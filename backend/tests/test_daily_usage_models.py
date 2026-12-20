"""집계 순수 함수: 날짜 자르기, 다시 계산할 날짜 범위, 날짜별 합산(`docs/017-component-billing-daily/spec.md`)."""

from datetime import UTC, date, datetime, timedelta, timezone

import pytest

from src.models.daily_usage_models import (
    DailyUsage,
    DailyUsageBatch,
    UsageSpan,
    recompute_range,
    span_dates,
    split_by_utc_day,
    sum_days,
)

_HOUR_MS = 3_600_000
_DAY_MS = 24 * _HOUR_MS
_D1 = date(2026, 12, 1)
_D2 = date(2026, 12, 2)
_D3 = date(2026, 12, 3)
_D5 = date(2026, 12, 5)


def _at(day: date, hour: int = 0, minute: int = 0, ms: int = 0) -> datetime:
    """UTC 시각."""
    return datetime(day.year, day.month, day.day, hour, minute, tzinfo=UTC) + timedelta(
        milliseconds=ms
    )


def _span(
    started_at: datetime,
    end_at: datetime,
    *,
    closed: bool = True,
    unit_price: int = 100,
    uid: str = "uid-1",
) -> UsageSpan:
    return UsageSpan(
        id=1,
        workspace_uid=uid,
        owner_id="u1",
        workspace_name="nb",
        unit_price=unit_price,
        started_at=started_at,
        end_at=end_at,
        closed=closed,
    )


# --- 자르기 ---


def test_split_within_one_day() -> None:
    pieces = split_by_utc_day(
        started_at=_at(_D1, 10), end_at=_at(_D1, 11, ms=1), unit_price=100
    )
    assert pieces == {_D1: (_HOUR_MS + 1, 100 * (_HOUR_MS + 1))}


def test_split_across_midnight() -> None:
    pieces = split_by_utc_day(
        started_at=_at(_D1, 23), end_at=_at(_D2, 1, 30), unit_price=200
    )
    assert pieces == {
        _D1: (_HOUR_MS, 200 * _HOUR_MS),
        _D2: (90 * 60_000, 200 * 90 * 60_000),
    }


# 가운데 날짜는 하루 전체다.
def test_split_over_several_days() -> None:
    pieces = split_by_utc_day(
        started_at=_at(_D1, 12), end_at=_at(_D3, 6), unit_price=100
    )
    assert pieces == {
        _D1: (12 * _HOUR_MS, 100 * 12 * _HOUR_MS),
        _D2: (_DAY_MS, 100 * _DAY_MS),
        _D3: (6 * _HOUR_MS, 100 * 6 * _HOUR_MS),
    }


# 자정에 정확히 끝나면 다음 날짜를 만들지 않는다.
def test_split_ending_exactly_at_midnight() -> None:
    pieces = split_by_utc_day(started_at=_at(_D1, 22), end_at=_at(_D2), unit_price=100)
    assert pieces == {_D1: (2 * _HOUR_MS, 100 * 2 * _HOUR_MS)}


@pytest.mark.parametrize("end_offset_ms", [0, -5])
def test_split_empty_span(end_offset_ms: int) -> None:
    start = _at(_D1, 10)
    end = start + timedelta(milliseconds=end_offset_ms)
    assert split_by_utc_day(started_at=start, end_at=end, unit_price=100) == {}


# 다른 시간대로 들어와도 UTC 날짜로 자른다(KST 09:00 = UTC 자정).
def test_split_uses_utc_dates() -> None:
    kst = timezone(timedelta(hours=9))
    pieces = split_by_utc_day(
        started_at=datetime(2026, 12, 2, 8, tzinfo=kst),
        end_at=datetime(2026, 12, 2, 10, tzinfo=kst),
        unit_price=100,
    )
    assert pieces == {_D1: (_HOUR_MS, 100 * _HOUR_MS), _D2: (_HOUR_MS, 100 * _HOUR_MS)}


def test_naive_time_is_rejected() -> None:
    with pytest.raises(ValueError):
        split_by_utc_day(
            started_at=datetime(2026, 12, 1, 10),
            end_at=_at(_D1, 11),
            unit_price=100,
        )


# --- 날짜 범위 ---


def test_span_dates_end_minus_one_ms() -> None:
    assert span_dates(started_at=_at(_D1, 22), end_at=_at(_D2)) == (_D1, _D1)
    assert span_dates(started_at=_at(_D1, 22), end_at=_at(_D2, ms=1)) == (_D1, _D2)


# 자정에 시작한 길이 0 구간은 끝 − 1ms가 시작보다 앞서 범위가 거꾸로 된다 → 날짜 없음.
def test_span_dates_reversed_range() -> None:
    assert span_dates(started_at=_at(_D2), end_at=_at(_D2)) is None


def test_range_closed_span_from_its_start() -> None:
    closed = _span(_at(_D1, 10), _at(_D3, 5))
    assert recompute_range(targets=[closed], existing_last=None) == (_D1, _D3)
    assert recompute_range(targets=[closed], existing_last=_D2) == (_D1, _D3)


def test_range_open_span_without_rows_from_its_start() -> None:
    open_span = _span(_at(_D1, 10), _at(_D3, 5), closed=False)
    assert recompute_range(targets=[open_span], existing_last=None) == (_D1, _D3)


# 며칠째 열린 구간은 앞선 집계가 쓴 마지막 날짜부터만 계산한다.
def test_range_open_span_from_last_existing_row() -> None:
    open_span = _span(_at(_D1, 10), _at(_D5, 5), closed=False)
    assert recompute_range(targets=[open_span], existing_last=_D3) == (_D3, _D5)


# 잠정 값이 줄어 기존 행이 끝보다 늦으면 그 날짜까지 다시 계산한다(남은 행을 지운다).
def test_range_extends_to_existing_rows_after_end() -> None:
    closed = _span(_at(_D1, 10), _at(_D2, 23, 59))
    assert recompute_range(targets=[closed], existing_last=_D3) == (_D1, _D3)


def test_range_mixes_closed_and_open_targets() -> None:
    closed = _span(_at(_D1, 10), _at(_D2, 1))
    open_span = _span(_at(_D3, 2), _at(_D5, 1), closed=False)
    assert recompute_range(targets=[open_span, closed], existing_last=_D3) == (_D1, _D5)


# 앞 구간의 잠정 행이 열린 구간의 마지막 날짜보다 뒤에 남아 있어도(시작 후보가 자기 끝보다 늦음)
# 끝에 기존 최대 날짜가 들어가 범위는 거꾸로 되지 않고, 그 날짜까지 다시 계산한다.
def test_range_open_span_before_existing_rows() -> None:
    open_span = _span(_at(_D1, 10), _at(_D2, 5), closed=False)
    assert recompute_range(targets=[open_span], existing_last=_D3) == (_D3, _D3)


# 잠정으로 들어갔던 구간이 길이 0으로 닫히면(끝을 시작으로 끌어올림) 시작 날짜부터 기존 행까지 다시 계산한다.
def test_range_empty_closed_span_covers_existing_rows() -> None:
    empty = _span(_at(_D1, 10), _at(_D1, 10))
    assert recompute_range(targets=[empty], existing_last=_D1) == (_D1, _D1)
    assert recompute_range(targets=[empty], existing_last=_D2) == (_D1, _D2)


# 날짜를 만들지 않는 구간만 있으면 계산할 날짜가 없다(닫힌 구간 표시만 한다).
def test_range_none_when_only_empty_spans() -> None:
    empty = _span(_at(_D2), _at(_D2))
    assert recompute_range(targets=[empty], existing_last=_D1) is None
    open_empty = _span(_at(_D2), _at(_D2), closed=False)  # last_seen = started = 자정
    assert recompute_range(targets=[open_empty], existing_last=_D1) is None
    assert recompute_range(targets=[], existing_last=_D1) is None


# --- 날짜별 합산 ---


# 같은 날 단가가 다른 구간은 각자의 단가로 더한다.
def test_sum_days_mixed_prices() -> None:
    small = _span(_at(_D1, 1), _at(_D1, 2), unit_price=100)
    large = _span(_at(_D1, 3), _at(_D1, 3, 30), unit_price=400)
    assert sum_days(spans=[small, large], first=_D1, last=_D1) == [
        DailyUsage(
            workspace_uid="uid-1",
            usage_date=_D1,
            owner_id="u1",
            workspace_name="nb",
            usage_ms=_HOUR_MS + 30 * 60_000,
            price_ms=100 * _HOUR_MS + 400 * 30 * 60_000,
        )
    ]


# 범위 밖 조각은 빼고, 사용 시간 0인 날짜는 행을 만들지 않는다.
def test_sum_days_keeps_only_range_and_nonzero() -> None:
    long_span = _span(_at(_D1, 12), _at(_D3, 6))
    empty = _span(_at(_D3, 7), _at(_D3, 7))
    rows = sum_days(spans=[long_span, empty], first=_D2, last=_D5)
    assert [(row.usage_date, row.usage_ms) for row in rows] == [
        (_D2, _DAY_MS),
        (_D3, 6 * _HOUR_MS),
    ]


def test_sum_days_empty() -> None:
    assert sum_days(spans=[], first=_D1, last=_D2) == []


def test_sum_days_rejects_mixed_workspaces() -> None:
    with pytest.raises(ValueError):
        sum_days(
            spans=[
                _span(_at(_D1, 1), _at(_D1, 2)),
                _span(_at(_D1, 3), _at(_D1, 4), uid="uid-2"),
            ],
            first=_D1,
            last=_D1,
        )


def test_batch_plus() -> None:
    total = DailyUsageBatch(segments_aggregated=1, workspaces=2, rows_written=3).plus(
        DailyUsageBatch(segments_aggregated=4, rows_deleted=5)
    )
    assert total == DailyUsageBatch(
        segments_aggregated=5, workspaces=2, rows_written=3, rows_deleted=5
    )
