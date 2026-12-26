"""일 집계 다시 만들기: 기준 시간대가 코드와 다르면 지우고 한국 날짜로 다시 집계한다.

`docs/047-domain-usage-kst-day/spec.md` "다시 집계". 배포 전 UTC로 쌓인 상태는 행을 손으로 넣고 기준 행을 지워 만든다.
"""

from datetime import UTC, date, datetime, timedelta

import pytest
from sqlalchemy import delete, func, insert, select, text, update
from sqlalchemy.ext.asyncio import AsyncConnection, AsyncEngine

from src.models.db_tables import daily_usage, daily_usage_basis, usage_segments
from src.repository import daily_usage_repository
from src.repository.daily_usage_repository import DailyUsageRepository
from tests.integration.daily_usage_support import (
    OWNER,
    insert_segment,
    read_rows,
    rebuild,
)

pytestmark = pytest.mark.integration

_UID_A = "0b8e3f1a-0000-4000-8000-0000000000a1"
_UID_B = "0b8e3f1a-0000-4000-8000-0000000000b1"
_HOUR_MS = 3_600_000


def _utc(month: int, day: int, hour: int) -> datetime:
    return datetime(2026, month, day, hour, tzinfo=UTC)


@pytest.fixture
def repo(engine: AsyncEngine) -> DailyUsageRepository:
    return DailyUsageRepository(engine)


async def _pretend_utc_aggregation(engine: AsyncEngine) -> None:
    """배포 전 상태: UTC 날짜 행이 있고, 닫힌 구간은 반영 표시가 있고, 기준 행이 없다.

    11/29 행은 어느 구간의 다시 계산 범위에도 들지 않는다. 지우지 않으면 남아 이중 청구가 된다.
    """
    async with engine.begin() as connection:
        await connection.execute(
            insert(daily_usage).values(
                [
                    {
                        "workspace_uid": _UID_A,
                        "usage_date": day,
                        "owner_id": OWNER,
                        "workspace_name": "ml-practice",
                        "usage_ms": 2 * _HOUR_MS,
                        "price_ms": 100 * 2 * _HOUR_MS,
                    }
                    for day in (date(2026, 11, 29), date(2026, 11, 30))
                ]
            )
        )
        await connection.execute(
            update(usage_segments)
            .where(usage_segments.c.ended_at.is_not(None))
            .values(aggregated_at=func.now())
        )
        await connection.execute(delete(daily_usage_basis))


async def _basis(engine: AsyncEngine) -> str | None:
    async with engine.connect() as connection:
        return (
            await connection.execute(select(daily_usage_basis.c.time_zone))
        ).scalar_one_or_none()


async def _segment_totals(engine: AsyncEngine) -> dict[str, tuple[int, int]]:
    """구간에서 직접 계산한 workspace별 (Σ ms, Σ 단가 × ms). 끝은 닫힌 구간 `ended_at`, 열린 구간 `last_seen_at`."""
    end_at = func.coalesce(usage_segments.c.ended_at, usage_segments.c.last_seen_at)
    ms = func.round(func.extract("epoch", end_at - usage_segments.c.started_at) * 1000)
    async with engine.connect() as connection:
        result = await connection.execute(
            select(
                usage_segments.c.workspace_uid,
                func.sum(ms),
                func.sum(ms * usage_segments.c.unit_price),
            ).group_by(usage_segments.c.workspace_uid)
        )
        return {uid: (int(total), int(price)) for uid, total, price in result}


def _row_totals(rows: list[tuple[str, date, int, int]]) -> dict[str, tuple[int, int]]:
    totals: dict[str, tuple[int, int]] = {}
    for uid, _, usage_ms, price_ms in rows:
        usage, price = totals.get(uid, (0, 0))
        totals[uid] = (usage + usage_ms, price + price_ms)
    return totals


# UTC로 쌓인 집계를 첫 배치가 지우고 한국 날짜로 다시 만든다. 기준을 기록해 다음 배치는 다시 하지 않는다.
async def test_rebuilds_utc_rows_as_korean_dates(
    engine: AsyncEngine, repo: DailyUsageRepository
) -> None:
    # 한국 11/30 23시 ~ 12/1 01시: UTC로는 11/30 하루, 한국으로는 두 날짜.
    await insert_segment(
        engine, uid=_UID_A, started_at=_utc(11, 30, 14), end_at=_utc(11, 30, 16)
    )
    await _pretend_utc_aggregation(engine)

    batch = await repo.aggregate_batch(batch_size=500)

    assert batch is not None and batch.rebuilt
    assert await read_rows(engine) == [
        (_UID_A, date(2026, 11, 30), _HOUR_MS, 100 * _HOUR_MS),
        (_UID_A, date(2026, 12, 1), _HOUR_MS, 100 * _HOUR_MS),
    ]
    assert await _basis(engine) == "Asia/Seoul"
    again = await repo.aggregate_batch(batch_size=500)
    assert again is not None and not again.rebuilt
    assert len(await read_rows(engine)) == 2


