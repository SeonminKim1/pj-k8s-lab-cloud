"""usage_segments 제약: 규칙을 어기는 행은 저장소를 거치지 않고 넣어도 DB가 거절한다.

저장소가 실수해도(또는 operator가 잠깐 둘 떠도) 정합성이 깨지지 않는지 본다
(`docs/015-domain-usage-segment/spec.md` "제약과 인덱스").
"""

from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from psycopg import errors
from sqlalchemy import insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine

from src.models.db_tables import usage_segments

pytestmark = pytest.mark.integration

_T0 = datetime(2026, 12, 19, 9, 0, 0, tzinfo=UTC)
_UID = "0b8e3f1a-0000-4000-8000-000000000001"


def _row(**overrides: Any) -> dict[str, Any]:
    """열린 구간 하나(규칙에 맞음). overrides로 한 값씩 어긋나게 한다."""
    row: dict[str, Any] = {
        "workspace_uid": _UID,
        "owner_id": "u3f9c2a1b7d0e",
        "workspace_name": "ml-practice",
        "size": "small",
        "unit_price": 100,
        "started_at": _T0,
        "last_seen_at": _T0,
        "ended_at": None,
        "end_reason": None,
        "closed_at": None,
    }
    return row | overrides


def _closed(start: datetime, end: datetime) -> dict[str, Any]:
    return _row(
        started_at=start,
        last_seen_at=start,
        ended_at=end,
        end_reason="stopped",
        closed_at=end,
    )


async def _insert(engine: AsyncEngine, *rows: dict[str, Any]) -> None:
    async with engine.begin() as connection:
        for row in rows:
            await connection.execute(insert(usage_segments).values(**row))


async def _rejected(engine: AsyncEngine, *rows: dict[str, Any]) -> str:
    """거절되는지 보고, 어긴 제약 이름을 돌려준다."""
    with pytest.raises(IntegrityError) as info:
        await _insert(engine, *rows)
    assert isinstance(
        info.value.orig,
        errors.CheckViolation | errors.UniqueViolation | errors.ExclusionViolation,
    )
    return info.value.orig.diag.constraint_name or ""


# 규칙에 맞는 행: 열린 구간, 맞닿은 닫힌 구간들, 길이 0 구간(당겨 올린 시작·끝 보정으로만 생긴다).
async def test_valid_rows(engine: AsyncEngine) -> None:
    hour = timedelta(hours=1)
    await _insert(
        engine,
        _closed(_T0, _T0 + hour),
        _closed(_T0 + hour, _T0 + 2 * hour),  # 끝과 시작이 맞닿음('[)' 범위)
        _closed(_T0 + 2 * hour, _T0 + 2 * hour),  # 길이 0
        _row(started_at=_T0 + 2 * hour, last_seen_at=_T0 + 3 * hour),
    )


# 한 값씩 어긋난 행은 해당 CHECK가 거절한다.
@pytest.mark.parametrize(
    ("overrides", "constraint"),
    [
        ({"ended_at": _T0 + timedelta(hours=1)}, "closed_together"),
        ({"end_reason": "stopped"}, "closed_together"),
        (
            {"ended_at": _T0, "end_reason": "stopped", "closed_at": None},
            "closed_together",
        ),
        (
            {
                "ended_at": _T0 - timedelta(seconds=1),
                "end_reason": "stopped",
                "closed_at": _T0,
            },
            "ended_after_start",
        ),
        ({"last_seen_at": _T0 - timedelta(seconds=1)}, "seen_after_start"),
        (
            {"ended_at": _T0, "end_reason": "paused", "closed_at": _T0},
            "end_reason",
        ),
        ({"size": "huge"}, "size"),
        ({"unit_price": -1}, "unit_price"),
    ],
)
async def test_check_constraints(
    engine: AsyncEngine, overrides: dict[str, Any], constraint: str
) -> None:
    assert (
        await _rejected(engine, _row(**overrides)) == f"ck_usage_segments_{constraint}"
    )


# 같은 workspace에 열린 구간 둘은 부분 유니크가 거절한다. 다른 workspace는 각자 하나씩 열 수 있다.
async def test_one_open_per_workspace(engine: AsyncEngine) -> None:
    later = _T0 + timedelta(hours=1)
    assert (
        await _rejected(engine, _row(), _row(started_at=later, last_seen_at=later))
        == "uq_usage_segments_open"
    )
    await _insert(engine, _row(), _row(workspace_uid="other-uid"))


# 같은 workspace의 닫힌 구간끼리, 닫힌 구간과 열린 구간이 겹치면 배타 제약이 거절한다.
@pytest.mark.parametrize(
    "rows",
    [
        [
            _closed(_T0, _T0 + timedelta(hours=2)),
            _closed(_T0 + timedelta(hours=1), _T0 + timedelta(hours=3)),
        ],
        # 열린 구간은 끝이 무한대라 그 뒤에 시작한 닫힌 구간과도 겹친다.
        [_row(), _closed(_T0 + timedelta(hours=1), _T0 + timedelta(hours=2))],
    ],
)
async def test_no_overlap(engine: AsyncEngine, rows: list[dict[str, Any]]) -> None:
    assert await _rejected(engine, *rows) == "ex_usage_segments_no_overlap"
