"""job API. 모두 로그인한 유저만 쓴다."""

from typing import Annotated

from fastapi import APIRouter, Body, Depends, status

from src.core.dependencies import CurrentUser, get_job_service
from src.schemas.error_response import ERROR_400, ERROR_401, ERROR_500
from src.schemas.job_request import CREATE_JOB_EXAMPLES, CreateJobRequest
from src.schemas.job_response import JOB_RESPONSE_EXAMPLE, JobResponse
from src.services.job_service import JobService

# 에러 code 목록의 기준은 기능 문서의 에러 표다.
_CREATE_ERRORS_DOC = "에러 code: `docs/004-api-job-create/spec.md`"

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
