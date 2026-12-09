"""job 도메인 모델: `jobs` 문서, 템플릿 입력, 크기 프리셋."""

from enum import StrEnum
from typing import Any

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, model_validator

from src.models.k8s_names import JobName, UserId, namespace_for

# 유저당 삭제되지 않은 job 최대 개수. 슬롯 번호는 0 ~ MAX_JOBS_PER_USER-1.
MAX_JOBS_PER_USER = 10


class JobType(StrEnum):
    """job 타입. 타입을 추가하면 템플릿 모델과 매니페스트 생성 함수도 함께 늘린다."""

    NOTEBOOK = "notebook"


class JobSize(StrEnum):
    """크기 프리셋 이름."""

    SMALL = "small"
    MEDIUM = "medium"
    LARGE = "large"


class DesiredState(StrEnum):
    """유저가 원하는 상태. 유저가 바꾸는 유일한 상태다."""

    RUNNING = "running"
    STOPPED = "stopped"


class JobStatus(StrEnum):
    """관찰된 상태. operator만 바꾼다."""

    PENDING = "pending"
    RUNNING = "running"
    STOPPED = "stopped"
    FAILED = "failed"


class SizePreset(BaseModel):
    """크기 프리셋 하나의 리소스 값. CPU·메모리는 requests와 limits에 같은 값으로 쓴다."""

    model_config = ConfigDict(frozen=True)

    cpu: str = Field(description="CPU 양(쿠버네티스 수량 표기, 예: 500m)")
    memory: str = Field(description="메모리 양(예: 1Gi)")
    storage: str = Field(description="PVC 저장 용량(예: 5Gi)")


SIZE_PRESETS: dict[JobSize, SizePreset] = {
    JobSize.SMALL: SizePreset(cpu="500m", memory="1Gi", storage="5Gi"),
    JobSize.MEDIUM: SizePreset(cpu="1", memory="2Gi", storage="10Gi"),
    JobSize.LARGE: SizePreset(cpu="2", memory="4Gi", storage="20Gi"),
}


class NotebookTemplate(BaseModel):
    """notebook 타입의 유저 입력. 이름 외에 유저가 정하는 값은 크기뿐이다."""

    size: JobSize = Field(description="크기 프리셋. 유저가 고른다")


class Job(BaseModel):
    """`jobs` 컬렉션 문서. id는 문자열로 다루고 ObjectId 변환은 저장소에서만 한다."""

    id: str = Field(
        description="job ID(ObjectId 16진수 24자). 서버가 insert 전에 만든다",
        pattern=r"^[0-9a-f]{24}$",
    )
    owner_id: UserId = Field(description="소유자 유저 ID. 호출자가 넘긴다")
    namespace: str = Field(
        description="리소스를 두는 네임스페이스 `user-{owner_id}`. 서버가 정한다"
    )
    name: JobName = Field(description="job 이름(DNS-1035 label, 1~30자). 유저가 정한다")
    type: JobType = Field(description="job 타입. 서버가 정한다")
    template: NotebookTemplate = Field(description="유저의 템플릿 입력")
    resources: list[dict[str, Any]] = Field(
        description="매니페스트 원본(PVC, Deployment, Service 순서). 서버가 만든다"
    )
    slot: int = Field(
        ge=0, lt=MAX_JOBS_PER_USER, description="개수 제한용 슬롯 번호. 서버가 정한다"
    )
    desired_state: DesiredState = Field(description="원하는 상태. 생성 시 running")
    status: JobStatus = Field(
        description="관찰된 상태. 생성 시 pending, 이후 operator만 바꾼다"
    )
    reason: str | None = Field(default=None, description="실패 사유. operator만 쓴다")
    is_deleted: bool = Field(default=False, description="soft delete 여부")
    created_at: AwareDatetime = Field(description="생성 시각(UTC, 밀리초)")
    updated_at: AwareDatetime = Field(description="마지막 변경 시각(UTC, 밀리초)")
    deleted_at: AwareDatetime | None = Field(
        default=None, description="삭제 시각(UTC, 밀리초)"
    )

    @model_validator(mode="after")
    def _check_namespace(self) -> "Job":
        """네임스페이스는 항상 소유자 전용 `user-{owner_id}`여야 한다."""
        if self.namespace != namespace_for(self.owner_id):
            raise ValueError("namespace는 user-{owner_id}여야 합니다.")
        return self
