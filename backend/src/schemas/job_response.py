"""job 응답 모델과 `/docs` 응답 example. 목록·상세도 `JobResponse` 모양을 기본으로 쓴다."""

from typing import Any

from pydantic import BaseModel, Field

from src.models.job_models import DesiredState, Job, JobSize, JobStatus, JobType
from src.schemas.common_response import ResponseDatetime


class JobResponse(BaseModel):
    """job 정보. 매니페스트·슬롯·네임스페이스·소유자·삭제 필드는 내부 값이라 담지 않는다."""

    id: str = Field(description="job ID(소문자 16진수 24자). 서버가 만든다")
    type: JobType = Field(description="job 타입")
    name: str = Field(description="job 이름")
    size: JobSize = Field(description="크기 프리셋")
    desired_state: DesiredState = Field(
        description="원하는 상태. 생성 시 `running`. 유저가 바꾼다"
    )
    status: JobStatus = Field(
        description="관찰된 상태. 생성 시 `pending`. operator만 바꾼다"
    )
    reason: str | None = Field(description="실패 사유. 실패가 아니면 null")
    created_at: ResponseDatetime = Field(description="생성 시각(UTC, 밀리초)")
    updated_at: ResponseDatetime = Field(description="마지막 변경 시각(UTC, 밀리초)")

    @classmethod
    def from_job(cls, job: Job) -> "JobResponse":
        """`Job`에서 공개할 필드만 옮긴다. 템플릿 입력은 요청처럼 평평하게 펼친다."""
        return cls(
            id=job.id,
            type=job.type,
            name=job.name,
            size=job.template.size,
            desired_state=job.desired_state,
            status=job.status,
            reason=job.reason,
            created_at=job.created_at,
            updated_at=job.updated_at,
        )


JOB_RESPONSE_EXAMPLE: dict[str, Any] = {
    "id": "6758a1f2c3d4e5f6a7b8c9d0",
    "type": "notebook",
    "name": "ml-practice",
    "size": "small",
    "desired_state": "running",
    "status": "pending",
    "reason": None,
    "created_at": "2026-12-11T09:30:00.123Z",
    "updated_at": "2026-12-11T09:30:00.123Z",
}


class JobListResponse(BaseModel):
    """job 목록. 페이지를 나누지 않는다(유저당 최대 10개).

    목록을 객체로 감싸 두어, 나중에 페이지네이션이 필요해지면 다음 페이지 필드만 더한다.
    """

    items: list[JobResponse] = Field(
        description="삭제되지 않은 자기 job. 최신순(생성 시각, 같으면 ID 내림차순). 없으면 빈 목록"
    )

    @classmethod
    def from_jobs(cls, jobs: list[Job]) -> "JobListResponse":
        """받은 순서를 그대로 유지해 각 job을 `JobResponse`로 바꾼다(정렬은 저장소가 한다)."""
        return cls(items=[JobResponse.from_job(job) for job in jobs])


JOB_LIST_RESPONSE_EXAMPLE: dict[str, Any] = {
    "items": [
        {
            **JOB_RESPONSE_EXAMPLE,
            "id": "6758a1f2c3d4e5f6a7b8c9d1",
            "name": "data-viz",
            "size": "medium",
            "created_at": "2026-12-11T10:05:12.456Z",
            "updated_at": "2026-12-11T10:05:12.456Z",
        },
        {
            **JOB_RESPONSE_EXAMPLE,
            "status": "running",
            "updated_at": "2026-12-11T09:31:02.789Z",
        },
    ]
}
