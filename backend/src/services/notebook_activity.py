"""JupyterLab 응답으로 workspace가 유휴인지 정한다(순수 함수).

기준은 `docs/034-component-idle-stop/spec.md` "판정" 표다(위에서부터 처음 맞는 것). 응답은 유저가 꾸밀 수 있는
입력이라 형식이 조금이라도 틀리면 `UNKNOWN`이고, 모르면 멈추지 않는다. 응답 값은 판정에만 쓴다.
"""

from dataclasses import dataclass
from datetime import datetime, timedelta
from enum import StrEnum
from typing import Any

# 이 상태의 커널만 아무것도 하지 않는 것으로 본다. 그 밖(busy·starting·모르는 값)은 활동이다.
_QUIET_KERNEL_STATES = frozenset({"idle", "dead"})


class IdleDecision(StrEnum):
    """판정 결과."""

    ACTIVE = "active"  # 활동이 있다. 멈추지 않는다
    IDLE = "idle"  # 유휴다. 멈춘다
    UNKNOWN = "unknown"  # 응답을 해석할 수 없다. 멈추지 않는다
    # 유휴 후보인데 커널이 있다. 커널 목록으로 busy인지 본다
    NEEDS_KERNELS = "needs_kernels"


@dataclass(frozen=True)
class StatusJudgement:
    """`/api/status` 판정. last_activity는 해석한 마지막 활동 시각(로그용, 모르면 None)."""

    decision: IdleDecision
    last_activity: datetime | None


_UNKNOWN_STATUS = StatusJudgement(decision=IdleDecision.UNKNOWN, last_activity=None)


def judge_status(body: Any, *, now: datetime, idle_timeout_s: float) -> StatusJudgement:
    """`/api/status` 응답 하나로 판정한다. 커널이 있는 유휴 후보면 `NEEDS_KERNELS`."""
    if not isinstance(body, dict):
        return _UNKNOWN_STATUS
    last_activity = _aware_datetime(body.get("last_activity"))
    kernels = body.get("kernels")
    # bool은 int의 하위형이라 따로 막는다.
    if (
        last_activity is None
        or not isinstance(kernels, int)
        or isinstance(kernels, bool)
        or kernels < 0
    ):
        return _UNKNOWN_STATUS
    # 지금보다 늦은 마지막 활동(시계 차이, 꾸민 값)도 여기서 활동이다.
    if now - last_activity < timedelta(seconds=idle_timeout_s):
        decision = IdleDecision.ACTIVE
    elif kernels == 0:
        decision = IdleDecision.IDLE
    else:
        decision = IdleDecision.NEEDS_KERNELS
    return StatusJudgement(decision=decision, last_activity=last_activity)


def judge_kernels(body: Any) -> IdleDecision:
    """`/api/kernels` 응답으로 판정한다. idle·dead가 아닌 커널이 하나라도 있으면 활동이다."""
    if not isinstance(body, list):
        return IdleDecision.UNKNOWN
    states: list[str] = []
    for kernel in body:
        state = kernel.get("execution_state") if isinstance(kernel, dict) else None
        if not isinstance(state, str):
            return IdleDecision.UNKNOWN
        states.append(state)
    # 빈 목록: 그 사이 커널이 모두 사라졌다. 유휴 후보였으므로 유휴다.
    if all(state in _QUIET_KERNEL_STATES for state in states):
        return IdleDecision.IDLE
    return IdleDecision.ACTIVE


def _aware_datetime(value: Any) -> datetime | None:
    """시간대가 있는 ISO 8601 시각. 문자열이 아니거나 시간대가 없으면 None."""
    if not isinstance(value, str):
        return None
    try:
        parsed = datetime.fromisoformat(value)
    except ValueError:
        return None
    return parsed if parsed.tzinfo is not None else None
