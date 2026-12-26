"""일 집계 회귀 시나리오(PostgreSQL): 여러 번 나눠 집계한 결과가 처음부터 다시 만든 결과와 같다.

날짜 범위를 줄이는 최적화(열린 구간은 기존 마지막 날짜부터, 배치마다 일부 구간만)가 틀리면 여기서 걸린다.
기대값은 두 가지로 확인한다: 구간 전체를 순수 함수로 합친 값(`_expected_rows`)과 `rebuild`(표시를 지우고 다시 집계).
"""

import random
from collections import defaultdict
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

import pytest
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncEngine

from src.models.daily_usage_models import UsageSpan, span_dates, sum_days
from src.models.db_tables import usage_segments
from src.repository.daily_usage_repository import DailyUsageRepository
from tests.integration.daily_usage_support import (
    DailyRow,
    aggregate_all,
    close_segment,
    insert_segment,
    read_rows,
    rebuild,
    touch_segment,
)

# 테스트 입력은 한국 시각으로 직접 적는다(코드의 시간대 상수를 쓰면 상수가 틀려도 통과한다).
_KST = ZoneInfo("Asia/Seoul")
pytestmark = pytest.mark.integration

_UID = "0b8e3f1a-0000-4000-8000-000000000001"
_FILLER = "0b8e3f1a-0000-4000-8000-0000000000ff"
_D1 = datetime(2026, 12, 1, tzinfo=_KST)


def _day(n: int, hour: int = 0) -> datetime:
    """D1에서 n일 뒤 hour시(한국 시각)."""
    return _D1 + timedelta(days=n, hours=hour)


@pytest.fixture
def repo(engine: AsyncEngine) -> DailyUsageRepository:
    return DailyUsageRepository(engine)


async def _expected_rows(engine: AsyncEngine) -> list[DailyRow]:
    """구간 전체를 workspace별로 처음부터 합친 값(집계의 증분 규칙을 거치지 않는다)."""
    end_at = func.coalesce(usage_segments.c.ended_at, usage_segments.c.last_seen_at)
    async with engine.connect() as connection:
        result = await connection.execute(
            select(
                usage_segments.c.id,
                usage_segments.c.workspace_uid,
                usage_segments.c.owner_id,
                usage_segments.c.workspace_name,
                usage_segments.c.unit_price,
                usage_segments.c.started_at,
                end_at.label("end_at"),
                usage_segments.c.ended_at.is_not(None).label("closed"),
            )
        )
        spans = [UsageSpan.model_validate(dict(row._mapping)) for row in result]
    by_uid: dict[str, list[UsageSpan]] = defaultdict(list)
    for span in spans:
        by_uid[span.workspace_uid].append(span)
    rows: list[DailyRow] = []
    for uid in sorted(by_uid):
        dates = [
            d
            for span in by_uid[uid]
            if (d := span_dates(started_at=span.started_at, end_at=span.end_at))
        ]
        if not dates:
            continue
        first = min(d[0] for d in dates)
        last = max(d[1] for d in dates)
        rows += [
            (row.workspace_uid, row.usage_date, row.usage_ms, row.price_ms)
            for row in sum_days(spans=by_uid[uid], first=first, last=last)
        ]
    return rows


# 며칠째 열린 구간이 여러 번의 집계에 걸쳐 마지막 확인 시각만 올라가도, 앞 날짜 행이 처음부터 다시 만든 결과와 같다.
async def test_long_open_segment_over_several_runs(
    engine: AsyncEngine, repo: DailyUsageRepository
) -> None:
    segment = await insert_segment(
        engine, uid=_UID, started_at=_day(0, 10), end_at=_day(0, 11), closed=False
    )
    for seen in (_day(1, 3), _day(1, 4), _day(3, 5), _day(3, 20), _day(4, 1)):
        await touch_segment(engine, segment, seen)
        await aggregate_all(repo)
        assert await read_rows(engine) == await _expected_rows(engine)
    rows = await read_rows(engine)
    assert [row[1] for row in rows] == [_day(n).date() for n in range(5)]
    assert await rebuild(engine, repo) == rows


