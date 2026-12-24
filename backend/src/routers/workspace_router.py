"""workspace API. 모두 로그인한 유저만 쓴다."""

from typing import Annotated

from fastapi import APIRouter, Body, Depends, Response, status

from src.core.dependencies import CurrentUser, get_workspace_service
from src.schemas.error_response import ERROR_400, ERROR_401, ERROR_404, ERROR_500
from src.schemas.workspace_request import (
    CREATE_WORKSPACE_EXAMPLES,
    CreateWorkspaceRequest,
    ListWorkspacesStatusQuery,
    WorkspaceNamePath,
)
from src.schemas.workspace_response import (
    WORKSPACE_DETAIL_RESPONSE_EXAMPLE,
    WORKSPACE_LIST_RESPONSE_EXAMPLE,
    WORKSPACE_RESPONSE_EXAMPLE,
    WORKSPACE_STOP_RESPONSE_EXAMPLE,
    WorkspaceDetailResponse,
    WorkspaceListResponse,
    WorkspaceResponse,
)
from src.services.workspace_service import WorkspaceService

# 에러 code 목록의 기준은 기능 문서의 에러 표다.
_ERRORS_DOC = "에러 code: `docs/010-api-workspace/spec.md`"
# 상세의 접속 값(url·token) 규칙과 Secret 조회 실패(500)는 그 기능 문서에 있다.
_ACCESS_DOC = "접속 값 규칙: `docs/014-api-workspace-access/spec.md`"
# 중지·시작의 에러 code 목록은 그 기능 문서에 있다.
_LIFECYCLE_ERRORS_DOC = "에러 code: `docs/012-api-workspace-lifecycle/spec.md`"

# workspace API는 모두 인증이 필요하고 클러스터에 붙으므로 401·500을 라우터 수준에 둔다.
# 400은 입력을 검증하는 엔드포인트(생성·목록)에만, 404는 이름으로 찾는 상세·삭제·중지·시작에만 붙인다.
router = APIRouter(
    prefix="/workspaces",
    tags=["workspaces"],
    responses={**ERROR_401, **ERROR_500},
)


@router.post(
    "",
    status_code=status.HTTP_201_CREATED,
    summary="workspace 생성",
    description=(
        "`Workspace` CR을 만들고 `pending`으로 바로 응답한다. 하위 리소스는 operator가 만든다. "
        f"계정(`Tenant`)이 준비되지 않았으면 400 `tenant_not_ready`. {_ERRORS_DOC}"
    ),
    responses={
        201: {"content": {"application/json": {"example": WORKSPACE_RESPONSE_EXAMPLE}}},
        **ERROR_400,
    },
)
async def create_workspace(
    user: CurrentUser,
    body: Annotated[
        CreateWorkspaceRequest, Body(openapi_examples=CREATE_WORKSPACE_EXAMPLES)
    ],
    workspace_service: Annotated[WorkspaceService, Depends(get_workspace_service)],
) -> WorkspaceResponse:
    return await workspace_service.create(owner=user, request=body)


@router.get(
    "",
    summary="workspace 목록",
    description=(
        "정리 중인 것까지 자기 workspace를 모두 최신순으로 돌려준다(페이지 없음, 최대 10개). "
        f"정리 중이면 `status`가 `deleting`이다. `status`로 한 상태만 거를 수 있다. {_ERRORS_DOC}"
    ),
    responses={
        200: {
            "content": {
                "application/json": {"example": WORKSPACE_LIST_RESPONSE_EXAMPLE}
            }
        },
        **ERROR_400,
    },
)
async def list_workspaces(
    # FastAPI가 의존성을 쿼리 검증보다 먼저 풀어, 토큰이 없으면 쿼리가 틀려도 401이 먼저다.
    user: CurrentUser,
    workspace_service: Annotated[WorkspaceService, Depends(get_workspace_service)],
    # 쿼리 이름은 `status`다. 파라미터 이름을 `status`로 두면 `fastapi.status`를 가린다.
    status_filter: ListWorkspacesStatusQuery = None,
) -> WorkspaceListResponse:
    return await workspace_service.list_workspaces(owner=user, status=status_filter)


