"""job 응답 모델과 `/docs` 응답 example. 이후 목록·상세도 이 모양을 기본으로 쓴다."""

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
