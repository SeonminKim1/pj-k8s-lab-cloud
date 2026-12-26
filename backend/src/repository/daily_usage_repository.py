"""PostgreSQL `daily_usage` 집계: 사용 구간을 한국 날짜로 잘라 (workspace, 날짜)마다 다시 계산해 덮어쓴다.

규칙은 `docs/017-component-billing-daily/spec.md` "집계 한 번"이다. 배치 하나가 트랜잭션 하나이고
집계 잠금 → 대상 workspace 고르기 → workspace 잠금 → 대상 다시 읽기 → 다시 계산 → upsert·삭제 → 반영 표시를 그 안에서 한다. 판단(날짜 자르기, 날짜 범위)은
`models/daily_usage_models.py`의 순수 함수다. `usage_segments`에서는 `aggregated_at`만 쓴다(나머지는 metering 저장소).
"""

from collections import defaultdict
from datetime import UTC, date, timedelta
from typing import Any

from sqlalchemy import Row, and_, delete, func, select, text, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncConnection, AsyncEngine

from src.models.daily_usage_models import (
    USAGE_TIME_ZONE,
    DailyUsage,
    DailyUsageBatch,
    UsageSpan,
    day_start,
    recompute_range,
    sum_days,
)
from src.models.db_tables import daily_usage, daily_usage_basis, usage_segments
from src.repository.usage_segment_repository import lock_workspace

# 집계 잠금 키. 정수 두 개 형식은 workspace 잠금(`hashtextextended(uid, 0)`, bigint 하나)과 키 공간이 겹치지 않는다.
# 다른 잠금을 더할 때 같은 첫 번째 키를 쓰지 않는다.
_LOCK_CLASS = 17  # 기능 번호(017)
_LOCK_OBJECT = 1  # daily_usage 집계
# 다시 집계하는 트랜잭션에서만 쓰는 문장 시간 제한. 전체 지우기·표시 해제는 배치로 나뉘지 않아
# 운영 기본값(`DATABASE_STATEMENT_TIMEOUT_MS`, 5초)에 걸리면 매 주기 같은 실패를 되풀이한다.
# 끝없이 두지는 않는다(멈춘 문장이 집계 잠금을 계속 쥐지 않게). `SET LOCAL`이라 트랜잭션이 끝나면 돌아간다.
REBUILD_STATEMENT_TIMEOUT = "5min"

# 집계에 넣는 끝: 닫힌 구간은 끝 시각, 열린 구간은 마지막 확인 시각(잠정).
_END_AT = func.coalesce(usage_segments.c.ended_at, usage_segments.c.last_seen_at)
_SPAN_COLUMNS = (
    usage_segments.c.id,
    usage_segments.c.workspace_uid,
    usage_segments.c.owner_id,
    usage_segments.c.workspace_name,
    usage_segments.c.unit_price,
    usage_segments.c.started_at,
    _END_AT.label("end_at"),
    usage_segments.c.ended_at.is_not(None).label("closed"),
)


def _to_span(row: Row[Any]) -> UsageSpan:
    """행 → UsageSpan. 드라이버는 연결의 TimeZone대로 시각을 주므로 UTC로 바꾼다."""
    fields = dict(row._mapping)
    fields["started_at"] = fields["started_at"].astimezone(UTC)
    fields["end_at"] = fields["end_at"].astimezone(UTC)
    return UsageSpan.model_validate(fields)


async def _try_lock(connection: AsyncConnection) -> bool:
    """집계 잠금을 시도한다. 다른 집계(겹쳐 뜬 operator)가 쥐고 있으면 False.

    별도 문장으로 먼저 건다. READ COMMITTED는 문장마다 스냅샷을 잡으므로, 잠금을 얻은 뒤의 조회는
    앞 집계가 커밋한 결과를 본다. 잠금은 트랜잭션이 끝나면 풀린다.
    """
    result = await connection.execute(
        text("SELECT pg_try_advisory_xact_lock(:class_id, :object_id)"),
        {"class_id": _LOCK_CLASS, "object_id": _LOCK_OBJECT},
    )
    return bool(result.scalar_one())


