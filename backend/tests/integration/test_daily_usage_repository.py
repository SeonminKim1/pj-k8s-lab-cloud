"""DailyUsageRepository.aggregate_batch(PostgreSQL): PRD 완료 기준과 잠금·시간대.

회귀 시나리오(며칠째 열린 구간, 배치 경계, 임의 시나리오)는 `test_daily_usage_scenarios.py`.
"""

from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncEngine, create_async_engine

from src.core.db.postgres import connect_args
from src.models.daily_usage_models import DailyUsageBatch
from src.models.db_tables import daily_usage, usage_segments
from src.repository.daily_usage_repository import DailyUsageRepository
from tests.integration.daily_usage_support import (
    OWNER,
    aggregate_all,
    close_segment,
    insert_segment,
    read_rows,
    rebuild,
    touch_segment,
)
from tests.pg_test_db import DATABASE_TEST_URL

pytestmark = pytest.mark.integration

_UID = "0b8e3f1a-0000-4000-8000-000000000001"
_UID2 = "0b8e3f1a-0000-4000-8000-000000000002"
_HOUR_MS = 3_600_000
_D1 = datetime(2026, 12, 1, tzinfo=UTC)
_D2 = _D1 + timedelta(days=1)
_D3 = _D1 + timedelta(days=2)


def _at(day: datetime, hour: int, minute: int = 0) -> datetime:
    return day + timedelta(hours=hour, minutes=minute)


@pytest.fixture
def repo(engine: AsyncEngine) -> DailyUsageRepository:
    return DailyUsageRepository(engine)


async def _aggregated_ids(engine: AsyncEngine) -> set[int]:
    async with engine.connect() as connection:
        result = await connection.execute(
            select(usage_segments.c.id).where(
                usage_segments.c.aggregated_at.is_not(None)
            )
        )
        return {row[0] for row in result}


# 자정을 걸친 구간이 두 날짜로 나뉘고, 시간·금액 원본이 맞다. 이름·유저도 구간에서 온다.
async def test_splits_segment_across_midnight(
    engine: AsyncEngine, repo: DailyUsageRepository
) -> None:
    segment = await insert_segment(
        engine,
        uid=_UID,
        started_at=_at(_D1, 23),
        end_at=_at(_D2, 1, 30),
        unit_price=200,
    )
    batch = await repo.aggregate_batch(batch_size=500)
    assert batch == DailyUsageBatch(segments_aggregated=1, workspaces=1, rows_written=2)
    assert await read_rows(engine) == [
        (_UID, _D1.date(), _HOUR_MS, 200 * _HOUR_MS),
        (_UID, _D2.date(), 90 * 60_000, 200 * 90 * 60_000),
    ]
    async with engine.connect() as connection:
        owners = (
            await connection.execute(
                select(daily_usage.c.owner_id, daily_usage.c.workspace_name).distinct()
            )
        ).all()
    assert owners == [(OWNER, "ml-practice")]
    assert await _aggregated_ids(engine) == {segment}


# 두 번 돌려도 같다. 두 번째는 반영할 닫힌 구간이 없어 아무것도 쓰지 않는다.
async def test_running_twice_is_idempotent(
    engine: AsyncEngine, repo: DailyUsageRepository
) -> None:
    await insert_segment(engine, uid=_UID, started_at=_at(_D1, 10), end_at=_at(_D1, 12))
    await repo.aggregate_batch(batch_size=500)
    first = await read_rows(engine)
    assert await repo.aggregate_batch(batch_size=500) == DailyUsageBatch()
    assert await read_rows(engine) == first


# 같은 날 단가가 다른 구간은 각자의 단가로 더한다(다른 workspace는 다른 행).
async def test_mixed_unit_prices_same_day(
    engine: AsyncEngine, repo: DailyUsageRepository
) -> None:
    await insert_segment(
        engine, uid=_UID, started_at=_at(_D1, 1), end_at=_at(_D1, 2), unit_price=100
    )
    await insert_segment(
        engine, uid=_UID, started_at=_at(_D1, 3), end_at=_at(_D1, 3, 30), unit_price=400
    )
    await insert_segment(
        engine, uid=_UID2, started_at=_at(_D1, 1), end_at=_at(_D1, 2), unit_price=200
    )
    await aggregate_all(repo)
    assert await read_rows(engine) == [
        (_UID, _D1.date(), _HOUR_MS + 30 * 60_000, 100 * _HOUR_MS + 400 * 30 * 60_000),
        (_UID2, _D1.date(), _HOUR_MS, 200 * _HOUR_MS),
    ]


