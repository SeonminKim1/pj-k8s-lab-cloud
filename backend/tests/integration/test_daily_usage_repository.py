"""DailyUsageRepository.aggregate_batch(PostgreSQL): PRD 완료 기준과 잠금·시간대.

회귀 시나리오(며칠째 열린 구간, 배치 경계, 임의 시나리오)는 `test_daily_usage_scenarios.py`.
"""

import asyncio
from collections.abc import AsyncIterator
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

import pytest
from sqlalchemy import func, insert, select, text, update
from sqlalchemy.ext.asyncio import AsyncConnection, AsyncEngine, create_async_engine

from src.core.db.postgres import connect_args
from src.models.daily_usage_models import DailyUsage, DailyUsageBatch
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

# 테스트 입력은 한국 시각으로 직접 적는다(코드의 시간대 상수를 쓰면 상수가 틀려도 통과한다).
_KST = ZoneInfo("Asia/Seoul")
pytestmark = pytest.mark.integration

_UID = "0b8e3f1a-0000-4000-8000-000000000001"
_UID2 = "0b8e3f1a-0000-4000-8000-000000000002"
_HOUR_MS = 3_600_000
# 한국 자정(날짜 경계). `_at`의 시·분은 한국 벽시계다.
_D1 = datetime(2026, 12, 1, tzinfo=_KST)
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


# 밀린 닫힌 구간을 작은 배치로 나눠 반영한다(workspace가 다르면 배치로 나뉜다). 열린 구간은 마지막 배치에서만 본다.
async def test_backlog_in_small_batches(
    engine: AsyncEngine, repo: DailyUsageRepository
) -> None:
    uids = [f"0b8e3f1a-0000-4000-8000-00000000010{i}" for i in range(5)]
    ids = [
        await insert_segment(
            engine, uid=uid, started_at=_at(_D1, hour), end_at=_at(_D1, hour, 30)
        )
        for hour, uid in enumerate(uids)
    ]
    open_id = await insert_segment(
        engine, uid=_UID2, started_at=_at(_D1, 1), end_at=_at(_D1, 2), closed=False
    )

    first = await repo.aggregate_batch(batch_size=2)
    assert first == DailyUsageBatch(segments_aggregated=2, workspaces=2, rows_written=2)
    assert [row[0] for row in await read_rows(engine)] == uids[:2]  # 열린 구간은 아직

    assert await aggregate_all(repo, batch_size=2) == 2  # 2개 → 1개(마지막)
    assert await _aggregated_ids(engine) == set(ids)
    assert open_id not in await _aggregated_ids(engine)
    rows = await read_rows(engine)
    assert rows == sorted(
        [(uid, _D1.date(), 30 * 60_000, 100 * 30 * 60_000) for uid in uids]
        + [(_UID2, _D1.date(), _HOUR_MS, 100 * _HOUR_MS)]
    )
    assert await rebuild(engine, repo) == rows


# 같은 workspace의 밀린 닫힌 구간은 배치 크기와 상관없이 한 배치에 모두 반영한다(잠금 뒤 다시 읽음).
# 배치 크기를 넘었으므로 마지막 배치가 아니다(열린 구간은 다음 배치).
async def test_same_workspace_backlog_in_one_batch(
    engine: AsyncEngine, repo: DailyUsageRepository
) -> None:
    for hour in range(5):
        await insert_segment(
            engine, uid=_UID, started_at=_at(_D1, hour), end_at=_at(_D1, hour, 30)
        )
    first = await repo.aggregate_batch(batch_size=2)
    assert first == DailyUsageBatch(segments_aggregated=5, workspaces=1, rows_written=1)
    assert await read_rows(engine) == [
        (_UID, _D1.date(), 5 * 30 * 60_000, 100 * 5 * 30 * 60_000)
    ]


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
async def ny_engine(engine: AsyncEngine) -> AsyncIterator[AsyncEngine]:
    """연결 시간대가 뉴욕인 엔진(같은 테스트 DB). `engine`이 테이블을 비운 뒤에 만든다."""
    args = connect_args(statement_timeout=True)
    args["options"] = args.get("options", "") + " -c timezone=America/New_York"
    ny = create_async_engine(DATABASE_TEST_URL, connect_args=args)
    yield ny
    await ny.dispose()


# 연결 시간대가 한국이 아니어도 한국 날짜로 자른다(뉴욕으로는 같은 날, 한국으로는 두 날짜).
async def test_uses_korean_dates_regardless_of_session_timezone(
    ny_engine: AsyncEngine,
) -> None:
    await insert_segment(
        ny_engine, uid=_UID, started_at=_at(_D1, 23), end_at=_at(_D2, 1)
    )
    await DailyUsageRepository(ny_engine).aggregate_batch(batch_size=500)
    assert await read_rows(ny_engine) == [
        (_UID, _D1.date(), _HOUR_MS, 100 * _HOUR_MS),
        (_UID, _D2.date(), _HOUR_MS, 100 * _HOUR_MS),
    ]