async def _ensure_basis(connection: AsyncConnection) -> bool:
    """일 집계를 만든 시간대가 코드와 같은지 본다. 다르면(행 없음 포함) 다시 집계를 시작하고 True.

    집계 잠금 안, 대상을 고르기 전에 부른다. 같은 트랜잭션에서 `daily_usage`를 모두 지우고, 닫힌 구간의 반영 표시를
    풀고, 기준을 기록한다. 이 트랜잭션만 문장 시간 제한을 `REBUILD_STATEMENT_TIMEOUT`으로 올린다. 그 뒤 이 배치와 다음 배치들이 017의 순서대로 모든 구간을 다시 반영한다.
    실패하면 셋 다 함께 되돌려져 다음 배치에서 처음부터 한다(`docs/047-domain-usage-kst-day/spec.md` "다시 집계").
    """
    current = (
        await connection.execute(
            select(daily_usage_basis.c.time_zone).where(daily_usage_basis.c.id == 1)
        )
    ).scalar_one_or_none()
    if current == USAGE_TIME_ZONE:
        return False
    await connection.execute(
        text(f"SET LOCAL statement_timeout = '{REBUILD_STATEMENT_TIMEOUT}'")
    )
    await connection.execute(delete(daily_usage))
    await connection.execute(
        update(usage_segments)
        .where(usage_segments.c.aggregated_at.is_not(None))
        .values(aggregated_at=None)
    )
    now = func.date_trunc("milliseconds", func.clock_timestamp())
    statement = insert(daily_usage_basis).values(
        id=1, time_zone=USAGE_TIME_ZONE, updated_at=now
    )
    await connection.execute(
        statement.on_conflict_do_update(
            index_elements=[daily_usage_basis.c.id],
            set_={"time_zone": statement.excluded.time_zone, "updated_at": now},
        )
    )
    return True


async def _select_targets(
    connection: AsyncConnection, batch_size: int
) -> tuple[list[UsageSpan], list[UsageSpan]]:
    """대상 workspace를 고를 구간: 반영 안 된 닫힌 구간(`id` 순서, 최대 batch_size)과, 마지막 배치면 열린 구간 전부.

    잠금 없이 읽으므로 workspace를 고르는 데만 쓴다. 계산할 구간은 workspace 잠금 뒤 `_reselect_targets`로 다시 읽는다.

    열린 구간을 마지막 배치에서만 보는 이유: 같은 workspace의 반영 안 된 닫힌 구간이 뒤 배치에 남아 있으면
    열린 구간의 범위(기존 행 최대 날짜부터)가 그 사이 날짜를 틀리게 커밋한다(SPEC "집계 한 번").
    """
    closed_rows = await connection.execute(
        select(*_SPAN_COLUMNS)
        .where(
            usage_segments.c.ended_at.is_not(None),
            usage_segments.c.aggregated_at.is_(None),
        )
        .order_by(usage_segments.c.id)
        .limit(batch_size)
    )
    closed = [_to_span(row) for row in closed_rows]
    if len(closed) >= batch_size:
        return closed, []
    open_rows = await connection.execute(
        select(*_SPAN_COLUMNS).where(usage_segments.c.ended_at.is_(None))
    )
    return closed, [_to_span(row) for row in open_rows]


async def _reselect_targets(
    connection: AsyncConnection, *, workspace_uids: list[str], include_open: bool
) -> tuple[list[UsageSpan], list[UsageSpan]]:
    """workspace 잠금을 쥔 뒤 그 workspace들의 대상 구간을 다시 읽는다(반영 안 된 닫힌 구간 전부, 마지막 배치면 열린 구간).

    잠금 안이라 커밋까지 이 workspace들의 구간은 바뀌지 않는다. 닫힌 구간은 처음 고른 것을 모두 포함한다
    (집계 잠금이 하나라 그 사이 표시되지 않는다). 그 뒤 닫힌 구간이 더해져 배치 크기를 넘을 수 있다.
    """
    unaggregated = and_(
        usage_segments.c.ended_at.is_not(None),
        usage_segments.c.aggregated_at.is_(None),
    )
    condition = (
        unaggregated | usage_segments.c.ended_at.is_(None)
        if include_open
        else unaggregated
    )
    result = await connection.execute(
        select(*_SPAN_COLUMNS)
        .where(usage_segments.c.workspace_uid.in_(workspace_uids), condition)
        .order_by(usage_segments.c.id)
    )
    spans = [_to_span(row) for row in result]
    return [s for s in spans if s.closed], [s for s in spans if not s.closed]


async def _existing_last_dates(
    connection: AsyncConnection, workspace_uids: list[str]
) -> dict[str, date]:
    """workspace마다 기존 `daily_usage`의 최대 날짜."""
    result = await connection.execute(
        select(daily_usage.c.workspace_uid, func.max(daily_usage.c.usage_date))
        .where(daily_usage.c.workspace_uid.in_(workspace_uids))
        .group_by(daily_usage.c.workspace_uid)
    )
    return {uid: last for uid, last in result}


async def _spans_in_range(
    connection: AsyncConnection, *, workspace_uid: str, first: date, last: date
) -> list[UsageSpan]:
    """그 workspace의 구간 중 [first 0시, last 다음 날 0시)(한국 자정)에 걸친 것 모두(닫힘·열림, 표시 여부 상관없이)."""
    result = await connection.execute(
        select(*_SPAN_COLUMNS).where(
            usage_segments.c.workspace_uid == workspace_uid,
            usage_segments.c.started_at < day_start(last + timedelta(days=1)),
            _END_AT > day_start(first),
        )
    )
    return [_to_span(row) for row in result]


