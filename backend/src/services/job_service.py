"""job 생성·목록·상세·삭제 규칙(개수 제한, 이름 중복, soft delete)."""

from datetime import datetime
from typing import Any

from src.core.clock import Clock
from src.core.exception.my_exception import ErrorEnum, MyApiError
from src.models.job_models import (
    MAX_JOBS_PER_USER,
    DesiredState,
    Job,
    JobStatus,
    JobType,
    NotebookTemplate,
)
from src.models.k8s_names import JobName, UserId, namespace_for
from src.models.user_models import User
from src.models.workspace_models import (
    Workspace,
    WorkspaceSize,
    WorkspaceSpec,
    WorkspaceType,
)
from src.repository.job_repository import (
    JobNameConflictError,
    JobRepository,
    JobSlotConflictError,
)
from src.schemas.job_request import CreateJobRequest
from src.schemas.job_response import JobListResponse, JobResponse
from src.services.workspace_templates import build_manifests


def render_job_manifests(
    *,
    job_id: str,
    namespace: str,
    name: str,
    template: NotebookTemplate,
    created_at: datetime,
) -> list[dict[str, Any]]:
    """job을 `Workspace` 렌더러 입력으로 바꿔 매니페스트를 만든다(`api-workspace`에서 없앤다).

    job에는 CR uid가 없어 job ID를 uid 자리에 넣는다. 이 매니페스트는 저장만 하고
    클러스터에 apply하지 않으므로 ownerReferences의 uid가 실제 CR을 가리키지 않아도 된다.
    """
    workspace = Workspace(
        name=name,
        namespace=namespace,
        uid=job_id,
        generation=1,
        created_at=created_at,
        deleting=False,
        spec=WorkspaceSpec(
            type=WorkspaceType.NOTEBOOK,
            size=WorkspaceSize(template.size.value),
        ),
    )
    return build_manifests(workspace)


class JobService:
    """job 도메인 로직. 저장은 저장소에, 현재 시각은 주입받은 시계에 맡긴다."""

    def __init__(self, repository: JobRepository, clock: Clock) -> None:
        self._repository = repository
        self._clock = clock

    async def create(self, *, owner: User, request: CreateJobRequest) -> JobResponse:
        """API용 생성: 요청을 템플릿 입력으로 바꿔 `create_job`을 부르고 응답으로 돌려준다.

        소유자는 인증된 유저(`owner.id`)만 쓴다. 요청 본문에는 소유자 필드가 없다.
        타입을 더하면 여기서 타입별 템플릿으로 나눈다.
        """
        # 처리하지 않는 타입은 notebook으로 만들지 않고 실패시킨다(요청 스키마만 넓히는 실수 방지).
        if request.type is not JobType.NOTEBOOK:
            raise ValueError(f"처리하지 않는 job 타입: {request.type}")
        job = await self.create_job(
            owner_id=owner.id,
            name=request.name,
            template=NotebookTemplate(size=request.size),
        )
        return JobResponse.from_job(job)

    async def list_jobs(
        self, *, owner: User, status: JobStatus | None
    ) -> JobListResponse:
        """API용 목록: 인증된 유저의 삭제되지 않은 job을 최신순으로. status가 있으면 그 상태만.

        페이지를 나누지 않는다(유저당 최대 10개). 정렬은 저장소가 한다.
        """
        jobs = await self._repository.find_active_by_owner(
            owner_id=owner.id, status=status
        )
        return JobListResponse.from_jobs(jobs)

    async def get_job(self, *, owner: User, job_id: str) -> JobResponse:
        """API용 상세: 인증된 유저의 삭제되지 않은 job 하나. 없으면 `JOB_NOT_FOUND`.

        없음·남의 것·삭제됨·잘못된 ID를 구분하지 않는다. ID 형식은 저장소가 본다.
        """
        job = await self._repository.find_active_by_id(owner_id=owner.id, job_id=job_id)
        if job is None:
            raise MyApiError(ErrorEnum.JOB_NOT_FOUND)
        return JobResponse.from_job(job)

    async def create_job(
        self, *, owner_id: UserId, name: JobName, template: NotebookTemplate
    ) -> Job:
        """notebook job을 만든다. 빈 슬롯이 없으면 한도 초과, 같은 이름이면 중복 에러.

        owner_id·name은 호출 쪽(요청 스키마)에서 형식 검증을 마친 값이어야 한다.
        """
        # 1. 사용 중 슬롯을 읽어 빈 슬롯을 작은 번호부터 고른다.
        used_slots = await self._repository.find_used_slots(owner_id)
        free_slots = [s for s in range(MAX_JOBS_PER_USER) if s not in used_slots]
        if not free_slots:
            raise MyApiError(ErrorEnum.JOB_LIMIT_EXCEEDED)

        job_id = self._repository.new_id()
        namespace = namespace_for(owner_id)
        now = self._clock.now()
        resources = render_job_manifests(
            job_id=job_id,
            namespace=namespace,
            name=name,
            template=template,
            created_at=now,
        )

        # 2. 빈 슬롯마다 insert를 시도한다. 슬롯 충돌은 동시 요청이 먼저 가져간 것이다.
        for slot in free_slots:
            job = Job(
                id=job_id,
                owner_id=owner_id,
                namespace=namespace,
                name=name,
                type=JobType.NOTEBOOK,
                template=template,
                resources=resources,
                slot=slot,
                desired_state=DesiredState.RUNNING,
                status=JobStatus.PENDING,
                created_at=now,
                updated_at=now,
            )
            try:
                await self._repository.insert(job)
            except JobSlotConflictError:
                continue
            except JobNameConflictError:
                raise MyApiError(ErrorEnum.JOB_NAME_DUPLICATED) from None
            return job

        # 3. 시도한 빈 슬롯을 모두 다른 요청이 가져갔다.
        raise MyApiError(ErrorEnum.JOB_LIMIT_EXCEEDED)

    async def delete_job(self, *, owner: User, job_id: str) -> None:
        """인증된 유저의 job을 soft delete한다. 없음·남의 것·이미 삭제됨·잘못된 ID는 모두 같은 404.

        ID 형식은 저장소가 본다. 클러스터 정리는 operator가 한다.
        """
        deleted = await self._repository.soft_delete(
            owner_id=owner.id, job_id=job_id, now=self._clock.now()
        )
        if not deleted:
            raise MyApiError(ErrorEnum.JOB_NOT_FOUND)