# 배치가 1이라 닫힌 구간이 여러 배치에 걸치고 열린 구간이 섞여도, 다시 집계 결과는 처음부터 만든 결과와 같다.
# workspace마다 사용 시간·금액 원본의 합은 구간에서 직접 계산한 값과 같다(자르는 위치만 바뀐다).
async def test_rebuild_over_small_batches_matches_from_scratch(
    engine: AsyncEngine, repo: DailyUsageRepository
) -> None:
    await insert_segment(
        engine, uid=_UID_A, started_at=_utc(11, 30, 14), end_at=_utc(12, 1, 2)
    )
    await insert_segment(
        engine,
        uid=_UID_A,
        started_at=_utc(12, 1, 20),
        end_at=_utc(12, 2, 16),
        unit_price=400,
    )
    # 밀리초가 있는 끝: 합계 비교가 밀리초까지 맞는지 본다.
    await insert_segment(
        engine,
        uid=_UID_B,
        started_at=_utc(12, 2, 10),
        end_at=_utc(12, 2, 18) + timedelta(milliseconds=123),
    )
    await insert_segment(
        engine,
        uid=_UID_B,
        started_at=_utc(12, 3, 1),
        end_at=_utc(12, 4, 3),
        closed=False,
    )
    await _pretend_utc_aggregation(engine)

    flags = []
    while True:
        batch = await repo.aggregate_batch(batch_size=1)
        assert batch is not None
        flags.append(batch.rebuilt)
        if batch.segments_aggregated < 1:
            break
    rebuilt_rows = await read_rows(engine)

    assert flags[0] and not any(flags[1:])
    assert rebuilt_rows == await rebuild(engine, repo)
    assert _row_totals(rebuilt_rows) == await _segment_totals(engine)


# 지운 뒤 같은 트랜잭션에서 실패하면 지우기·표시 해제·기준 기록이 모두 되돌려져 다음 집계가 처음부터 한다.
async def test_failure_after_reset_rolls_back(
    engine: AsyncEngine, repo: DailyUsageRepository, monkeypatch: pytest.MonkeyPatch
) -> None:
    await insert_segment(
        engine, uid=_UID_A, started_at=_utc(11, 30, 14), end_at=_utc(11, 30, 16)
    )
    await _pretend_utc_aggregation(engine)
    before = await read_rows(engine)

    async def broken(*_: object, **__: object) -> None:
        raise RuntimeError("대상 고르기 실패")

    monkeypatch.setattr(daily_usage_repository, "_select_targets", broken)
    with pytest.raises(RuntimeError):
        await repo.aggregate_batch(batch_size=500)

    assert await read_rows(engine) == before
    assert await _basis(engine) is None
    async with engine.connect() as connection:
        unmarked = (
            await connection.execute(
                select(func.count()).where(usage_segments.c.aggregated_at.is_(None))
            )
        ).scalar_one()
    assert unmarked == 0

    monkeypatch.undo()
    batch = await repo.aggregate_batch(batch_size=500)
    assert batch is not None and batch.rebuilt


# 기준이 다른 시간대(예: 나중에 상수를 바꿈)여도 같은 방식으로 다시 만든다.
async def test_other_basis_also_rebuilds(
    engine: AsyncEngine, repo: DailyUsageRepository
) -> None:
    await insert_segment(
        engine, uid=_UID_A, started_at=_utc(12, 1, 1), end_at=_utc(12, 1, 2)
    )
    await _pretend_utc_aggregation(engine)
    async with engine.begin() as connection:
        await connection.execute(
            insert(daily_usage_basis).values(
                id=1, time_zone="UTC", updated_at=func.now()
            )
        )
    batch = await repo.aggregate_batch(batch_size=500)
    assert batch is not None and batch.rebuilt
    assert await _basis(engine) == "Asia/Seoul"
    assert await read_rows(engine) == [
        (_UID_A, date(2026, 12, 1), _HOUR_MS, 100 * _HOUR_MS)
    ]


# 다시 집계하는 트랜잭션만 문장 시간 제한을 올린다(전체 지우기·표시 해제가 기본 5초에 걸려 되풀이되지 않게).
# 다시 하지 않는 배치는 연결의 기본값 그대로다.
async def test_rebuild_raises_statement_timeout_only_for_its_transaction(
    engine: AsyncEngine, repo: DailyUsageRepository, monkeypatch: pytest.MonkeyPatch
) -> None:
    await insert_segment(
        engine, uid=_UID_A, started_at=_utc(12, 1, 1), end_at=_utc(12, 1, 2)
    )
    await _pretend_utc_aggregation(engine)
    async with engine.connect() as connection:
        default = (
            await connection.execute(text("SHOW statement_timeout"))
        ).scalar_one()
    seen: list[str] = []
    original = daily_usage_repository._select_targets

    async def spy(connection: AsyncConnection, batch_size: int) -> object:
        seen.append(
            (await connection.execute(text("SHOW statement_timeout"))).scalar_one()
        )
        return await original(connection, batch_size)

    monkeypatch.setattr(daily_usage_repository, "_select_targets", spy)
    first = await repo.aggregate_batch(batch_size=500)
    second = await repo.aggregate_batch(batch_size=500)

    assert first is not None and first.rebuilt
    assert second is not None and not second.rebuilt
    assert seen == [daily_usage_repository.REBUILD_STATEMENT_TIMEOUT, default]
    assert default != daily_usage_repository.REBUILD_STATEMENT_TIMEOUT
