"""유휴 판정 순수 함수. 기준은 `docs/034-component-idle-stop/spec.md` "판정" 표다.

응답 예시는 k3d에서 실측한 JupyterLab 응답 모양(SPEC "JupyterLab 실측")을 옮겼다.
"""

from datetime import UTC, datetime, timedelta
from typing import Any

import pytest

from src.services.notebook_activity import (
    IdleDecision,
    StatusJudgement,
    judge_kernels,
    judge_status,
)

_NOW = datetime(2026, 12, 24, 11, 0, 0, tzinfo=UTC)
_TIMEOUT_S = 1800.0


def _status(
    last_activity: Any = "2026-12-24T10:00:00.204424Z", kernels: Any = 0
) -> dict[str, Any]:
    """실측한 `/api/status` 응답 모양."""
    return {
        "connections": 0,
        "kernels": kernels,
        "last_activity": last_activity,
        "started": "2026-12-24T09:00:00.000000Z",
    }


def _judge(body: Any) -> StatusJudgement:
    return judge_status(body, now=_NOW, idle_timeout_s=_TIMEOUT_S)


# 마지막 활동이 유휴 시간 안이면 활동이다. 커널 목록을 볼 필요가 없다.
def test_recent_activity_is_active() -> None:
    result = _judge(_status("2026-12-24T10:45:00.5Z", kernels=2))
    assert result == StatusJudgement(
        decision=IdleDecision.ACTIVE,
        last_activity=datetime(2026, 12, 24, 10, 45, 0, 500000, tzinfo=UTC),
    )


# 마지막 활동이 지금보다 늦어도(시계 차이, 꾸민 값) 활동이다. 모르면 멈추지 않는 쪽이다.
def test_future_activity_is_active() -> None:
    assert _judge(_status("2026-12-24T12:00:00Z")).decision is IdleDecision.ACTIVE


# 유휴 시간이 딱 지났으면 유휴 후보다(지금 − 마지막 활동 < 유휴 시간일 때만 활동).
def test_boundary_is_idle_candidate() -> None:
    last = _NOW - timedelta(seconds=_TIMEOUT_S)
    assert _judge(_status(last.isoformat())).decision is IdleDecision.IDLE
    just_before = _NOW - timedelta(seconds=_TIMEOUT_S - 0.001)
    assert _judge(_status(just_before.isoformat())).decision is IdleDecision.ACTIVE


# 유휴 후보이고 커널이 없으면 유휴다.
def test_no_kernels_is_idle() -> None:
    result = _judge(_status(kernels=0))
    assert result == StatusJudgement(
        decision=IdleDecision.IDLE,
        last_activity=datetime(2026, 12, 24, 10, 0, 0, 204424, tzinfo=UTC),
    )


# 유휴 후보인데 커널이 있으면 busy인지 커널 목록으로 봐야 한다.
def test_kernels_need_kernel_list() -> None:
    assert _judge(_status(kernels=1)).decision is IdleDecision.NEEDS_KERNELS


# 응답을 해석할 수 없으면 모른다(멈추지 않는다).
@pytest.mark.parametrize(
    "body",
    [
        None,
        [],
        "ok",
        {},
        {"kernels": 0},
        _status(last_activity=None),
        _status(last_activity=12345),
        _status(last_activity="yesterday"),
        _status(last_activity="2026-12-24T10:00:00"),  # 시간대 없음
        _status(kernels=None),
        _status(kernels="0"),
        _status(kernels=-1),
        _status(kernels=1.5),
        _status(kernels=True),
    ],
)
def test_unreadable_status_is_unknown(body: Any) -> None:
    assert _judge(body) == StatusJudgement(
        decision=IdleDecision.UNKNOWN, last_activity=None
    )


def _kernel(state: Any) -> dict[str, Any]:
    """실측한 `/api/kernels` 항목 모양."""
    return {
        "id": "80566bea-5ac6-417d-a2a9-e46f6bbf787f",
        "name": "python3",
        "last_activity": "2026-12-24T10:38:49.965792Z",
        "execution_state": state,
        "connections": 0,
    }


# 실행 중이거나 상태를 모르는 커널이 하나라도 있으면 활동이다.
@pytest.mark.parametrize(
    "state",
    ["busy", "starting", "restarting", "autorestarting", "unknown", "new-state"],
)
def test_non_idle_kernel_is_active(state: str) -> None:
    assert judge_kernels([_kernel("idle"), _kernel(state)]) is IdleDecision.ACTIVE


# 모든 커널이 idle·dead면 유휴다. 그 사이 커널이 모두 사라졌어도(빈 목록) 유휴다.
@pytest.mark.parametrize("states", [["idle"], ["idle", "dead"], ["dead"], []])
def test_idle_or_dead_kernels_are_idle(states: list[str]) -> None:
    assert judge_kernels([_kernel(state) for state in states]) is IdleDecision.IDLE


# 목록을 해석할 수 없으면 모른다.
@pytest.mark.parametrize(
    "body",
    [
        None,
        {},
        "busy",
        [None],
        ["idle"],
        [{"id": "k"}],
        [_kernel(None)],
        [_kernel(1)],
        [_kernel("idle"), {"execution_state": None}],
    ],
)
def test_unreadable_kernels_are_unknown(body: Any) -> None:
    assert judge_kernels(body) is IdleDecision.UNKNOWN