# 열린 구간은 마지막 확인 시각까지 잠정으로 들어가고, 확인 시각이 오르면 다시 계산하며, 닫히면 끝 시각 기준이다.
async def test_open_segment_is_provisional_until_closed(
    engine: AsyncEngine, repo: DailyUsageRepository
) -> None:
    segment = await insert_segment(
        engine, uid=_UID, started_at=_at(_D1, 10), end_at=_at(_D1, 11), closed=False
    )
    await repo.aggregate_batch(batch_size=500)
    assert await read_rows(engine) == [(_UID, _D1.date(), _HOUR_MS, 100 * _HOUR_MS)]
    assert await _aggregated_ids(engine) == set()  # 열린 구간은 표시하지 않는다

    await touch_segment(engine, segment, _at(_D1, 12))
    await repo.aggregate_batch(batch_size=500)
    assert await read_rows(engine) == [(_UID, _D1.date(), 2 * _HOUR_MS, 200 * _HOUR_MS)]

    await close_segment(engine, segment, _at(_D1, 11, 30))
    await repo.aggregate_batch(batch_size=500)
    assert await read_rows(engine) == [
        (_UID, _D1.date(), 90 * 60_000, 100 * 90 * 60_000)
    ]
    assert await _aggregated_ids(engine) == {segment}


# 열린 구간이 자정을 넘겨 잠정으로 들어갔는데 끝 시각이 자정 전이면, 닫힌 뒤 다음 날짜 행이 남지 않는다.
async def test_provisional_next_day_row_is_deleted(
    engine: AsyncEngine, repo: DailyUsageRepository
) -> None:
    segment = await insert_segment(
        engine, uid=_UID, started_at=_at(_D1, 22), end_at=_at(_D2, 1), closed=False
    )
    await repo.aggregate_batch(batch_size=500)
    assert [row[1] for row in await read_rows(engine)] == [_D1.date(), _D2.date()]

    await close_segment(engine, segment, _at(_D1, 23))
    batch = await repo.aggregate_batch(batch_size=500)
    assert batch is not None
    assert batch.rows_deleted == 1
    assert await read_rows(engine) == [(_UID, _D1.date(), _HOUR_MS, 100 * _HOUR_MS)]


# 잠정으로 들어간 열린 구간이 길이 0으로 닫혀도(metering이 끝을 시작으로 끌어올림) 그 날짜의 잠정 행이 지워진다.
async def test_provisional_row_is_deleted_when_closed_empty(
    engine: AsyncEngine, repo: DailyUsageRepository
) -> None:
    segment = await insert_segment(
        engine, uid=_UID, started_at=_at(_D1, 10), end_at=_at(_D1, 11), closed=False
    )
    await repo.aggregate_batch(batch_size=500)
    assert len(await read_rows(engine)) == 1

    await close_segment(engine, segment, _at(_D1, 10))
    batch = await repo.aggregate_batch(batch_size=500)
    assert batch is not None
    assert batch.rows_deleted == 1
    assert await read_rows(engine) == []
    assert await rebuild(engine, repo) == []


# 집계가 구간을 읽은 뒤에 커밋된 닫기도 다음 집계에 반영된다(표시가 없으므로).
async def test_close_committed_after_read_is_picked_up(
    engine: AsyncEngine, repo: DailyUsageRepository
) -> None:
    segment = await insert_segment(
        engine, uid=_UID, started_at=_at(_D1, 10), end_at=_at(_D1, 14), closed=False
    )
    async with engine.connect() as closer:
        transaction = await closer.begin()
        await closer.execute(
            text(
                "UPDATE usage_segments SET ended_at = :end, end_reason = 'stopped', "
                "closed_at = clock_timestamp() WHERE id = :id"
            ),
            {"end": _at(_D1, 11), "id": segment},
        )
        # 닫기가 커밋되기 전에 집계가 돈다: 아직 열린 구간으로 보고 잠정 계산한다.
        await repo.aggregate_batch(batch_size=500)
        assert await read_rows(engine) == [
            (_UID, _D1.date(), 4 * _HOUR_MS, 400 * _HOUR_MS)
        ]
        await transaction.commit()

    await repo.aggregate_batch(batch_size=500)
    assert await read_rows(engine) == [(_UID, _D1.date(), _HOUR_MS, 100 * _HOUR_MS)]
    assert await _aggregated_ids(engine) == {segment}


