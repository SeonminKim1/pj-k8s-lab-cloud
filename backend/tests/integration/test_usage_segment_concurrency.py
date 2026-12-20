"""UsageSegmentRepository의 동시성(PostgreSQL): workspace 잠금이 열기·닫기를 줄 세우는지 본다.

순서는 테스트가 바깥에서 강제한다. 테스트 연결이 먼저 잠금(또는 행 잠금)을 쥐고, 저장소 호출을
task로 띄워 `pg_locks`에서 대기하는 것을 확인한 뒤 잠금을 푼다. 그래서 결과가 실행마다 같다.
"""

import asyncio
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncConnection, AsyncEngine

from src.core.clock import truncate_to_millis
from src.models.usage_segment_models import UsageEndReason, UsageSegment
from src.models.workspace_models import WorkspaceSize
from src.repository.usage_segment_repository import UsageSegmentRepository

pytestmark = pytest.mark.integration

_T0 = datetime(2026, 12, 19, 9, 0, 0, tzinfo=UTC)
_UID = "0b8e3f1a-0000-4000-8000-000000000001"
_MINUTE = timedelta(minutes=1)
# 엔진 풀(기본 5 + 넘침 10)보다 작게 둔다. 풀에서 연결을 기다리면 잠금 대기 수에 닿지 않는다.
_OPENERS = 5
# 대기 중인 문장이 statement_timeout(기본 5초)에 취소되기 전에 판정하도록 더 짧게 둔다.
_WAIT_TIMEOUT_S = 3.0


@pytest.fixture
def repo(engine: AsyncEngine) -> UsageSegmentRepository:
    return UsageSegmentRepository(engine)


def _open(
    repo: UsageSegmentRepository, started_at: datetime
) -> Awaitable[UsageSegment | None]:
    return repo.open(
        workspace_uid=_UID,
        owner_id="u3f9c2a1b7d0e",
        workspace_name="ml-practice",
        size=WorkspaceSize.SMALL,
        started_at=started_at,
        observed_at=started_at,
    )


async def _waiting_locks(engine: AsyncEngine, *, advisory_only: bool = False) -> int:
    """이 DB에서 잠금을 기다리는(아직 얻지 못한) 요청 수. `advisory_only`면 advisory lock 대기만 센다."""
    locktype = " AND l.locktype = 'advisory'" if advisory_only else ""
    async with engine.connect() as connection:
        count = await connection.scalar(
            text(
                # 행 잠금 대기(transactionid)는 `pg_locks.database`가 NULL이라 세션의 DB로 거른다.
                "SELECT count(*) FROM pg_locks l JOIN pg_stat_activity a ON a.pid = l.pid "
                "WHERE NOT l.granted AND a.datname = current_database()" + locktype
            )
        )
    return int(count or 0)


async def _wait_until(condition: Callable[[], Awaitable[bool]], what: str) -> None:
    deadline = asyncio.get_running_loop().time() + _WAIT_TIMEOUT_S
    while not await condition():
        if asyncio.get_running_loop().time() > deadline:
            pytest.fail(f"{_WAIT_TIMEOUT_S}초 안에 {what}")
        await asyncio.sleep(0.02)


# 같은 workspace에 열기 N개가 한꺼번에 와도 열린 구간은 하나이고, 모두 같은 구간을 받는다.
async def test_concurrent_open(
    repo: UsageSegmentRepository, engine: AsyncEngine
) -> None:
    async with engine.connect() as holder:
        await holder.execute(
            text("SELECT pg_advisory_xact_lock(hashtextextended(:uid, 0))"),
            {"uid": _UID},
        )
        tasks = [
            asyncio.create_task(_open(repo, _T0 + i * _MINUTE)) for i in range(_OPENERS)
        ]

        async def all_waiting() -> bool:
            return await _waiting_locks(engine, advisory_only=True) >= _OPENERS

        await _wait_until(all_waiting, f"열기 {_OPENERS}개가 잠금을 기다리지 않았다")
        await holder.commit()  # 잠금을 푼다
        results = await asyncio.gather(*tasks)

    assert len({segment.id for segment in results if segment is not None}) == 1
    assert None not in results
    assert len(await repo.list_open()) == 1


# 닫기가 진행 중일 때 온 열기는 닫기가 끝날 때까지 기다린다. 그래서 닫히는 구간을 "이미 열림"으로
# 돌려받지 않고, 새 구간을 닫힌 끝 시각부터 연다(겹침 없음).
# 잠금이 없으면 열기가 커밋 전의 열린 구간을 보고 그대로 돌려줘, 실행 중인데 열린 구간이 없게 된다.
async def test_open_waits_for_close(
    repo: UsageSegmentRepository, engine: AsyncEngine
) -> None:
    first = await _open(repo, _T0)
    assert first is not None
    async with engine.connect() as holder:
        # 행 잠금을 쥐어 닫기를 UPDATE에서 멈춘다(닫기는 이미 workspace 잠금을 얻은 상태).
        await holder.execute(
            text("SELECT id FROM usage_segments WHERE id = :id FOR UPDATE"),
            {"id": first.id},
        )
        closing = asyncio.create_task(
            repo.close(
                workspace_uid=_UID,
                reason=UsageEndReason.STOPPED,
                ended_at=_T0 + 10 * _MINUTE,
            )
        )

        async def close_waiting() -> bool:
            return await _waiting_locks(engine) >= 1

        await _wait_until(close_waiting, "닫기가 행 잠금을 기다리지 않았다")
        opening = asyncio.create_task(_open(repo, _T0 + 5 * _MINUTE))

        # 열기는 workspace 잠금을 기다려야 한다. 잠금이 없으면 바로 끝나므로 그것도 받는다
        # (그 경우 아래 결과 확인이 실패한다).
        async def open_waiting_or_done() -> bool:
            return opening.done() or await _waiting_locks(engine) >= 2

        await _wait_until(open_waiting_or_done, "열기가 잠금을 기다리지 않았다")
        await holder.commit()
        closed = await closing
        reopened = await opening

    assert closed is not None
    assert closed.ended_at == _T0 + 10 * _MINUTE
    assert reopened is not None
    assert reopened.id != first.id
    assert reopened.is_open
    assert reopened.started_at == _T0 + 10 * _MINUTE
    assert await repo.get_open(_UID) == reopened


