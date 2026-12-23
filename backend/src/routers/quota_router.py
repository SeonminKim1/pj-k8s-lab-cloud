"""내 쿼터 API. 로그인한 유저가 자기 쿼터만 본다(네임스페이스는 토큰의 유저 ID로만 정한다)."""

from typing import Annotated

from fastapi import APIRouter, Depends

from src.core.dependencies import CurrentUser, get_quota_service
from src.schemas.error_response import ERROR_401, ERROR_500, TENANT_NOT_READY_400
from src.schemas.quota_response import QUOTA_EXAMPLE, QuotaResponse
from src.services.quota_service import QuotaService

# 규칙과 에러 code의 기준은 기능 문서다.
_SPEC_DOC = "규칙과 에러 code: `docs/028-api-quota/spec.md`"

router = APIRouter(
    prefix="/quota", tags=["quota"], responses={**ERROR_401, **ERROR_500}
)


@router.get(
    "",
    summary="내 쿼터 조회",
    description=(
        "workspace 개수, CPU, 메모리의 한도와 지금 사용량. 값은 유저 네임스페이스 ResourceQuota의 "
        "`status`를 정수 기본 단위(개수, 밀리코어, 바이트)로 바꾼 것이다. 사용량은 쿠버네티스가 센 값이라 "
        "생성·삭제 직후 잠깐 늦을 수 있고, 한도를 줄이면 `used`가 `limit`보다 클 수 있다. 가입 직후 "
        f"계정이 준비되기 전에는 400(`tenant_not_ready`)이다. {_SPEC_DOC}"
    ),
    responses={
        200: {"content": {"application/json": {"example": QUOTA_EXAMPLE}}},
        **TENANT_NOT_READY_400,
    },
)
async def get_quota(
    user: CurrentUser,
    quota_service: Annotated[QuotaService, Depends(get_quota_service)],
) -> QuotaResponse:
    return await quota_service.get_quota(user)