async def _replace_days(
    connection: AsyncConnection,
    *,
    workspace_uid: str,
    first: date,
    last: date,
    rows: list[DailyUsage],
) -> int:
    """[first, last]의 행을 rows로 맞춘다: upsert(덮어쓰기)하고, 결과가 없는 기존 행은 지운다. 지운 수를 돌려준다."""
    if rows:
        statement = insert(daily_usage).values([row.model_dump() for row in rows])
        await connection.execute(
            statement.on_conflict_do_update(
                index_elements=[daily_usage.c.workspace_uid, daily_usage.c.usage_date],
                set_={
                    "owner_id": statement.excluded.owner_id,
                    "workspace_name": statement.excluded.workspace_name,
                    "usage_ms": statement.excluded.usage_ms,
                    "price_ms": statement.excluded.price_ms,
                },
            )
        )
    deleted = await connection.execute(
        delete(daily_usage).where(
            daily_usage.c.workspace_uid == workspace_uid,
            daily_usage.c.usage_date.between(first, last),
            daily_usage.c.usage_date.not_in([row.usage_date for row in rows]),
        )
    )
    return deleted.rowcount


class DailyUsageRepository:
    """`daily_usage` 집계 쓰기와 조회. 메서드마다 트랜잭션 하나를 열고 끝낸다."""

    def __init__(self, engine: AsyncEngine) -> None:
        self._engine = engine

    async def aggregate_batch(self, *, batch_size: int) -> DailyUsageBatch | None:
        """배치 하나를 집계한다. 다른 집계가 잠금을 쥐고 있으면 아무것도 하지 않고 None.

        반영한 닫힌 구간 수가 batch_size보다 적으면 마지막 배치다(열린 구간까지 계산했다).
        """
        async with self._engine.begin() as connection:
            if not await _try_lock(connection):
                return None
            rebuilt = await _ensure_basis(connection)
            picked_closed, picked_open = await _select_targets(connection, batch_size)
            uids = sorted(
                {span.workspace_uid for span in [*picked_closed, *picked_open]}
            )
            # uid 순서로 건다(교착 없음: metering은 workspace 잠금 하나만, 집계 잠금은 쥐지 않는다).
            # 진행 중인 열기·닫기는 커밋까지 기다리고, 잠금 뒤에는 그 workspace의 구간이 바뀌지 않는다.
            for uid in uids:
                await lock_workspace(connection, uid)
            closed, opened = (
                await _reselect_targets(
                    connection,
                    workspace_uids=uids,
                    include_open=len(picked_closed) < batch_size,
                )
                if uids
                else ([], [])
            )
            by_workspace: dict[str, list[UsageSpan]] = defaultdict(list)
            for span in [*closed, *opened]:
                by_workspace[span.workspace_uid].append(span)
            existing = (
                await _existing_last_dates(connection, list(by_workspace))
                if by_workspace
                else {}
            )
            workspaces = rows_written = rows_deleted = 0
            for uid, targets in by_workspace.items():
                date_range = recompute_range(
                    targets=targets, existing_last=existing.get(uid)
                )
                if date_range is None:
                    continue  # 날짜를 만들지 않는 구간뿐이다(길이 0). 표시만 한다.
                first, last = date_range
                spans = await _spans_in_range(
                    connection, workspace_uid=uid, first=first, last=last
                )
                rows = sum_days(spans=spans, first=first, last=last)
                rows_deleted += await _replace_days(
                    connection, workspace_uid=uid, first=first, last=last, rows=rows
                )
                workspaces += 1
                rows_written += len(rows)
            # 반영 표시. 처음 표시한 값이 남게 이미 표시된 행은 건드리지 않는다(집계 잠금이 하나라 실제로 겹치지는 않는다).
            if closed:
                await connection.execute(
                    update(usage_segments)
                    .where(
                        and_(
                            usage_segments.c.id.in_([span.id for span in closed]),
                            usage_segments.c.aggregated_at.is_(None),
                        )
                    )
                    .values(
                        aggregated_at=func.date_trunc(
                            "milliseconds", func.clock_timestamp()
                        )
                    )
                )
            return DailyUsageBatch(
                segments_aggregated=len(closed),
                workspaces=workspaces,
                rows_written=rows_written,
                rows_deleted=rows_deleted,
                rebuilt=rebuilt,
            )

    async def list_for_owner(
        self, *, owner_id: str, first_day: date, last_day: date
    ) -> list[DailyUsage]:
        """유저의 `first_day`~`last_day`(양끝 포함) 행. 순서는 정하지 않는다(`docs/018-api-usage/spec.md`).

        다음 날 0시 대신 `BETWEEN`을 쓴다(`9999-12-31` 다음 날은 없다). SELECT 하나라
        집계 트랜잭션의 커밋 전이나 후 한 시점만 본다. 인덱스 `ix_daily_usage_owner_id_usage_date`를 탄다.
        """
        async with self._engine.connect() as connection:
            result = await connection.execute(
                select(daily_usage).where(
                    and_(
                        daily_usage.c.owner_id == owner_id,
                        daily_usage.c.usage_date.between(first_day, last_day),
                    )
                )
            )
            return [DailyUsage.model_validate(dict(row._mapping)) for row in result]
