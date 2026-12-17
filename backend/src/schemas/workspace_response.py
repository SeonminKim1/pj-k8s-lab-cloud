"""workspace 응답 모델, 응답 상태 값과 상태 계산, `/docs` 응답 example.

응답 상태 값은 CR 값 목록(`models/workspace_models.py`)에서 만든다. 값을 여기에 다시 적지 않는다.
"""

from enum import StrEnum
from typing import Any

from pydantic import BaseModel, Field

from src.models.workspace_models import (
    Workspace,
    WorkspaceDesiredState,
    WorkspacePhase,
    WorkspaceSize,
    WorkspaceType,
)
from src.schemas.common_response import ResponseDatetime

# 정리 중(deletionTimestamp 있음)일 때의 응답 상태. CR phase에는 없는 응답 전용 값이다.
DELETING_STATUS = "deleting"


def _to_response_value(value: StrEnum) -> str:
    """CR 값(쿠버네티스 표기)을 응답 값으로 바꾼다. 응답은 소문자다(`CLAUDE.md` "상태")."""
    return value.value.lower()


# 응답 `status`와 목록 `status` 쿼리의 값: CR phase를 응답 값으로 + `deleting`.
# 함수형 API로 만들어 phase가 늘면 따라 늘어난다. `module`은 pickle·문서 이름을 위해 준다.
# 정적 타입 검사기는 함수형 enum의 멤버를 모른다(이 프로젝트는 쓰지 않는다).
WorkspaceStatusValue = StrEnum(
    "WorkspaceStatusValue",
    [(phase.name, _to_response_value(phase)) for phase in WorkspacePhase]
    + [(DELETING_STATUS.upper(), DELETING_STATUS)],
    module=__name__,
)

# 응답 `desired_state`의 값: CR `spec.desiredState`를 응답 값으로.
DesiredStateValue = StrEnum(
    "DesiredStateValue",
    [(state.name, _to_response_value(state)) for state in WorkspaceDesiredState],
    module=__name__,
)


def response_status(workspace: Workspace) -> WorkspaceStatusValue:
    """응답 상태를 계산한다(spec "상태 계산"의 유일한 구현).

    정리 중이면 phase와 상관없이 `deleting`, operator가 phase를 아직 쓰지 않았으면 `pending`,
    그 밖에는 phase를 소문자로 바꾼다.
    """
    if workspace.deleting:
        return WorkspaceStatusValue(DELETING_STATUS)
    phase = workspace.status.phase or WorkspacePhase.PENDING
    return WorkspaceStatusValue(_to_response_value(phase))


class WorkspaceResponse(BaseModel):
    """workspace 정보. 네임스페이스·uid·generation 같은 내부 값은 담지 않는다."""

    name: str = Field(description="workspace 이름. 유저 안에서 유일한 식별자")
    type: WorkspaceType = Field(description="workspace 타입")
    size: WorkspaceSize = Field(description="크기 프리셋")
    desired_state: DesiredStateValue = Field(
        description="원하는 상태. 생성 시 `running`. 유저가 바꾼다"
    )
    status: WorkspaceStatusValue = Field(
        description=(
            "관찰된 상태. 생성 시 `pending`. operator가 바꾸고, 정리 중이면 `deleting`"
        )
    )
    reason: str | None = Field(description="실패 사유 코드. `failed`가 아니면 null")
    created_at: ResponseDatetime = Field(
        description="생성 시각(UTC). 쿠버네티스가 초 단위로 정해 밀리초는 항상 0"
    )

    @classmethod
    def from_workspace(cls, workspace: Workspace) -> "WorkspaceResponse":
        """CR에서 공개할 필드만 옮긴다. `reason`은 응답 상태가 `failed`일 때만 내보낸다."""
        status = response_status(workspace)
        failed = status is WorkspaceStatusValue.FAILED
        return cls(
            name=workspace.name,
            type=workspace.spec.type,
            size=workspace.spec.size,
            desired_state=DesiredStateValue(
                _to_response_value(workspace.spec.desired_state)
            ),
            status=status,
            reason=workspace.status.reason if failed else None,
            created_at=workspace.created_at,
        )


WORKSPACE_RESPONSE_EXAMPLE: dict[str, Any] = {
    "name": "ml-practice",
    "type": "notebook",
    "size": "small",
    "desired_state": "running",
    "status": "pending",
    "reason": None,
    "created_at": "2026-12-17T09:30:00.000Z",
}


class WorkspaceListResponse(BaseModel):
    """workspace 목록. 페이지를 나누지 않는다(유저당 최대 10개).

    목록을 객체로 감싸 두어, 나중에 페이지네이션이 필요해지면 다음 페이지 필드만 더한다.
    """

    items: list[WorkspaceResponse] = Field(
        description=(
            "정리 중인 것을 포함한 자기 workspace. 최신순(생성 시각, 같으면 이름 오름차순). "
            "없으면 빈 목록"
        )
    )


WORKSPACE_LIST_RESPONSE_EXAMPLE: dict[str, Any] = {
    "items": [
        {
            **WORKSPACE_RESPONSE_EXAMPLE,
            "name": "data-viz",
            "size": "medium",
            "created_at": "2026-12-17T10:05:12.000Z",
        },
        {**WORKSPACE_RESPONSE_EXAMPLE, "status": "running"},
        {
            **WORKSPACE_RESPONSE_EXAMPLE,
            "name": "old-practice",
            "status": "deleting",
            "created_at": "2026-12-16T08:00:00.000Z",
        },
    ]
}