# 배치 경계 반례(SPEC "열린 구간을 마지막 배치에서만 보는 이유"): 열린 S1이 day4까지 잠정으로 들어간 뒤
# day2에 닫히고 S2가 day3에 열렸는데, S1이 뒤 배치로 밀려도 최종 결과가 같다. 그 사이 행은 이전 값으로 남는다.
async def test_batch_boundary_with_closed_segment_in_later_batch(
    engine: AsyncEngine, repo: DailyUsageRepository
) -> None:
    fillers = [
        await insert_segment(
            engine,
            uid=_FILLER,
            started_at=_day(0, hour),
            end_at=_day(0, hour) + timedelta(minutes=30),
        )
        for hour in (1, 2)
    ]
    s1 = await insert_segment(
        engine, uid=_UID, started_at=_day(0, 10), end_at=_day(4, 1), closed=False
    )
    await aggregate_all(repo)
    provisional = [row for row in await read_rows(engine) if row[0] == _UID]
    assert len(provisional) == 5  # day0~day4

    # 밀린 상태를 만든다: 앞 id의 닫힌 구간 둘을 다시 반영 안 된 것으로 돌린다.
    async with engine.begin() as connection:
        await connection.execute(
            update(usage_segments)
            .where(usage_segments.c.id.in_(fillers))
            .values(aggregated_at=None)
        )
    await close_segment(engine, s1, _day(2, 12))
    await insert_segment(
        engine, uid=_UID, started_at=_day(3, 2), end_at=_day(4, 6), closed=False
    )

    # 채워진 배치는 열린 구간을 보지 않는다. 이 배치에서 열린 S2를 계산하면(day4부터) day3이 S1의 잠정 값만 남아
    # 아래 단언이 깨진다. 최종 결과는 어느 쪽이든 같아서 이 중간 단언만 이 반례를 잡는다.
    first = await repo.aggregate_batch(batch_size=2)
    assert first is not None
    assert first.segments_aggregated == 2
    assert [row for row in await read_rows(engine) if row[0] == _UID] == provisional

    await aggregate_all(repo, batch_size=2)
    rows = await read_rows(engine)
    assert rows == await _expected_rows(engine)
    assert await rebuild(engine, repo) == rows


# 임의 시나리오: 여러 workspace에서 열기·확인·닫기(정상, 이른 끝, 길이 0)와 부분 집계를 섞는다.
# 완전히 집계할 때마다 처음부터 합친 값과 같고, 마지막에는 rebuild 결과와도 같다.
@pytest.mark.parametrize("seed", [1, 2, 3, 4])
async def test_random_scenario_matches_rebuild(
    engine: AsyncEngine, repo: DailyUsageRepository, seed: int
) -> None:
    rng = random.Random(seed)
    uids = [f"0b8e3f1a-0000-4000-8000-00000000{n:04d}" for n in range(3)]
    open_segments: dict[
        str, tuple[int, datetime, datetime]
    ] = {}  # uid → (id, 시작, 마지막 확인)
    floor = {
        uid: _D1 for uid in uids
    }  # 다음 구간이 시작할 수 있는 가장 이른 시각(겹치지 않게)
    now = _D1
    for _ in range(150):
        now += timedelta(
            minutes=rng.choice([0, 7, 45, 180, 600, 1500]),
            milliseconds=rng.randrange(1000),
        )
        uid = rng.choice(uids)
        action = rng.random()
        if uid not in open_segments:
            start = max(now, floor[uid])
            segment = await insert_segment(
                engine,
                uid=uid,
                started_at=start,
                end_at=start,
                closed=False,
                unit_price=rng.choice([100, 200, 400]),
            )
            open_segments[uid] = (segment, start, start)
        elif action < 0.5:
            segment, start, _ = open_segments[uid]
            await touch_segment(engine, segment, now)
            open_segments[uid] = (segment, start, now)
        else:
            segment, start, seen = open_segments.pop(uid)
            kind = rng.random()
            if kind < 0.6:
                ended = seen  # 끝을 몰라 마지막 확인 시각
            elif kind < 0.85:
                ended = (
                    start + (seen - start) * rng.random()
                )  # Ready를 잃은 시각(확인보다 이름)
                ended = ended.replace(microsecond=ended.microsecond // 1000 * 1000)
                ended = max(ended, start)
            else:
                ended = start  # 끝이 시작으로 끌어올려진 길이 0
            await close_segment(engine, segment, ended)
            floor[uid] = max(seen, now)

        roll = rng.random()
        if roll < 0.15:
            await repo.aggregate_batch(
                batch_size=rng.choice([1, 2])
            )  # 끝까지 가지 않는 부분 집계
        elif roll < 0.3:
            await aggregate_all(repo, batch_size=rng.choice([1, 2, 3]))
            assert await read_rows(engine) == await _expected_rows(engine)

    await aggregate_all(repo, batch_size=2)
    rows = await read_rows(engine)
    assert rows == await _expected_rows(engine)
    assert len({row[1] for row in rows}) > 1, (
        "시나리오가 자정을 걸친 날짜를 만들지 않았다"
    )
    assert await rebuild(engine, repo) == rows
