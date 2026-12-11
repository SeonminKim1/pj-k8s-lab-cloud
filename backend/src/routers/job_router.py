"""job API. 모두 로그인한 유저만 쓴다."""

from typing import Annotated

from fastapi import APIRouter, Body, Depends, Response, status

from src.core.dependencies import CurrentUser, get_job_service
from src.schemas.error_response import ERROR_400, ERROR_401, ERROR_404, ERROR_500
from src.schemas.job_request import (
    CREATE_JOB_EXAMPLES,
    CreateJobRequest,
    JobIdPath,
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
_GET_ERRORS_DOC = "에러 code: `docs/006-api-job-get/spec.md`"
_DELETE_ERRORS_DOC = "에러 code: `docs/007-api-job-delete/spec.md`"

# job API는 모두 인증이 필요해 401도 라우터 수준에 둔다. 400은 입력을 검증하는 엔드포인트(생성·목록)에만
# 붙인다. 상세·삭제는 검증할 입력이 없어 400을 내지 않는다.
router = APIRouter(
    prefix="/jobs",
    tags=["jobs"],
    responses={**ERROR_401, **ERROR_500},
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
        201: {"content": {"application/json": {"example": JOB_RESPONSE_EXAMPLE}}},
        **ERROR_400,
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
        200: {"content": {"application/json": {"example": JOB_LIST_RESPONSE_EXAMPLE}}},
        **ERROR_400,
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


@router.get(
    "/{job_id}",
    summary="job 상세",
    description=(
        "삭제되지 않은 자기 job 하나를 돌려준다. 없음·남의 것·삭제됨·잘못된 ID는 "
        f"구분하지 않고 같은 404다. {_GET_ERRORS_DOC}"
    ),
    responses={
        200: {"content": {"application/json": {"example": JOB_RESPONSE_EXAMPLE}}},
        **ERROR_404,
    },
)
async def get_job(
    user: CurrentUser,
    job_id: JobIdPath,
    job_service: Annotated[JobService, Depends(get_job_service)],
) -> JobResponse:
    return await job_service.get_job(owner=user, job_id=job_id)


@router.delete(
    "/{job_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    # 없으면 본문 없는 204에도 `content-type: application/json`이 붙는다.
    response_class=Response,
    summary="job 삭제",
    description=(
        "삭제되지 않은 자기 job을 soft delete하고 본문 없이 204로 응답한다. 클러스터 정리는 "
        "operator가 한다. 없음·남의 것·이미 삭제됨·잘못된 ID는 구분하지 않고 같은 404다. "
        f"{_DELETE_ERRORS_DOC}"
    ),
    responses={**ERROR_404},
)
async def delete_job(
    user: CurrentUser,
    job_id: JobIdPath,
    job_service: Annotated[JobService, Depends(get_job_service)],
) -> None:
    await job_service.delete_job(owner=user, job_id=job_id)
