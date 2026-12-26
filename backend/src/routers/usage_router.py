"""사용량 API. 로그인한 유저가 자기 사용량만 본다."""

from typing import Annotated

from fastapi import APIRouter, Depends

from src.core.dependencies import CurrentUser, get_usage_service
from src.schemas.error_response import ERROR_400, ERROR_401, ERROR_500
from src.schemas.usage_request import UsageMonthQuery
from src.schemas.usage_response import USAGE_RESPONSE_EXAMPLE, UsageResponse
from src.services.usage_service import UsageService

# 에러 code 목록과 계산 규칙의 기준은 기능 문서다.
_SPEC_DOC = "규칙과 에러 code: `docs/018-api-usage/spec.md`"

router = APIRouter(
    prefix="/usage", tags=["usage"], responses={**ERROR_401, **ERROR_500}
)


@router.get(
    "",
    summary="사용량 조회",
    description=(
        "한 달(한국 시간)의 일별 합계, workspace별 합계, 월 합계. `month`를 생략하면 이번 달이다. "
        "금액은 합계마다 정수 원본을 더한 뒤 한 번만 반올림해, 일별·workspace별 금액의 합이 "
        "`total.amount`와 1원 미만으로 다를 수 있다. 실행 중인 workspace가 걸친 날짜와 그것이 든 합계는 "
        f"잠정이며 몇 분 늦고 다음 집계에서 바뀐다. {_SPEC_DOC}"
    ),
    responses={
        200: {"content": {"application/json": {"example": USAGE_RESPONSE_EXAMPLE}}},
        **ERROR_400,
    },
)
async def get_usage(
    # FastAPI가 의존성을 쿼리 검증보다 먼저 풀어, 토큰이 없으면 `month`가 틀려도 401이 먼저다.
    user: CurrentUser,
    usage_service: Annotated[UsageService, Depends(get_usage_service)],
    month: UsageMonthQuery = None,
) -> UsageResponse:
    return await usage_service.get_month(user, month)
