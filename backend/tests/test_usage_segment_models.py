"""usage_segment 모델: 단가 표, 끝 사유 값, 구간 모델."""

from datetime import UTC, datetime

import pytest
from pydantic import ValidationError

from src.models.usage_segment_models import UNIT_PRICES, UsageEndReason, UsageSegment
from src.models.workspace_models import WorkspaceSize

_START = datetime(2026, 12, 19, 9, 0, 0, tzinfo=UTC)


def _segment(**overrides: object) -> UsageSegment:
    fields: dict[str, object] = {
        "id": 1,
        "workspace_uid": "0b8e3f1a-0000-4000-8000-000000000001",
        "owner_id": "u3f9c2a1b7d0e",
        "workspace_name": "ml-practice",
        "size": "medium",
        "unit_price": 200,
        "started_at": _START,
        "last_seen_at": _START,
        "ended_at": None,
        "end_reason": None,
        "closed_at": None,
    }
    return UsageSegment.model_validate(fields | overrides)


# 모든 크기에 단가가 있고 음수가 아니다. 크기를 추가하고 단가를 빠뜨리면 여기서 걸린다.
def test_unit_price_for_every_size() -> None:
    assert set(UNIT_PRICES) == set(WorkspaceSize)
    assert all(isinstance(price, int) and price >= 0 for price in UNIT_PRICES.values())


# 끝 사유 값 목록(CLAUDE.md "과금"). DB CHECK 제약과의 비교는 통합 테스트가 한다.
def test_end_reason_values() -> None:
    assert [reason.value for reason in UsageEndReason] == [
        "stopped",
        "idle",
        "deleted",
        "failed",
        "interrupted",
    ]


# 열린 구간과 닫힌 구간. 크기·사유는 enum으로 받는다.
def test_segment_open_and_closed() -> None:
    opened = _segment()
    assert opened.is_open
    assert opened.size is WorkspaceSize.MEDIUM

    closed = _segment(
        ended_at=_START, end_reason="stopped", closed_at=datetime.now(UTC)
    )
    assert not closed.is_open
    assert closed.end_reason is UsageEndReason.STOPPED


# 모르는 크기·사유, 시간대 없는 시각은 거절한다. 모델은 바꿀 수 없다.
@pytest.mark.parametrize(
    "overrides",
    [
        {"size": "huge"},
        {"end_reason": "paused"},
        {"started_at": datetime(2026, 12, 19, 9, 0, 0)},
    ],
)
def test_segment_rejects(overrides: dict[str, object]) -> None:
    with pytest.raises(ValidationError):
        _segment(**overrides)


def test_segment_frozen() -> None:
    with pytest.raises(ValidationError):
        _segment().unit_price = 0  # type: ignore[misc]
