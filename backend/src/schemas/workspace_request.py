"""workspace 라우터의 요청 모델과 `/docs` 요청·쿼리·경로 example."""

from typing import Annotated, Any, Literal

from fastapi import Path, Query
from pydantic import BaseModel, Field

from src.models.k8s_names import WORKSPACE_NAME_RULE, WorkspaceName
from src.models.workspace_models import (
    DEFAULT_WORKSPACE_SIZE,
    WorkspaceSize,
    WorkspaceType,
)
from src.schemas.workspace_response import WorkspaceStatusValue


class CreateWorkspaceRequest(BaseModel):
    """workspace 생성 요청. 정의되지 않은 필드(`owner_id`, `desired_state` 등)는 무시한다.

    필드 선언 순서가 검증 에러 우선순위다. 여러 필드가 함께 틀리면 첫 필드의 코드만 나가므로,
    콘솔이 직접 입력받는 `name`을 맨 앞에 둔다(spec "workspace 생성").
    """

    name: WorkspaceName = Field(
        description=f"{WORKSPACE_NAME_RULE} 자기 workspace끼리 중복 불가"
    )
    # 타입이 하나뿐이라 유니언이 아니라 Literal로 둔다(유니언은 에러 loc에 타입 이름이 끼어
    # 필드별 코드가 깨진다). WorkspaceType 전체가 아니라 값 하나만 허용해, enum이 늘어도 요청이
    # 바로 열리지 않게 한다.
    type: Literal[WorkspaceType.NOTEBOOK] = Field(
        description="workspace 타입. 지금은 `notebook`만"
    )
    size: WorkspaceSize = Field(
        default=DEFAULT_WORKSPACE_SIZE,
        description="크기 프리셋(`small`, `medium`, `large`). 생략하면 `small`",
    )


CREATE_WORKSPACE_EXAMPLES: dict[str, Any] = {
    "required": {
        "summary": "필수 필드만(크기는 small)",
        "value": {"name": "ml-practice", "type": "notebook"},
    },
    "all": {
        "summary": "모든 필드",
        "value": {"name": "ml-practice", "type": "notebook", "size": "medium"},
    },
}

# 목록 API의 `status` 쿼리 example. 전체 목록은 쿼리를 생략하면 되므로 넣지 않는다.
LIST_WORKSPACES_STATUS_EXAMPLES: dict[str, Any] = {
    "failed": {"summary": "실패한 workspace만", "value": "failed"},
    "deleting": {"summary": "정리 중인 workspace만", "value": "deleting"},
}

# 목록 API의 `status` 쿼리. 응답 `status`와 같은 타입이라 응답에 나오는 값은 모두 거를 수 있다.
# 파이썬 이름과 상관없이 쿼리 이름은 alias `status`다.
ListWorkspacesStatusQuery = Annotated[
    WorkspaceStatusValue | None,
    Query(
        alias="status",
        description="이 상태의 workspace만 돌려준다. 생략하면 전체",
        openapi_examples=LIST_WORKSPACES_STATUS_EXAMPLES,
    ),
]

# 상세·삭제의 경로 example. 값은 응답 example의 `name`과 같다.
WORKSPACE_NAME_PATH_EXAMPLES: dict[str, Any] = {
    "workspace": {"summary": "workspace 이름", "value": "ml-practice"},
}

# 경로의 workspace 이름. 길이·패턴 제약을 걸지 않는다. 걸면 FastAPI가 400을 내,
# 잘못된 이름도 없는 이름과 같은 404라는 규칙이 깨진다(형식은 서비스가 본다).
WorkspaceNamePath = Annotated[
    str,
    Path(
        description=f"workspace 이름. {WORKSPACE_NAME_RULE} 형식이 틀려도 404",
        openapi_examples=WORKSPACE_NAME_PATH_EXAMPLES,
    ),
]
