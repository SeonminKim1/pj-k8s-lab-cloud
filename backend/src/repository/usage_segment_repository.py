"""PostgreSQL `usage_segments` 테이블 접근: 사용 구간을 열고, 마지막 확인 시각을 갱신하고, 닫는다.

정합성은 DB 제약(열린 구간 하나, 겹침 없음, `migrations/versions/0002`·`0003`)이 지키고, 이 저장소는
열기·닫기를 workspace 단위 잠금으로 줄 세워 제약에 걸리지 않게 값을 정한다
(`docs/015-domain-usage-segment/spec.md`). 행 ↔ `UsageSegment` 변환은 이 모듈에서만 한다.
`aggregated_at`은 이 저장소가 아니라 집계 저장소(`daily_usage_repository.py`)만 쓴다. `UsageSegment`에는 담지 않는다.
"""

from datetime import UTC, datetime
from typing import Any

from psycopg.errors import UniqueViolation
from sqlalchemy import (
    Row,
    cast,
    func,
    insert,
    literal,
    select,
    text,
    update,
)
from sqlalchemy.dialects.postgresql import TIMESTAMP
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncConnection, AsyncEngine

from src.core.clock import truncate_to_millis
from src.models.db_tables import usage_segments
from src.models.usage_segment_models import UNIT_PRICES, UsageEndReason, UsageSegment
from src.models.workspace_models import WorkspaceSize

# 열린 구간 하나를 지키는 부분 유니크 인덱스(마이그레이션 `0002`).
OPEN_CONSTRAINT_NAME = "uq_usage_segments_open"
_TIME_COLUMNS = ("started_at", "last_seen_at", "ended_at", "closed_at")
_TS = TIMESTAMP(timezone=True, precision=3)


def _from_row(row: Row[Any]) -> UsageSegment:
    """행 → UsageSegment. 드라이버는 연결의 TimeZone대로 시각을 주므로 UTC로 바꾼다."""
    fields = dict(row._mapping)
    for column in _TIME_COLUMNS:
        if fields[column] is not None:
            fields[column] = fields[column].astimezone(UTC)
    return UsageSegment.model_validate(fields)


def _to_millis(value: datetime) -> datetime:
    """입력 시각을 UTC·밀리초로 맞춘다. 시간대 없는 시각은 받지 않는다(어느 시각인지 모른다)."""
    if value.tzinfo is None:
        raise ValueError("시간대가 없는 시각은 받지 않습니다.")
    return truncate_to_millis(value.astimezone(UTC))


async def lock_workspace(connection: AsyncConnection, workspace_uid: str) -> None:
    """이 트랜잭션이 끝날 때까지 같은 workspace의 열기·닫기(와 일 집계의 그 workspace 계산)를 줄 세운다.

    별도 문장으로 먼저 건다. READ COMMITTED는 문장마다 스냅샷을 새로 잡으므로, 잠금을 얻은 뒤의
    조회는 앞서 잠금을 쥐었던 트랜잭션이 커밋한 결과를 본다.
    """
    await connection.execute(
        text("SELECT pg_advisory_xact_lock(hashtextextended(:uid, 0))"),
        {"uid": workspace_uid},
    )


async def _select_open(
    connection: AsyncConnection, workspace_uid: str
) -> UsageSegment | None:
    result = await connection.execute(
        select(usage_segments).where(
            usage_segments.c.workspace_uid == workspace_uid,
            usage_segments.c.ended_at.is_(None),
        )
    )
    row = result.one_or_none()
    return None if row is None else _from_row(row)


