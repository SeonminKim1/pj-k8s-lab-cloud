"""UsageSegmentRepository의 순차 동작(PostgreSQL). 동시성은 `test_usage_segment_concurrency.py`."""

from datetime import UTC, datetime, timedelta, timezone

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

from src.core.clock import truncate_to_millis
from src.models.usage_segment_models import UNIT_PRICES, UsageEndReason
from src.models.workspace_models import WorkspaceSize
from src.repository.usage_segment_repository import UsageSegmentRepository

pytestmark = pytest.mark.integration

_T0 = datetime(2026, 12, 19, 9, 0, 0, tzinfo=UTC)
_UID = "0b8e3f1a-0000-4000-8000-000000000001"
_MINUTE = timedelta(minutes=1)


@pytest.fixture
def repo(engine: AsyncEngine) -> UsageSegmentRepository:
    return UsageSegmentRepository(engine)


async def _open(
    repo: UsageSegmentRepository,
    *,
    uid: str = _UID,
    size: WorkspaceSize = WorkspaceSize.MEDIUM,
    started_at: datetime = _T0,
    observed_at: datetime | None = None,
):
    return await repo.open(
        workspace_uid=uid,
        owner_id="u3f9c2a1b7d0e",
        workspace_name="ml-practice",
        size=size,
        started_at=started_at,
        observed_at=started_at if observed_at is None else observed_at,
    )


async def _db_now(engine: AsyncEngine) -> datetime:
    async with engine.connect() as connection:
        value = await connection.scalar(text("SELECT clock_timestamp()"))
    return value.astimezone(UTC)


# --- 열기 ---


# 새로 연다: 단가 스냅샷, 시작·마지막 확인, 끝 필드 없음.
async def test_open_new(repo: UsageSegmentRepository) -> None:
    segment = await _open(repo, size=WorkspaceSize.LARGE, observed_at=_T0 + _MINUTE)

    assert segment.is_open
    assert segment.unit_price == UNIT_PRICES[WorkspaceSize.LARGE]
    assert segment.size is WorkspaceSize.LARGE
    assert (segment.started_at, segment.last_seen_at) == (_T0, _T0 + _MINUTE)
    assert (segment.end_reason, segment.closed_at) == (None, None)
    assert await repo.get_open(_UID) == segment


# 이미 열려 있으면 새로 열지 않고 그 구간을 돌려준다(값을 바꾸지 않는다).
async def test_open_existing(repo: UsageSegmentRepository) -> None:
    first = await _open(repo)
    again = await _open(repo, size=WorkspaceSize.SMALL, started_at=_T0 + _MINUTE)

    assert again == first
    assert len(await repo.list_open()) == 1


# 시작이 마지막 끝 시각보다 이르면 max(관찰 시각, 마지막 끝)으로 둔다(겹침 방지).
# 그 Ready는 이미 청구했거나 일부러 청구하지 않은 것이라(예: Failed 동안 살아 있던 Pod) 다시 쓸 수 있게 된
# 시각은 관찰 시각이다. 관찰 시각이 마지막 끝보다 이르면(시계 차이) 마지막 끝이다.
@pytest.mark.parametrize(
    ("observed", "expected"),
    [
        (_T0 + 30 * _MINUTE, _T0 + 30 * _MINUTE),
        (_T0 + 8 * _MINUTE, _T0 + 10 * _MINUTE),
    ],
)
async def test_open_start_before_last_end(
    repo: UsageSegmentRepository, observed: datetime, expected: datetime
) -> None:
    await _open(repo)
    await repo.close(
        workspace_uid=_UID, reason=UsageEndReason.FAILED, ended_at=_T0 + 10 * _MINUTE
    )

    reopened = await _open(repo, started_at=_T0 + 5 * _MINUTE, observed_at=observed)

    assert reopened is not None
    assert reopened.started_at == expected
    # 마지막 확인은 시작보다 이르지 않다.
    assert reopened.last_seen_at == expected