# 집계가 대상을 고른 뒤 metering이 열린 S1을 마지막 확인보다 이른 시각으로 닫고 S2를 열면(커밋 전),
# 집계는 workspace 잠금을 기다렸다가 커밋된 구간으로 계산한다. 잠금이 없으면 열린 S1로 기존 마지막 날짜부터만
# 계산해, 사이 날짜(day4)에 S1의 잠정 값만 남은 채 커밋된다(SPEC "workspace 잠금을 거는 이유").
async def test_waits_for_workspace_close_and_open(
    engine: AsyncEngine, repo: DailyUsageRepository
) -> None:
    day = [_D1 + timedelta(days=i) for i in range(6)]
    s1 = await insert_segment(
        engine,
        uid=_UID,
        started_at=_at(day[0], 10),
        end_at=_at(day[5], 1),
        closed=False,
    )
    await repo.aggregate_batch(batch_size=500)
    assert len(await read_rows(engine)) == 6  # day0~day5 잠정

    async with engine.connect() as holder:
        transaction = await holder.begin()
        await holder.execute(
            text("SELECT pg_advisory_xact_lock(hashtextextended(:uid, 0))"),
            {"uid": _UID},
        )
        await holder.execute(
            update(usage_segments)
            .where(usage_segments.c.id == s1)
            .values(
                ended_at=_at(day[3], 12),
                closed_at=func.clock_timestamp(),
                end_reason="interrupted",
            )
        )
        await holder.execute(
            insert(usage_segments).values(
                workspace_uid=_UID,
                owner_id=OWNER,
                workspace_name="ml-practice",
                size="small",
                unit_price=100,
                started_at=_at(day[4], 2),
                last_seen_at=_at(day[5], 6),
            )
        )
        task = asyncio.create_task(repo.aggregate_batch(batch_size=500))
        await _wait_for_advisory_waiter(holder)
        assert not task.done()
        await transaction.commit()
        assert await task is not None

    rows = await read_rows(engine)
    assert rows == await rebuild(engine, repo)
    assert [row[1] for row in rows] == [d.date() for d in day]


async def _wait_for_advisory_waiter(holder: AsyncConnection) -> None:
    """다른 연결이 holder가 쥔 advisory 잠금을 기다리기 시작할 때까지 본다(최대 2초).

    테스트 DB를 함께 쓰는 다른 대기자에 속지 않게 holder가 쥔 키로 거른다.
    """
    for _ in range(200):
        result = await holder.execute(
            text(
                "SELECT count(*) FROM pg_locks AS w"
                " JOIN pg_locks AS h ON (w.classid, w.objid, w.objsubid)"
                " = (h.classid, h.objid, h.objsubid)"
                " WHERE w.locktype = 'advisory' AND NOT w.granted"
                " AND h.locktype = 'advisory' AND h.granted"
                " AND h.pid = pg_backend_pid()"
            )
        )
        if result.scalar_one() > 0:
            return
        await asyncio.sleep(0.01)
    raise AssertionError("집계가 workspace 잠금을 기다리지 않았다")


# list_for_owner: `api-usage`의 한 달 조회(`docs/018-api-usage/spec.md` "비즈니스 로직 단계" 3).


async def _insert_day(
    engine: AsyncEngine, *, uid: str, day: date, owner_id: str = OWNER
) -> None:
    """`daily_usage` 행 하나를 직접 넣는다(조회만 확인하므로 집계를 거치지 않는다)."""
    async with engine.begin() as connection:
        await connection.execute(
            insert(daily_usage).values(
                workspace_uid=uid,
                usage_date=day,
                owner_id=owner_id,
                workspace_name="ml-practice",
                usage_ms=_HOUR_MS,
                price_ms=100 * _HOUR_MS,
            )
        )


async def test_list_for_owner_includes_month_bounds_only(
    engine: AsyncEngine, repo: DailyUsageRepository
) -> None:
    for day in [
        date(2026, 11, 30),  # 전달 마지막 날: 제외
        date(2026, 12, 1),  # 첫날: 포함
        date(2026, 12, 15),
        date(2026, 12, 31),  # 마지막 날: 포함
        date(2027, 1, 1),  # 다음 달 첫날: 제외
    ]:
        await _insert_day(engine, uid=_UID, day=day)

    rows = await repo.list_for_owner(
        owner_id=OWNER, first_day=date(2026, 12, 1), last_day=date(2026, 12, 31)
    )

    assert sorted(row.usage_date for row in rows) == [
        date(2026, 12, 1),
        date(2026, 12, 15),
        date(2026, 12, 31),
    ]
    assert rows[0] == DailyUsage(
        workspace_uid=_UID,
        usage_date=rows[0].usage_date,
        owner_id=OWNER,
        workspace_name="ml-practice",
        usage_ms=_HOUR_MS,
        price_ms=100 * _HOUR_MS,
    )


async def test_list_for_owner_excludes_other_users(
    engine: AsyncEngine, repo: DailyUsageRepository
) -> None:
    await _insert_day(engine, uid=_UID, day=date(2026, 12, 1))
    await _insert_day(
        engine, uid=_UID2, day=date(2026, 12, 1), owner_id="uother0000001"
    )

    rows = await repo.list_for_owner(
        owner_id=OWNER, first_day=date(2026, 12, 1), last_day=date(2026, 12, 31)
    )

    assert [row.workspace_uid for row in rows] == [_UID]


async def test_list_for_owner_empty(repo: DailyUsageRepository) -> None:
    rows = await repo.list_for_owner(
        owner_id=OWNER, first_day=date(9999, 12, 1), last_day=date(9999, 12, 31)
    )

    assert rows == []
