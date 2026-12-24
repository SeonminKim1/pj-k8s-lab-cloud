"""workspace 응답 모델, 응답 상태 값과 상태·멈춘 이유 계산, `/docs` 응답 example.

응답 상태 값은 CR 값 목록(`models/workspace_models.py`)에서 만든다. 값을 여기에 다시 적지 않는다.
예외는 CR에 없는 응답 전용 값(`deleting`, 멈춘 이유 `StopReasonValue`)뿐이다.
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


class StopReasonValue(StrEnum):
    """응답 `stop_reason`의 값. CR에 없는 응답 전용 개념이라 값을 여기에 적는다."""

    IDLE = "idle"  # 유휴 자동 중지(`Workspace.idle_stopped`)
    USER = "user"  # 그 밖의 중지(유저 요청, 이 기능 전에 멈춘 것)


def response_status(workspace: Workspace) -> WorkspaceStatusValue:
    """응답 상태를 계산한다(spec "상태 계산"의 유일한 구현).

    정리 중이면 phase와 상관없이 `deleting`, operator가 phase를 아직 쓰지 않았으면 `pending`,
    그 밖에는 phase를 소문자로 바꾼다.
    """
    if workspace.deleting:
        return WorkspaceStatusValue(DELETING_STATUS)
    phase = workspace.status.phase or WorkspacePhase.PENDING
    return WorkspaceStatusValue(_to_response_value(phase))


def response_stop_reason(workspace: Workspace) -> StopReasonValue | None:
    """멈춘 이유를 계산한다(spec "값 계산" 표를 위에서부터 옮긴 것).

    정리 중이면 null이다. 삭제가 시작되면 generation이 올라 유휴 표시와 어긋나기 때문이다.
    판단은 metering과 같은 `Workspace.idle_stopped` 하나를 쓴다.
    """
    if workspace.deleting:
        return None
    if workspace.spec.desired_state is WorkspaceDesiredState.RUNNING:
        return None
    if workspace.idle_stopped:
        return StopReasonValue.IDLE
    return StopReasonValue.USER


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
    stop_reason: StopReasonValue | None = Field(
        description=(
            "멈춘 이유. `idle`은 쓰지 않아 자동으로 멈춤, `user`는 그 밖의 중지. "
            "원하는 상태가 `running`이거나 정리 중이면 null"
        )
    )
    url: str | None = Field(
        description=(
            "접속 URL(`{scheme}://{host}[:{port}]/`). operator가 아직 쓰지 않았으면 null. "
            "상태와 상관없이 실린다(`running`이 아니면 열어도 응답이 없다)"
        )
    )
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
            stop_reason=response_stop_reason(workspace),
            url=workspace.status.url,
            created_at=workspace.created_at,
        )


WORKSPACE_RESPONSE_EXAMPLE: dict[str, Any] = {
    "name": "ml-practice",
    "type": "notebook",
    "size": "small",
    "desired_state": "running",
    "status": "pending",
    "reason": None,
    "stop_reason": None,
    "url": None,
    "created_at": "2026-12-17T09:30:00.000Z",
}

# 예시 접속 URL(로컬 기본 설정의 모양). 호스트는 CR uid 해시라 이름이 드러나지 않는다.
_EXAMPLE_URL = "http://w3a7f09c1d2e4b5a6.127.0.0.1.sslip.io:8080/"

# 중지 응답: 원하는 상태만 바뀌고 operator가 Pod를 내리기 전이라 아직 `running`이다. 유저 중지라 `user`.
WORKSPACE_STOP_RESPONSE_EXAMPLE: dict[str, Any] = {
    **WORKSPACE_RESPONSE_EXAMPLE,
    "desired_state": "stopped",
    "status": "running",
    "stop_reason": "user",
    "url": _EXAMPLE_URL,
}


class WorkspaceDetailResponse(WorkspaceResponse):
    """workspace 상세. 목록 항목에 노트북 토큰을 더한다. 소유자의 상세 조회에서만 돌려준다."""

    # repr에 원문이 찍히지 않게 한다(예외·디버그 출력). pydantic repr은 필드를 모두 보인다.
    token: str | None = Field(
        repr=False,
        description=(
            "노트북 토큰. `{url}lab?token={token}`으로 연다. operator가 아직 만들지 않았거나 "
            "이 workspace 소유의 토큰이 없으면 null(잠시 뒤 다시 조회)"
        ),
    )

    @classmethod
    def from_workspace_with_token(
        cls, workspace: Workspace, *, token: str | None
    ) -> "WorkspaceDetailResponse":
        """CR의 공개 필드에 토큰을 더한다."""
        base = WorkspaceResponse.from_workspace(workspace)
        return cls(**base.model_dump(), token=token)


WORKSPACE_DETAIL_RESPONSE_EXAMPLE: dict[str, Any] = {
    **WORKSPACE_RESPONSE_EXAMPLE,
    "status": "running",
    "url": _EXAMPLE_URL,
    "token": "fQ3kZ8pX2vN7rT1yW6bH9mJ4sL0aD5cE8gU2iO7qR3w",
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
        {
            **WORKSPACE_RESPONSE_EXAMPLE,
            "name": "stats-lab",
            "desired_state": "stopped",
            "status": "stopped",
            "stop_reason": "idle",
            "url": _EXAMPLE_URL,
            "created_at": "2026-12-17T09:45:00.000Z",
        },
        {**WORKSPACE_RESPONSE_EXAMPLE, "status": "running", "url": _EXAMPLE_URL},
        {
            **WORKSPACE_RESPONSE_EXAMPLE,
            "name": "old-practice",
            "status": "deleting",
            "created_at": "2026-12-16T08:00:00.000Z",
        },
    ]
}