# 밀린 구간은 작은 배치를 여러 번 돌려 모두 반영된다. 열린 구간은 마지막 배치에서만 계산한다.
async def test_backlog_in_small_batches(
    engine: AsyncEngine, repo: DailyUsageRepository
) -> None:
    ids = []
    for hour in range(5):
        ids.append(
            await insert_segment(
                engine, uid=_UID, started_at=_at(_D1, hour), end_at=_at(_D1, hour, 30)
            )
        )
    open_id = await insert_segment(
        engine, uid=_UID2, started_at=_at(_D1, 1), end_at=_at(_D1, 2), closed=False
    )

    first = await repo.aggregate_batch(batch_size=2)
    assert first == DailyUsageBatch(segments_aggregated=2, workspaces=1, rows_written=1)
    assert [row[0] for row in await read_rows(engine)] == [_UID]  # 열린 구간은 아직

    assert await aggregate_all(repo, batch_size=2) == 2  # 2개 → 1개(마지막)
    assert await _aggregated_ids(engine) == set(ids)
    assert open_id not in await _aggregated_ids(engine)
    rows = await read_rows(engine)
    assert rows == [
        (_UID, _D1.date(), 5 * 30 * 60_000, 100 * 5 * 30 * 60_000),
        (_UID2, _D1.date(), _HOUR_MS, 100 * _HOUR_MS),
    ]
    assert await rebuild(engine, repo) == rows


# 길이 0인 닫힌 구간(자정에 시작)은 날짜를 만들지 않고 표시만 한다.
async def test_empty_closed_segment_is_only_marked(
    engine: AsyncEngine, repo: DailyUsageRepository
) -> None:
    segment = await insert_segment(engine, uid=_UID, started_at=_D2, end_at=_D2)
    batch = await repo.aggregate_batch(batch_size=500)
    assert batch == DailyUsageBatch(segments_aggregated=1)
    assert await read_rows(engine) == []
    assert await _aggregated_ids(engine) == {segment}


# 다른 집계가 잠금을 쥐고 있으면 아무것도 하지 않고 None. 풀리면 돈다.
async def test_skips_when_lock_is_held(
    engine: AsyncEngine, repo: DailyUsageRepository
) -> None:
    await insert_segment(engine, uid=_UID, started_at=_at(_D1, 1), end_at=_at(_D1, 2))
    async with engine.connect() as holder:
        transaction = await holder.begin()
        await holder.execute(text("SELECT pg_advisory_xact_lock(17, 1)"))
        assert await repo.aggregate_batch(batch_size=500) is None
        await transaction.rollback()
    assert await read_rows(engine) == []
    assert await repo.aggregate_batch(batch_size=500) is not None
    assert len(await read_rows(engine)) == 1


# workspace 잠금(bigint 하나)은 집계 잠금과 키 공간이 달라 막지 않는다. 비트가 같은 bigint 키((17 << 32) | 1)여도 그렇다.
async def test_workspace_lock_does_not_block(
    engine: AsyncEngine, repo: DailyUsageRepository
) -> None:
    async with engine.connect() as holder:
        transaction = await holder.begin()
        await holder.execute(
            text("SELECT pg_advisory_xact_lock((17::bigint << 32) | 1)")
        )
        assert await repo.aggregate_batch(batch_size=500) is not None
        await transaction.rollback()


@pytest.fixture
async def kst_engine(engine: AsyncEngine) -> AsyncIterator[AsyncEngine]:
    """연결 시간대가 KST인 엔진(같은 테스트 DB). `engine`이 테이블을 비운 뒤에 만든다."""
    args = connect_args(statement_timeout=True)
    args["options"] = args.get("options", "") + " -c timezone=Asia/Seoul"
    kst = create_async_engine(DATABASE_TEST_URL, connect_args=args)
    yield kst
    await kst.dispose()


# 연결 시간대가 UTC가 아니어도 UTC 날짜로 자른다(KST로 같은 날, UTC로 두 날짜).
async def test_uses_utc_dates_regardless_of_session_timezone(
    kst_engine: AsyncEngine,
) -> None:
    await insert_segment(
        kst_engine, uid=_UID, started_at=_at(_D1, 23), end_at=_at(_D2, 1)
    )
    await DailyUsageRepository(kst_engine).aggregate_batch(batch_size=500)
    assert await read_rows(kst_engine) == [
        (_UID, _D1.date(), _HOUR_MS, 100 * _HOUR_MS),
        (_UID, _D2.date(), _HOUR_MS, 100 * _HOUR_MS),
    ]
