from datetime import UTC, datetime
from typing import cast

import pytest

from src.core.exception.my_exception import ErrorEnum, MyApiError
from src.models.job_models import (
    DesiredState,
    Job,
    JobSize,
    JobStatus,
    NotebookTemplate,
)
from src.repository.job_repository import (
    JobNameConflictError,
    JobRepository,
    JobSlotConflictError,
)
from src.services.job_service import JobService

_NOW = datetime(2026, 12, 10, 1, 2, 3, 456000, tzinfo=UTC)
_TEMPLATE = NotebookTemplate(size=JobSize.SMALL)


class FakeClock:
    """항상 같은 시각을 돌려주는 가짜 시계."""

    def now(self) -> datetime:
        return _NOW


class FakeJobRepository:
    """메모리 저장소. 부분 유니크 인덱스(삭제 안 된 job의 슬롯·이름)를 흉내 낸다."""

    def __init__(self) -> None:
        self.jobs: list[Job] = []
        # 동시 요청이 먼저 가져간 것처럼 insert 때 충돌을 낼 슬롯.
        self.stolen_slots: set[int] = set()
        self._next_id = 0

    def new_id(self) -> str:
        self._next_id += 1
        return f"{self._next_id:024x}"

    def _active(self, owner_id: str) -> list[Job]:
        return [j for j in self.jobs if j.owner_id == owner_id and not j.is_deleted]

    async def find_used_slots(self, owner_id: str) -> set[int]:
        return {j.slot for j in self._active(owner_id)}

    async def insert(self, job: Job) -> None:
        active = self._active(job.owner_id)
        if job.slot in self.stolen_slots or any(j.slot == job.slot for j in active):
            raise JobSlotConflictError
        if any(j.name == job.name for j in active):
            raise JobNameConflictError
        self.jobs.append(job)

    async def soft_delete(self, *, owner_id: str, job_id: str, now: datetime) -> bool:
        for job in self._active(owner_id):
            if job.id == job_id:
                job.is_deleted = True
                job.deleted_at = now
                job.updated_at = now
                return True
        return False


# 가짜 저장소·시계를 넣은 서비스.
def _service(repository: FakeJobRepository) -> JobService:
    return JobService(cast(JobRepository, repository), FakeClock())


# 테스트 준비용: 이름 n개짜리 job을 미리 만든다.
async def _create_many(service: JobService, count: int) -> list[Job]:
    return [
        await service.create_job(owner_id="alice", name=f"nb-{i}", template=_TEMPLATE)
        for i in range(count)
    ]


# 정상 생성: 초기 상태, 네임스페이스, 매니페스트, 시각이 채워진다.
async def test_create_job() -> None:
    repository = FakeJobRepository()
    job = await _service(repository).create_job(
        owner_id="alice", name="my-notebook", template=_TEMPLATE
    )
    assert repository.jobs == [job]
    assert job.slot == 0
    assert job.namespace == "user-alice"
    assert job.desired_state is DesiredState.RUNNING
    assert job.status is JobStatus.PENDING
    assert job.created_at == job.updated_at == _NOW
    assert [r["kind"] for r in job.resources] == [
        "PersistentVolumeClaim",
        "Deployment",
        "Service",
    ]
    assert job.resources[0]["metadata"]["labels"]["job-id"] == job.id


# 빈 슬롯 중 가장 작은 번호를 쓴다(삭제로 생긴 빈자리 포함).
async def test_create_job_uses_lowest_free_slot() -> None:
    repository = FakeJobRepository()
    service = _service(repository)
    jobs = await _create_many(service, 3)
    await service.delete_job(owner_id="alice", job_id=jobs[1].id)
    job = await service.create_job(owner_id="alice", name="new", template=_TEMPLATE)
    assert job.slot == 1


# 10개가 차 있으면 한도 초과. 저장하지 않는다.
async def test_create_job_limit_exceeded() -> None:
    repository = FakeJobRepository()
    service = _service(repository)
    await _create_many(service, 10)
    with pytest.raises(MyApiError) as error:
        await service.create_job(owner_id="alice", name="eleventh", template=_TEMPLATE)
    assert error.value.error_enum is ErrorEnum.JOB_LIMIT_EXCEEDED
    assert len(repository.jobs) == 10