@router.get(
    "/{name}",
    summary="workspace 상세",
    description=(
        "자기 workspace 하나와 노트북 토큰을 돌려준다. `{url}lab?token={token}`으로 연다. "
        "토큰은 이 응답에만 있고, 아직 없으면 null이다. 응답은 캐시하지 않는다(`Cache-Control: no-store`). "
        "없음·남의 것·정리 중·잘못된 이름은 구분하지 않고 "
        f"같은 404다. {_ERRORS_DOC}, {_ACCESS_DOC}"
    ),
    responses={
        200: {
            "content": {
                "application/json": {"example": WORKSPACE_DETAIL_RESPONSE_EXAMPLE}
            }
        },
        **ERROR_404,
    },
)
async def get_workspace(
    user: CurrentUser,
    name: WorkspaceNamePath,
    response: Response,
    workspace_service: Annotated[WorkspaceService, Depends(get_workspace_service)],
) -> WorkspaceDetailResponse:
    # 반환 타입이 응답 모델이다. `WorkspaceResponse`로 두면 FastAPI가 token을 걸러 낸다.
    detail = await workspace_service.get_workspace(owner=user, name=name)
    # 토큰이 든 200 응답만 브라우저·프록시 캐시에 남기지 않는다(404·500 본문에는 토큰이 없다).
    response.headers["Cache-Control"] = "no-store"
    return detail


@router.delete(
    "/{name}",
    status_code=status.HTTP_204_NO_CONTENT,
    # 없으면 본문 없는 204에도 `content-type: application/json`이 붙는다.
    response_class=Response,
    summary="workspace 삭제",
    description=(
        "CR을 지우고 본문 없이 204로 응답한다. 하위 리소스가 정리될 때까지 목록에 `deleting`으로 "
        "남는다. 없음·남의 것·이미 정리 중·잘못된 이름은 구분하지 않고 같은 404다. "
        f"{_ERRORS_DOC}"
    ),
    responses={**ERROR_404},
)
async def delete_workspace(
    user: CurrentUser,
    name: WorkspaceNamePath,
    workspace_service: Annotated[WorkspaceService, Depends(get_workspace_service)],
) -> None:
    await workspace_service.delete_workspace(owner=user, name=name)


@router.post(
    "/{name}/stop",
    summary="workspace 중지",
    description=(
        "`desired_state`를 `stopped`로 바꾸고 바로 응답한다. operator가 Pod를 내리면 `status`가 "
        "`stopped`가 된다(디스크는 남는다). 이미 `stopped`를 원하는 상태면 바꾸지 않고 200이다. "
        "없음·남의 것·정리 중·잘못된 이름은 구분하지 않고 같은 404다. "
        f"{_LIFECYCLE_ERRORS_DOC}"
    ),
    responses={
        200: {
            "content": {
                "application/json": {"example": WORKSPACE_STOP_RESPONSE_EXAMPLE}
            }
        },
        **ERROR_404,
    },
)
async def stop_workspace(
    user: CurrentUser,
    name: WorkspaceNamePath,
    workspace_service: Annotated[WorkspaceService, Depends(get_workspace_service)],
) -> WorkspaceResponse:
    return await workspace_service.stop_workspace(owner=user, name=name)


@router.post(
    "/{name}/start",
    summary="workspace 시작",
    description=(
        "`desired_state`를 `running`으로 바꾸고 바로 응답한다. operator가 Pod를 띄우고 Ready가 되면 "
        "`status`가 `running`이 된다. 이미 `running`을 원하는 상태면 바꾸지 않고 200이다. "
        "없음·남의 것·정리 중·잘못된 이름은 구분하지 않고 같은 404다. "
        f"{_LIFECYCLE_ERRORS_DOC}"
    ),
    responses={
        200: {"content": {"application/json": {"example": WORKSPACE_RESPONSE_EXAMPLE}}},
        **ERROR_404,
    },
)
async def start_workspace(
    user: CurrentUser,
    name: WorkspaceNamePath,
    workspace_service: Annotated[WorkspaceService, Depends(get_workspace_service)],
) -> WorkspaceResponse:
    return await workspace_service.start_workspace(owner=user, name=name)