# 닫은 시각(closed_at)은 workspace 잠금을 얻은 뒤의 DB 시각이다. `now()`는 트랜잭션 시작 시각이라
# 잠금을 기다린 닫기가 먼저 닫힌 것처럼 기록돼, 집계가 closed_at 순서로 읽을 때 어긋난다.
# 행 잠금 대기로는 확인할 수 없다: UPDATE는 새 값을 먼저 계산하고 행 잠금을 기다리며, 행이 바뀌지
# 않았으면 다시 계산하지 않는다. 그래서 잠금을 별도 문장으로 먼저 거는 것이 의미가 있다.
async def test_closed_at_after_lock_wait(
    repo: UsageSegmentRepository, engine: AsyncEngine
) -> None:
    await _open(repo, _T0)
    async with engine.connect() as holder:
        await holder.execute(
            text("SELECT pg_advisory_xact_lock(hashtextextended(:uid, 0))"),
            {"uid": _UID},
        )
        closing = asyncio.create_task(
            repo.close(workspace_uid=_UID, reason=UsageEndReason.STOPPED, ended_at=_T0)
        )

        async def close_waiting() -> bool:
            return await _waiting_locks(engine, advisory_only=True) >= 1

        await _wait_until(close_waiting, "닫기가 잠금을 기다리지 않았다")
        await asyncio.sleep(0.05)  # 잠금을 기다린 시간이 밀리초 단위로 드러나게 한다
        async with engine.connect() as clock:
            released_at = await clock.scalar(text("SELECT clock_timestamp()"))
        await holder.commit()
        closed = await closing

    assert closed is not None
    assert closed.closed_at is not None
    assert closed.closed_at >= truncate_to_millis(released_at.astimezone(UTC))


async def _hold_workspace_lock(holder: AsyncConnection) -> None:
    """테스트 연결이 workspace 잠금을 쥔다(커밋하면 풀린다)."""
    await holder.execute(
        text("SELECT pg_advisory_xact_lock(hashtextextended(:uid, 0))"), {"uid": _UID}
    )


def _close_deleted(repo: UsageSegmentRepository) -> Awaitable[UsageSegment | None]:
    return repo.close(
        workspace_uid=_UID, reason=UsageEndReason.DELETED, ended_at=_T0 + 10 * _MINUTE
    )


# 삭제 닫기가 먼저 잠금을 얻으면, 그 뒤에 온 열기(삭제와 겹쳐 돌던 반영)는 닫기의 커밋을 보고 열지 않는다.
# 잠금을 기다리는 순서는 PostgreSQL 잠금 큐의 도착 순서다(앞 요청이 잠금을 기다리는 것을 확인한 뒤 다음을 띄운다).
async def test_open_after_delete_close_in_flight(
    repo: UsageSegmentRepository, engine: AsyncEngine
) -> None:
    await _open(repo, _T0)
    async with engine.connect() as holder:
        await _hold_workspace_lock(holder)
        closing = asyncio.create_task(_close_deleted(repo))

        async def close_waiting() -> bool:
            return await _waiting_locks(engine, advisory_only=True) >= 1

        await _wait_until(close_waiting, "닫기가 잠금을 기다리지 않았다")
        opening = asyncio.create_task(_open(repo, _T0 + 5 * _MINUTE))

        async def both_waiting() -> bool:
            return await _waiting_locks(engine, advisory_only=True) >= 2

        await _wait_until(both_waiting, "열기가 잠금을 기다리지 않았다")
        await holder.commit()
        closed = await closing
        reopened = await opening

    assert closed is not None
    assert closed.end_reason is UsageEndReason.DELETED
    assert reopened is None
    assert await repo.get_open(_UID) is None


# 열기가 먼저 잠금을 얻으면 구간을 열고, 뒤의 삭제 닫기가 그 구간을 닫는다. 어느 순서든 열린 구간이 남지 않는다.
async def test_delete_close_after_open_in_flight(
    repo: UsageSegmentRepository, engine: AsyncEngine
) -> None:
    async with engine.connect() as holder:
        await _hold_workspace_lock(holder)
        opening = asyncio.create_task(_open(repo, _T0))

        async def open_waiting() -> bool:
            return await _waiting_locks(engine, advisory_only=True) >= 1

        await _wait_until(open_waiting, "열기가 잠금을 기다리지 않았다")
        closing = asyncio.create_task(_close_deleted(repo))

        async def both_waiting() -> bool:
            return await _waiting_locks(engine, advisory_only=True) >= 2

        await _wait_until(both_waiting, "닫기가 잠금을 기다리지 않았다")
        await holder.commit()
        opened = await opening
        closed = await closing

    assert opened is not None
    assert closed is not None
    assert closed.id == opened.id
    assert closed.end_reason is UsageEndReason.DELETED
    assert await repo.get_open(_UID) is None