class UsageSegmentRepository:
    """`usage_segments`의 쿼리·쓰기만 담당한다. 메서드마다 트랜잭션 하나를 열고 끝낸다."""

    def __init__(self, engine: AsyncEngine) -> None:
        self._engine = engine

    async def open(
        self,
        *,
        workspace_uid: str,
        owner_id: str,
        workspace_name: str,
        size: WorkspaceSize,
        started_at: datetime,
        observed_at: datetime,
    ) -> UsageSegment | None:
        """구간을 연다. 이미 열려 있으면 그 구간을 그대로 돌려준다. 삭제로 닫힌 workspace면 열지 않고 None.

        규칙(`docs/016-component-metering/spec.md` "열기 규칙", 모두 workspace 잠금 안에서 정한다):
        - 이 uid에 `deleted`로 닫힌 구간이 있으면 None. 삭제와 겹쳐 돌던 반영이 지운 뒤에 다시 여는 것을
          막는다(CR uid는 다시 쓰이지 않는다).
        - 시작이 마지막 끝 시각보다 이르면 `max(관찰 시각, 마지막 끝)`으로 둔다. 그 Ready는 이미
          청구했거나 일부러 청구하지 않은 것이다(예: `Failed` 동안 살아 있던 Pod). 마지막 끝으로 당겨
          올리면 `Failed`로 닫은 구간이 회복할 때 Failed 기간이 다시 청구된다.
        마지막 확인은 시작보다 이르지 않게 한다. 단가는 지금의 `UNIT_PRICES`로 스냅샷한다.
        열린 구간을 `deleted`보다 먼저 봐도 spec 표와 결과가 같다: `deleted` 행은 열린 구간을 닫아야만
        생기고 그 뒤의 열기는 막히므로, 한 uid에 열린 구간과 `deleted` 행이 함께 있을 수 없다.
        """
        start = _to_millis(started_at)
        observed = _to_millis(observed_at)
        unit_price = UNIT_PRICES[size]
        try:
            async with self._engine.begin() as connection:
                await lock_workspace(connection, workspace_uid)
                existing = await _select_open(connection, workspace_uid)
                if existing is not None:
                    return existing
                # 닫힌 구간에서 마지막 끝 시각과 삭제 여부를 한 번에 본다.
                closed = (
                    await connection.execute(
                        select(
                            func.max(usage_segments.c.ended_at),
                            func.bool_or(
                                usage_segments.c.end_reason
                                == UsageEndReason.DELETED.value
                            ),
                        ).where(usage_segments.c.workspace_uid == workspace_uid)
                    )
                ).one()
                last_end, deleted = closed
                if deleted:
                    return None
                if last_end is not None and start < last_end:
                    start = max(observed, last_end.astimezone(UTC))
                result = await connection.execute(
                    insert(usage_segments)
                    .values(
                        workspace_uid=workspace_uid,
                        owner_id=owner_id,
                        workspace_name=workspace_name,
                        size=size.value,
                        unit_price=unit_price,
                        started_at=start,
                        last_seen_at=max(observed, start),
                    )
                    .returning(*usage_segments.c)
                )
                return _from_row(result.one())
        except IntegrityError as error:
            # 잠금이 있어 정상 흐름에서는 나지 않는다(잠금을 거치지 않은 쓰기와 겹친 경우).
            # 이미 열린 구간이 있다는 뜻이므로 그 구간을 돌려준다. 배타 제약 위반 등은 버그라 그대로 올린다.
            if (
                isinstance(error.orig, UniqueViolation)
                and error.orig.diag.constraint_name == OPEN_CONSTRAINT_NAME
            ):
                opened = await self.get_open(workspace_uid)
                if opened is not None:
                    return opened
            raise

    async def touch(self, *, workspace_uid: str, seen_at: datetime) -> bool:
        """열린 구간의 마지막 확인 시각을 `seen_at`으로 올린다(뒤로 가지 않는다). 열린 구간이 없으면 False.

        잠금은 걸지 않는다. 한 행 UPDATE라 원자적이고, 닫기와 겹쳐도 닫힌 행은 조건에서 빠진다.
        """
        seen = _to_millis(seen_at)
        async with self._engine.begin() as connection:
            result = await connection.execute(
                update(usage_segments)
                .where(
                    usage_segments.c.workspace_uid == workspace_uid,
                    usage_segments.c.ended_at.is_(None),
                )
                .values(
                    last_seen_at=func.greatest(
                        usage_segments.c.last_seen_at, cast(literal(seen), _TS)
                    )
                )
            )
        return result.rowcount > 0

    async def close(
        self,
        *,
        workspace_uid: str,
        reason: UsageEndReason,
        ended_at: datetime | None,
    ) -> UsageSegment | None:
        """열린 구간을 닫고 닫은 행을 돌려준다. 열린 구간이 없으면 None(멱등).

        `ended_at=None`은 "끝을 모름"이다. 같은 UPDATE 문 안에서 그 구간의 `last_seen_at`으로 닫는다.
        끝이 시작보다 이르면 시작으로 둔다. `closed_at`은 잠금을 얻은 뒤의 DB 시각이다.
        """
        ended = None if ended_at is None else _to_millis(ended_at)
        # PostgreSQL의 GREATEST는 NULL을 무시하므로 `COALESCE(GREATEST(:ended, started_at), ...)`로
        # 쓰면 끝을 모르는 닫기가 시작 시각(길이 0)으로 닫힌다. 그래서 두 경우를 나눠 식을 만든다.
        end_value = (
            usage_segments.c.last_seen_at
            if ended is None
            else func.greatest(cast(literal(ended), _TS), usage_segments.c.started_at)
        )
        async with self._engine.begin() as connection:
            await lock_workspace(connection, workspace_uid)
            result = await connection.execute(
                update(usage_segments)
                .where(
                    usage_segments.c.workspace_uid == workspace_uid,
                    usage_segments.c.ended_at.is_(None),
                )
                .values(
                    ended_at=end_value,
                    end_reason=reason.value,
                    # now()는 트랜잭션 시작 시각이라 잠금을 기다린 닫기와 순서가 어긋난다.
                    closed_at=func.date_trunc("milliseconds", func.clock_timestamp()),
                )
                .returning(*usage_segments.c)
            )
            row = result.one_or_none()
        return None if row is None else _from_row(row)

    async def get_open(self, workspace_uid: str) -> UsageSegment | None:
        """workspace의 열린 구간. 없으면 None."""
        async with self._engine.connect() as connection:
            return await _select_open(connection, workspace_uid)

    async def list_open(self) -> list[UsageSegment]:
        """열린 구간 전체(`started_at` 오름차순). CR이 사라진 구간을 찾을 때 쓴다."""
        async with self._engine.connect() as connection:
            result = await connection.execute(
                select(usage_segments)
                .where(usage_segments.c.ended_at.is_(None))
                .order_by(usage_segments.c.started_at, usage_segments.c.id)
            )
            return [_from_row(row) for row in result]
