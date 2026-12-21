"""크기 프리셋 목록 API. workspace 경로(`/workspaces/{name}`) 밖에 둔다: `sizes`도 올바른 이름이다."""

from typing import Annotated

from fastapi import APIRouter, Depends

from src.core.dependencies import get_current_user, get_workspace_size_service
from src.schemas.error_response import ERROR_401, ERROR_500
from src.schemas.workspace_size_response import (
    WORKSPACE_SIZE_LIST_EXAMPLE,
    WorkspaceSizeListResponse,
)
from src.services.workspace_size_service import WorkspaceSizeService

# 규칙의 기준은 기능 문서다.
_SPEC_DOC = "규칙: `docs/021-api-workspace-sizes/spec.md`"

router = APIRouter(
    prefix="/workspace-sizes",
    tags=["workspaces"],
    responses={**ERROR_401, **ERROR_500},
)


@router.get(
    "",
    summary="크기 프리셋 목록",
    description=(
        "workspace 생성에 고를 수 있는 크기 전체(작은 것부터)와 사양·시간당 단가, 생성에서 `size`를 "
        "생략할 때의 기본 크기. 사양은 정수 기본 단위(밀리코어, 바이트)다. 단가는 지금 기준이며 사용 "
        "구간이 열릴 때 스냅샷하므로, 응답 뒤 단가가 바뀌면 그 뒤에 여는 구간부터 새 단가다. 스토리지는 "
        f"과금하지 않는다. {_SPEC_DOC}"
    ),
    responses={
        200: {"content": {"application/json": {"example": WORKSPACE_SIZE_LIST_EXAMPLE}}}
    },
    # 서비스가 유저를 쓰지 않으므로 인증만 건다(유저 값을 받지 않는다).
    dependencies=[Depends(get_current_user)],
)
async def list_workspace_sizes(
    service: Annotated[WorkspaceSizeService, Depends(get_workspace_size_service)],
) -> WorkspaceSizeListResponse:
    # I/O가 없는 동기 메서드라 스레드 풀 없이 바로 부른다.
    return service.list_sizes()