# 삭제로 닫힌 workspace는 다시 열지 않는다(삭제와 겹쳐 돌던 반영이 지운 뒤에 여는 것을 막는다).
# 그 뒤에 다른 사유로 닫힌 구간이 있어도 같다(uid에 deleted가 하나라도 있으면).
async def test_open_after_deleted(repo: UsageSegmentRepository) -> None:
    await _open(repo)
    await repo.close(
        workspace_uid=_UID, reason=UsageEndReason.DELETED, ended_at=_T0 + _MINUTE
    )

    assert await _open(repo, started_at=_T0 + 5 * _MINUTE) is None
    assert await repo.get_open(_UID) is None
    # 다른 workspace는 상관없다.
    assert await _open(repo, uid="uid-other") is not None


# 시작이 마지막 끝 시각보다 늦으면 넘긴 값 그대로다(재시작은 거의 항상 이 경우).
async def test_open_keeps_start_after_last_end(repo: UsageSegmentRepository) -> None:
    await _open(repo)
    await repo.close(
        workspace_uid=_UID, reason=UsageEndReason.STOPPED, ended_at=_T0 + _MINUTE
    )

    reopened = await _open(repo, started_at=_T0 + 5 * _MINUTE)

    assert reopened is not None
    assert reopened.started_at == _T0 + 5 * _MINUTE


# 마지막 확인이 시작보다 이르면 시작으로 둔다. 늦으면 그대로.
@pytest.mark.parametrize(
    ("observed", "expected"),
    [(_T0 - _MINUTE, _T0), (_T0 + _MINUTE, _T0 + _MINUTE)],
)
async def test_open_last_seen_not_before_start(
    repo: UsageSegmentRepository, observed: datetime, expected: datetime
) -> None:
    segment = await _open(repo, observed_at=observed)
    assert segment.last_seen_at == expected


# 시각은 UTC·밀리초로 저장하고 돌려준다. 다른 시간대로 받아도 같은 순간이다.
async def test_open_times_utc_millis(repo: UsageSegmentRepository) -> None:
    kst = timezone(timedelta(hours=9))
    segment = await _open(
        repo, started_at=datetime(2026, 12, 19, 18, 0, 0, 123_456, tzinfo=kst)
    )

    assert segment.started_at == datetime(2026, 12, 19, 9, 0, 0, 123_000, tzinfo=UTC)
    assert segment.started_at.tzinfo is UTC


# 시간대 없는 시각은 받지 않는다(어느 순간인지 모른다).
async def test_open_rejects_naive(repo: UsageSegmentRepository) -> None:
    with pytest.raises(ValueError):
        await _open(repo, started_at=datetime(2026, 12, 19, 9, 0, 0))


# --- 마지막 확인 ---


# 앞으로만 간다. 더 이른 값은 무시한다. 열린 구간이 없으면 False.
async def test_touch(repo: UsageSegmentRepository) -> None:
    assert not await repo.touch(workspace_uid=_UID, seen_at=_T0)

    await _open(repo)
    assert await repo.touch(workspace_uid=_UID, seen_at=_T0 + 2 * _MINUTE)
    assert await repo.touch(workspace_uid=_UID, seen_at=_T0 + _MINUTE)

    opened = await repo.get_open(_UID)
    assert opened is not None
    assert opened.last_seen_at == _T0 + 2 * _MINUTE


# 닫힌 구간은 갱신하지 않는다.
async def test_touch_ignores_closed(repo: UsageSegmentRepository) -> None:
    await _open(repo)
    await repo.close(workspace_uid=_UID, reason=UsageEndReason.STOPPED, ended_at=_T0)

    assert not await repo.touch(workspace_uid=_UID, seen_at=_T0 + _MINUTE)


# --- 닫기 ---


