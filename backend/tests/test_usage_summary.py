"""사용량 합계 순수 함수: 달 경계, 금액 변환, 한 달 요약(`docs/018-api-usage/spec.md`)."""

from datetime import date
from decimal import Decimal

import pytest

from src.models.daily_usage_models import DailyUsage
from src.services.usage_summary import month_bounds, summarize_month, to_amount

_OWNER = "u3f9c2a1b7d0e"
_UID_A = "0b8e3f1a-0000-4000-8000-00000000000a"
_UID_B = "0b8e3f1a-0000-4000-8000-00000000000b"
_UID_C = "0b8e3f1a-0000-4000-8000-00000000000c"
_HOUR_MS = 3_600_000


def _row(
    uid: str, day: date, *, usage_ms: int, price_ms: int, name: str = "ml-practice"
) -> DailyUsage:
    return DailyUsage(
        workspace_uid=uid,
        usage_date=day,
        owner_id=_OWNER,
        workspace_name=name,
        usage_ms=usage_ms,
        price_ms=price_ms,
    )


@pytest.mark.parametrize(
    ("year", "month", "last"),
    [
        (2026, 2, 28),
        (2028, 2, 29),  # 윤년
        (2026, 4, 30),
        (2026, 12, 31),
        (9999, 12, 31),  # 다음 달 1일을 만들면 넘친다
        (1, 1, 31),
    ],
)
def test_month_bounds(year: int, month: int, last: int) -> None:
    assert month_bounds(year, month) == (date(year, month, 1), date(year, month, last))


@pytest.mark.parametrize(
    ("price_ms", "amount"),
    [
        (0, "0.00"),  # 0원도 두 자리
        (100 * _HOUR_MS, "100.00"),  # 딱 떨어져도 두 자리
        (18_000, "0.01"),  # 0.005원 → 반올림해 올림(ROUND_HALF_UP)
        (17_999, "0.00"),  # 0.0049997원 → 버림
        (1, "0.00"),
        (9_223_372_036_854_775_807, "2562047788015.22"),  # BIGINT 최대
    ],
)
def test_to_amount(price_ms: int, amount: str) -> None:
    result = to_amount(price_ms)
    assert str(result) == amount
    assert result == Decimal(amount)


def test_empty_month_fills_zero_days() -> None:
    response = summarize_month([], year=2026, month=2)

    assert response.month == "2026-02"
    assert response.total.usage_ms == 0
    assert str(response.total.amount) == "0.00"
    assert [day.date for day in response.days] == [
        date(2026, 2, d) for d in range(1, 29)
    ]
    assert all(day.usage_ms == 0 and str(day.amount) == "0.00" for day in response.days)
    assert response.workspaces == []


