"""UsageService: 달 결정(기본은 `Clock`의 한국 달), 저장소 인자, 요약 연결."""

from datetime import UTC, date, datetime, timedelta, timezone

import pytest

from src.models.daily_usage_models import DailyUsage
from src.models.user_models import User
from src.services.usage_service import UsageService
from tests.fakes import FakeClock

_USER = User(
    id="u3f9c2a1b7d0e",
    email="alice@example.com",
    password_hash="hash",
    created_at=datetime(2026, 12, 1, tzinfo=UTC),
)


class FakeDailyUsageReader:
    """받은 인자를 남기고 정해 둔 행을 돌려주는 가짜 저장소."""

    def __init__(self, rows: list[DailyUsage] | None = None) -> None:
        self.rows = rows or []
        self.calls: list[tuple[str, date, date]] = []

    async def list_for_owner(
        self, *, owner_id: str, first_day: date, last_day: date
    ) -> list[DailyUsage]:
        self.calls.append((owner_id, first_day, last_day))
        return self.rows


def _service(
    now: datetime, rows: list[DailyUsage] | None = None
) -> tuple[UsageService, FakeDailyUsageReader]:
    reader = FakeDailyUsageReader(rows)
    return UsageService(repository=reader, clock=FakeClock(now)), reader


@pytest.mark.parametrize(
    ("now", "month", "first", "last"),
    [
        # 한국 달 마지막 순간과 다음 달 첫 순간(한국 자정 = UTC 전날 15시)
        (
            datetime(2026, 11, 30, 14, 59, 59, 999_000, tzinfo=UTC),
            "2026-11",
            date(2026, 11, 1),
            date(2026, 11, 30),
        ),
        (
            datetime(2026, 11, 30, 15, 0, tzinfo=UTC),
            "2026-12",
            date(2026, 12, 1),
            date(2026, 12, 31),
        ),
        # 해 넘김(UTC로는 아직 12/31)
        (
            datetime(2026, 12, 31, 15, 0, tzinfo=UTC),
            "2027-01",
            date(2027, 1, 1),
            date(2027, 1, 31),
        ),
    ],
)
async def test_default_month_is_clock_korean_month(
    now: datetime, month: str, first: date, last: date
) -> None:
    service, reader = _service(now)

    response = await service.get_month(_USER, None)

    assert response.month == month
    assert reader.calls == [(_USER.id, first, last)]


async def test_default_month_is_korean_whatever_clock_offset() -> None:
    # 뉴욕 11/30 10:30은 한국 12/1 00:30이다. 시계의 시간대와 상관없이 한국 달로 정한다.
    new_york = timezone(timedelta(hours=-5))
    service, reader = _service(datetime(2026, 11, 30, 10, 30, tzinfo=new_york))

    response = await service.get_month(_USER, None)

    assert response.month == "2026-12"
    assert reader.calls == [(_USER.id, date(2026, 12, 1), date(2026, 12, 31))]


@pytest.mark.parametrize(
    ("month", "first", "last"),
    [
        ("2026-02", date(2026, 2, 1), date(2026, 2, 28)),
        ("0001-01", date(1, 1, 1), date(1, 1, 31)),
        ("9999-12", date(9999, 12, 1), date(9999, 12, 31)),
    ],
)
async def test_given_month(month: str, first: date, last: date) -> None:
    # 현재 시각과 상관없이 고른 달을 조회한다(미래의 달도 받는다).
    service, reader = _service(datetime(2026, 12, 20, tzinfo=UTC))

    response = await service.get_month(_USER, month)

    assert response.month == month
    assert reader.calls == [(_USER.id, first, last)]


async def test_summarizes_rows() -> None:
    rows = [
        DailyUsage(
            workspace_uid="0b8e3f1a-0000-4000-8000-000000000001",
            usage_date=date(2026, 12, 2),
            owner_id=_USER.id,
            workspace_name="ml-practice",
            usage_ms=5_400_000,
            price_ms=100 * 5_400_000,
        )
    ]
    service, _ = _service(datetime(2026, 12, 20, tzinfo=UTC), rows)

    response = await service.get_month(_USER, "2026-12")

    assert (response.total.usage_ms, str(response.total.amount)) == (
        5_400_000,
        "150.00",
    )
    assert [ws.name for ws in response.workspaces] == ["ml-practice"]
