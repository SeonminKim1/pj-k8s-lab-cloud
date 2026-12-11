"""job API. 모두 로그인한 유저만 쓴다."""

from typing import Annotated

from fastapi import APIRouter, Body, Depends, status

from src.core.dependencies import CurrentUser, get_job_service
from src.schemas.error_response import ERROR_400, ERROR_401, ERROR_500
from src.schemas.job_request import (
    CREATE_JOB_EXAMPLES,
    CreateJobRequest,
    ListJobsStatusQuery,
)
from src.schemas.job_response import (
    JOB_LIST_RESPONSE_EXAMPLE,
    JOB_RESPONSE_EXAMPLE,
    JobListResponse,
    JobResponse,
)
from src.services.job_service import JobService

# 에러 code 목록의 기준은 기능 문서의 에러 표다.
_CREATE_ERRORS_DOC = "에러 code: `docs/004-api-job-create/spec.md`"
_LIST_ERRORS_DOC = "에러 code: `docs/005-api-job-list/spec.md`"

# job API는 모두 인증이 필요해 401도 라우터 수준에 둔다.
router = APIRouter(
    prefix="/jobs",
    tags=["jobs"],
    responses={**ERROR_400, **ERROR_401, **ERROR_500},
)


@router.post(
    "",
    status_code=status.HTTP_201_CREATED,
    summary="job 생성",
    description=(
        "노트북 job을 DB에만 기록하고 `pending`으로 바로 응답한다. "
        f"클러스터 반영은 operator가 한다. {_CREATE_ERRORS_DOC}"
    ),
    responses={
        201: {"content": {"application/json": {"example": JOB_RESPONSE_EXAMPLE}}}
    },
)
async def create_job(
    user: CurrentUser,
    body: Annotated[CreateJobRequest, Body(openapi_examples=CREATE_JOB_EXAMPLES)],
    job_service: Annotated[JobService, Depends(get_job_service)],
) -> JobResponse:
    return await job_service.create(owner=user, request=body)


@router.get(
    "",
    summary="job 목록",
    description=(
        "삭제되지 않은 자기 job을 모두 최신순으로 돌려준다(페이지 없음, 최대 10개). "
        f"`status`로 한 상태만 거를 수 있다. {_LIST_ERRORS_DOC}"
    ),
    responses={
        200: {"content": {"application/json": {"example": JOB_LIST_RESPONSE_EXAMPLE}}}
    },
)
async def list_jobs(
    # FastAPI가 의존성을 쿼리 검증보다 먼저 풀어, 토큰이 없으면 쿼리가 틀려도 401이 먼저다
    # (spec "검사 순서"). 인자 순서와는 상관없다.
    user: CurrentUser,
    job_service: Annotated[JobService, Depends(get_job_service)],
    # 쿼리 이름은 `status`다. 파라미터 이름을 `status`로 두면 `fastapi.status`를 가린다.
    status_filter: ListJobsStatusQuery = None,
) -> JobListResponse:
    return await job_service.list_jobs(owner=user, status=status_filter)