# 끝 시각을 주면 그 시각으로 닫는다. 사유와 닫은 시각(DB 시각)이 함께 채워진다.
async def test_close_with_end(
    repo: UsageSegmentRepository, engine: AsyncEngine
) -> None:
    await _open(repo)
    # closed_at은 DB 시각이라 DB 시계와 비교한다(호스트와 DB 컨테이너의 시계는 어긋날 수 있다).
    before = await _db_now(engine)

    closed = await repo.close(
        workspace_uid=_UID, reason=UsageEndReason.FAILED, ended_at=_T0 + 3 * _MINUTE
    )

    assert closed is not None
    assert (closed.ended_at, closed.end_reason) == (
        _T0 + 3 * _MINUTE,
        UsageEndReason.FAILED,
    )
    assert closed.closed_at is not None
    assert truncate_to_millis(before) <= closed.closed_at <= await _db_now(engine)
    assert closed.closed_at.microsecond % 1000 == 0
    assert await repo.get_open(_UID) is None


# 끝 시각도 UTC·밀리초로 맞춘다.
async def test_close_end_utc_millis(repo: UsageSegmentRepository) -> None:
    await _open(repo)
    kst = timezone(timedelta(hours=9))

    closed = await repo.close(
        workspace_uid=_UID,
        reason=UsageEndReason.STOPPED,
        ended_at=datetime(2026, 12, 19, 18, 30, 0, 987_654, tzinfo=kst),
    )

    assert closed is not None
    assert closed.ended_at == datetime(2026, 12, 19, 9, 30, 0, 987_000, tzinfo=UTC)
    assert closed.ended_at.tzinfo is UTC


# 끝을 모르면 마지막 확인 시각으로 닫는다. 마지막 확인이 시작보다 늦은 데이터로 본다
# (같으면 GREATEST가 NULL을 무시해 시작 시각으로 닫히는 버그를 잡지 못한다).
async def test_close_unknown_end_uses_last_seen(repo: UsageSegmentRepository) -> None:
    await _open(repo)
    await repo.touch(workspace_uid=_UID, seen_at=_T0 + 7 * _MINUTE)

    closed = await repo.close(
        workspace_uid=_UID, reason=UsageEndReason.INTERRUPTED, ended_at=None
    )

    assert closed is not None
    assert closed.ended_at == _T0 + 7 * _MINUTE


# 끝이 시작보다 이르면 시작으로 둔다(길이 0, 청구 없음).
async def test_close_end_before_start(repo: UsageSegmentRepository) -> None:
    await _open(repo)

    closed = await repo.close(
        workspace_uid=_UID, reason=UsageEndReason.DELETED, ended_at=_T0 - _MINUTE
    )

    assert closed is not None
    assert closed.ended_at == _T0


# 반복 닫기는 멱등이다: 두 번째는 None이고 첫 번째 결과를 바꾸지 않는다.
async def test_close_repeat(repo: UsageSegmentRepository, engine: AsyncEngine) -> None:
    await _open(repo)
    first = await repo.close(
        workspace_uid=_UID, reason=UsageEndReason.IDLE, ended_at=_T0 + _MINUTE
    )

    second = await repo.close(
        workspace_uid=_UID, reason=UsageEndReason.STOPPED, ended_at=_T0 + 2 * _MINUTE
    )

    assert second is None
    async with engine.connect() as connection:
        rows = (
            await connection.execute(
                text("SELECT end_reason, ended_at FROM usage_segments")
            )
        ).all()
    assert first is not None
    assert [(reason, ended) for reason, ended in rows] == [("idle", first.ended_at)]


# --- 조회 ---


# 열린 구간만 `started_at` 순서로. 다른 workspace는 서로 영향이 없다.
async def test_list_open(repo: UsageSegmentRepository) -> None:
    late = await _open(repo, uid="uid-b", started_at=_T0 + _MINUTE)
    early = await _open(repo, uid="uid-a", started_at=_T0)
    await _open(repo, uid="uid-c")
    await repo.close(workspace_uid="uid-c", reason=UsageEndReason.STOPPED, ended_at=_T0)

    assert await repo.list_open() == [early, late]
    assert await repo.get_open("uid-c") is None