def test_sums_days_across_workspaces() -> None:
    rows = [
        _row(_UID_A, date(2026, 12, 2), usage_ms=_HOUR_MS, price_ms=100 * _HOUR_MS),
        _row(
            _UID_B,
            date(2026, 12, 2),
            usage_ms=_HOUR_MS // 2,
            price_ms=200 * (_HOUR_MS // 2),
            name="other",
        ),
        _row(_UID_A, date(2026, 12, 3), usage_ms=_HOUR_MS, price_ms=100 * _HOUR_MS),
    ]

    response = summarize_month(rows, year=2026, month=12)

    assert len(response.days) == 31
    day2, day3 = response.days[1], response.days[2]
    assert (day2.date, day2.usage_ms, str(day2.amount)) == (
        date(2026, 12, 2),
        _HOUR_MS * 3 // 2,
        "200.00",
    )
    assert (day3.usage_ms, str(day3.amount)) == (_HOUR_MS, "100.00")
    assert response.days[0].usage_ms == 0
    assert (response.total.usage_ms, str(response.total.amount)) == (
        _HOUR_MS * 5 // 2,
        "300.00",
    )


def test_same_name_different_uid_are_separate() -> None:
    # 지우고 같은 이름으로 다시 만든 workspace: 이름은 같고 uid가 다르다.
    rows = [
        _row(_UID_A, date(2026, 12, 3), usage_ms=_HOUR_MS, price_ms=100 * _HOUR_MS),
        _row(_UID_A, date(2026, 12, 5), usage_ms=_HOUR_MS, price_ms=100 * _HOUR_MS),
        _row(_UID_B, date(2026, 12, 20), usage_ms=_HOUR_MS, price_ms=100 * _HOUR_MS),
    ]

    response = summarize_month(rows, year=2026, month=12)

    assert [
        (ws.name, ws.first_date, ws.last_date, ws.usage_ms, str(ws.amount))
        for ws in response.workspaces
    ] == [
        ("ml-practice", date(2026, 12, 3), date(2026, 12, 5), 2 * _HOUR_MS, "200.00"),
        ("ml-practice", date(2026, 12, 20), date(2026, 12, 20), _HOUR_MS, "100.00"),
    ]


def test_workspaces_order() -> None:
    # 금액 내림차순 → 첫 날짜 → 이름 → uid. 입력 순서와 상관없다.
    rows = [
        _row(_UID_C, date(2026, 12, 1), usage_ms=1, price_ms=100, name="b"),
        _row(_UID_B, date(2026, 12, 1), usage_ms=1, price_ms=100, name="a"),
        _row(_UID_A, date(2026, 12, 9), usage_ms=1, price_ms=100, name="a"),
        _row(
            "0b8e3f1a-0000-4000-8000-000000000001",
            date(2026, 12, 9),
            usage_ms=1,
            price_ms=999,
            name="z",
        ),
        # 이름·첫 날짜·금액이 같으면 uid 순서
        _row(
            "0b8e3f1a-0000-4000-8000-000000000000",
            date(2026, 12, 1),
            usage_ms=1,
            price_ms=100,
            name="b",
        ),
    ]

    response = summarize_month(rows, year=2026, month=12)

    assert [(ws.name, ws.first_date.day) for ws in response.workspaces] == [
        ("z", 9),
        ("a", 1),
        ("b", 1),  # uid ...000
        ("b", 1),  # uid ...00c
        ("a", 9),
    ]
    assert [ws.amount for ws in response.workspaces][:1] == [to_amount(999)]


def test_rounds_once_after_integer_sum() -> None:
    # 0.004원(14,400)이 날짜·workspace마다 하나씩: 하나씩 반올림하면 모두 0.00원이다.
    # 월 합계는 정수 합 43,200 → 0.012원 → 0.01원. 반올림한 금액(0.00)을 더했다면 0.00원이다.
    piece = 14_400
    rows = [
        _row(_UID_A, date(2026, 12, 1), usage_ms=1, price_ms=piece, name="a"),
        _row(_UID_B, date(2026, 12, 2), usage_ms=1, price_ms=piece, name="b"),
        _row(_UID_C, date(2026, 12, 3), usage_ms=1, price_ms=piece, name="c"),
    ]

    response = summarize_month(rows, year=2026, month=12)

    assert [str(day.amount) for day in response.days[:3]] == ["0.00"] * 3
    assert [str(ws.amount) for ws in response.workspaces] == ["0.00"] * 3
    assert str(response.total.amount) == "0.01"


def test_day_and_workspace_sums_can_differ_from_total() -> None:
    # 0.005원(18,000)이 날짜·workspace마다 하나씩: 각각 0.01원으로 올림, 합은 0.02원.
    # 월 합계는 정수 합 36,000 → 0.01원. 반올림한 금액끼리 더하지 않으므로 1원 미만 차이가 난다.
    rows = [
        _row(_UID_A, date(2026, 12, 1), usage_ms=1, price_ms=18_000),
        _row(_UID_B, date(2026, 12, 2), usage_ms=1, price_ms=18_000, name="b"),
    ]

    response = summarize_month(rows, year=2026, month=12)

    day_sum = sum(day.amount for day in response.days)
    ws_sum = sum(ws.amount for ws in response.workspaces)
    assert day_sum == ws_sum == Decimal("0.02")
    assert response.total.amount == Decimal("0.01")


@pytest.mark.parametrize(
    ("year", "month", "text"), [(1, 1, "0001-01"), (9999, 12, "9999-12")]
)
def test_month_text_is_rebuilt(year: int, month: int, text: str) -> None:
    assert summarize_month([], year=year, month=month).month == text
