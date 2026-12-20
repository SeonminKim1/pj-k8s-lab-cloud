"""일 집계 통합 테스트 공용 도구: 구간을 직접 넣고 닫기, `daily_usage` 읽기, 처음부터 다시 만들기.

구간은 metering 저장소를 거치지 않고 SQL로 넣는다. 집계는 구간 행만 보므로, 임의의 시각·상태를 바로 만들 수 있다.
"""

from datetime import UTC, date, datetime

from sqlalchemy import insert, select, text, update
from sqlalchemy.ext.asyncio import AsyncEngine

from src.models.db_tables import daily_usage, usage_segments
from src.models.usage_segment_models import UsageEndReason
from src.repository.daily_usage_repository import DailyUsageRepository

OWNER = "u3f9c2a1b7d0e"
DailyRow = tuple[str, date, int, int]  # (uid, 날짜, usage_ms, price_ms)


async def insert_segment(
    engine: AsyncEngine,
    *,
    uid: str,
    started_at: datetime,
    end_at: datetime,
    closed: bool = True,
    unit_price: int = 100,
    name: str = "ml-practice",
    owner_id: str = OWNER,
) -> int:
    """구간 하나를 넣고 id를 돌려준다. 열린 구간은 end_at이 마지막 확인 시각이다."""
    values = {
        "workspace_uid": uid,
        "owner_id": owner_id,
        "workspace_name": name,
        "size": "small",
        "unit_price": unit_price,
        "started_at": started_at,
        "last_seen_at": end_at,
    }
    if closed:
        values |= {
            "ended_at": end_at,
            "end_reason": UsageEndReason.STOPPED.value,
            "closed_at": datetime.now(UTC),
        }
    async with engine.begin() as connection:
        result = await connection.execute(
            insert(usage_segments).values(**values).returning(usage_segments.c.id)
        )
        return result.scalar_one()


async def touch_segment(
    engine: AsyncEngine, segment_id: int, seen_at: datetime
) -> None:
    """열린 구간의 마지막 확인 시각을 올린다."""
    async with engine.begin() as connection:
        await connection.execute(
            update(usage_segments)
            .where(usage_segments.c.id == segment_id)
            .values(last_seen_at=seen_at)
        )


async def close_segment(
    engine: AsyncEngine, segment_id: int, ended_at: datetime
) -> None:
    """열린 구간을 닫는다(metering의 닫기와 같은 세 컬럼)."""
    async with engine.begin() as connection:
        await connection.execute(
            update(usage_segments)
            .where(usage_segments.c.id == segment_id)
            .values(
                ended_at=ended_at,
                end_reason=UsageEndReason.INTERRUPTED.value,
                closed_at=datetime.now(UTC),
            )
        )


async def read_rows(engine: AsyncEngine) -> list[DailyRow]:
    """`daily_usage` 전체를 (uid, 날짜) 순서로."""
    async with engine.connect() as connection:
        result = await connection.execute(
            select(
                daily_usage.c.workspace_uid,
                daily_usage.c.usage_date,
                daily_usage.c.usage_ms,
                daily_usage.c.price_ms,
            ).order_by(daily_usage.c.workspace_uid, daily_usage.c.usage_date)
        )
        return [tuple(row) for row in result]


async def aggregate_all(repo: DailyUsageRepository, *, batch_size: int = 500) -> int:
    """마지막 배치까지 집계한다(서비스의 반복과 같다). 돈 배치 수를 돌려준다."""
    batches = 0
    while True:
        batch = await repo.aggregate_batch(batch_size=batch_size)
        assert batch is not None, "테스트에서는 잠금을 다른 쪽이 쥐지 않는다"
        batches += 1
        if batch.segments_aggregated < batch_size:
            return batches


async def rebuild(engine: AsyncEngine, repo: DailyUsageRepository) -> list[DailyRow]:
    """처음부터 다시 만든 결과. 비우기와 표시 지우기를 한 트랜잭션에서 한 뒤 집계한다(SPEC 운영 규칙)."""
    async with engine.begin() as connection:
        await connection.execute(text("TRUNCATE daily_usage"))
        await connection.execute(update(usage_segments).values(aggregated_at=None))
    await aggregate_all(repo)
    return await read_rows(engine)