# 삭제되지 않은 자기 job과 이름이 같으면 중복.
async def test_create_job_name_duplicated() -> None:
    repository = FakeJobRepository()
    service = _service(repository)
    await service.create_job(owner_id="alice", name="dup", template=_TEMPLATE)
    with pytest.raises(MyApiError) as error:
        await service.create_job(owner_id="alice", name="dup", template=_TEMPLATE)
    assert error.value.error_enum is ErrorEnum.JOB_NAME_DUPLICATED


# 삭제한 job의 이름은 다시 쓸 수 있다.
async def test_create_job_reuses_deleted_name() -> None:
    repository = FakeJobRepository()
    service = _service(repository)
    old = await service.create_job(owner_id="alice", name="nb", template=_TEMPLATE)
    await service.delete_job(owner_id="alice", job_id=old.id)
    new = await service.create_job(owner_id="alice", name="nb", template=_TEMPLATE)
    assert new.slot == old.slot


# 다른 요청이 슬롯을 먼저 가져가면 다음 빈 슬롯으로 넘어간다.
async def test_create_job_skips_stolen_slot() -> None:
    repository = FakeJobRepository()
    repository.stolen_slots = {0, 1}
    job = await _service(repository).create_job(
        owner_id="alice", name="nb", template=_TEMPLATE
    )
    assert job.slot == 2


# 슬롯이 충돌해 다음 슬롯으로 넘어간 뒤 이름이 겹치면 이름 중복.
async def test_create_job_name_duplicated_after_stolen_slot() -> None:
    repository = FakeJobRepository()
    service = _service(repository)
    await service.create_job(owner_id="alice", name="nb", template=_TEMPLATE)
    repository.stolen_slots = {1}
    with pytest.raises(MyApiError) as error:
        await service.create_job(owner_id="alice", name="nb", template=_TEMPLATE)
    assert error.value.error_enum is ErrorEnum.JOB_NAME_DUPLICATED


# 빈 슬롯을 모두 다른 요청이 가져가면 한도 초과.
async def test_create_job_all_free_slots_stolen() -> None:
    repository = FakeJobRepository()
    repository.stolen_slots = set(range(10))
    with pytest.raises(MyApiError) as error:
        await _service(repository).create_job(
            owner_id="alice", name="nb", template=_TEMPLATE
        )
    assert error.value.error_enum is ErrorEnum.JOB_LIMIT_EXCEEDED


# 정상 삭제: soft delete하고 시계의 시각을 쓴다.
async def test_delete_job() -> None:
    repository = FakeJobRepository()
    service = _service(repository)
    job = await service.create_job(owner_id="alice", name="nb", template=_TEMPLATE)
    await service.delete_job(owner_id="alice", job_id=job.id)
    assert repository.jobs[0].is_deleted is True
    assert repository.jobs[0].deleted_at == _NOW
    assert repository.jobs[0].updated_at == _NOW


# 없음·남의 것·이미 삭제됨·잘못된 ID는 모두 같은 404.
# 잘못된 ID를 실제로 거르는 것은 저장소다(통합 테스트에서 확인). 여기서는 서비스가 404로 바꾸는지만 본다.
@pytest.mark.parametrize(
    "case", ["missing", "other_owner", "already_deleted", "bad_id"]
)
async def test_delete_job_not_found(case: str) -> None:
    repository = FakeJobRepository()
    service = _service(repository)
    job = await service.create_job(owner_id="alice", name="nb", template=_TEMPLATE)
    owner_id, job_id = "alice", job.id
    if case == "missing":
        job_id = "f" * 24
    elif case == "other_owner":
        owner_id = "bob"
    elif case == "already_deleted":
        await service.delete_job(owner_id="alice", job_id=job.id)
    elif case == "bad_id":
        job_id = "not-an-id"
    with pytest.raises(MyApiError) as error:
        await service.delete_job(owner_id=owner_id, job_id=job_id)
    assert error.value.error_enum is ErrorEnum.JOB_NOT_FOUND
