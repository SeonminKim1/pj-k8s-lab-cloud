from datetime import UTC, datetime, timedelta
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
from src.models.user_models import User
from src.repository.job_repository import JobRepository
from src.schemas.job_request import CreateJobRequest
from src.services.job_service import JobService
from tests.fakes import FakeClock, FakeJobRepository

_NOW = datetime(2026, 12, 10, 1, 2, 3, 456000, tzinfo=UTC)
_TEMPLATE = NotebookTemplate(size=JobSize.SMALL)


# 가짜 저장소·시계를 넣은 서비스.
def _service(repository: FakeJobRepository) -> JobService:
    return JobService(cast(JobRepository, repository), FakeClock(_NOW))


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
    assert job.resources[0]["metadata"]["labels"]["k8slab.io/workspace"] == job.name
    assert job.resources[0]["metadata"]["ownerReferences"][0]["uid"] == job.id


# 빈 슬롯 중 가장 작은 번호를 쓴다(삭제로 생긴 빈자리 포함).
async def test_create_job_uses_lowest_free_slot() -> None:
    repository = FakeJobRepository()
    service = _service(repository)
    jobs = await _create_many(service, 3)
    await service.delete_job(owner=_user("alice"), job_id=jobs[1].id)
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
    await service.delete_job(owner=_user("alice"), job_id=old.id)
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


def _user(user_id: str) -> User:
    return User(
        id=user_id, email=f"{user_id}@example.com", password_hash="x", created_at=_NOW
    )


# API용 생성: 소유자는 인증된 유저, 크기는 기본 small, 응답에는 내부 필드가 없다.
async def test_create() -> None:
    repository = FakeJobRepository()
    request = CreateJobRequest.model_validate(
        {"name": "ml-practice", "type": "notebook", "owner_id": "mallory"}
    )
    response = await _service(repository).create(owner=_user("alice"), request=request)

    [job] = repository.jobs
    assert job.owner_id == "alice"
    assert job.template.size is JobSize.SMALL
    assert response.model_dump(mode="json") == {
        "id": job.id,
        "type": "notebook",
        "name": "ml-practice",
        "size": "small",
        "desired_state": "running",
        "status": "pending",
        "reason": None,
        "created_at": "2026-12-10T01:02:03.456Z",
        "updated_at": "2026-12-10T01:02:03.456Z",
    }


# 요청 스키마가 넓어져 처리하지 않는 타입이 들어오면 notebook을 만들지 않고 실패한다.
async def test_create_unhandled_type() -> None:
    repository = FakeJobRepository()
    request = CreateJobRequest.model_construct(
        name="site", type="web", size=JobSize.SMALL
    )
    with pytest.raises(ValueError, match="처리하지 않는 job 타입"):
        await _service(repository).create(owner=_user("alice"), request=request)
    assert repository.jobs == []


# 고른 크기가 템플릿 입력으로 저장된다.
async def test_create_with_size() -> None:
    repository = FakeJobRepository()
    request = CreateJobRequest.model_validate(
        {"name": "ml-practice", "type": "notebook", "size": "large"}
    )
    response = await _service(repository).create(owner=_user("alice"), request=request)
    assert repository.jobs[0].template.size is JobSize.LARGE
    assert response.size is JobSize.LARGE


# 한도·중복 에러는 create_job의 것이 그대로 나간다. 다른 유저와는 이름이 겹쳐도 된다.
async def test_create_errors() -> None:
    repository = FakeJobRepository()
    service = _service(repository)
    alice = _user("alice")
    request = CreateJobRequest.model_validate({"name": "nb-0", "type": "notebook"})

    await service.create(owner=_user("bob"), request=request)
    await _create_many(service, 10)
    with pytest.raises(MyApiError) as exc_info:
        await service.create(owner=alice, request=request)
    assert exc_info.value.error_enum is ErrorEnum.JOB_LIMIT_EXCEEDED

    await service.delete_job(owner=_user("alice"), job_id=repository.jobs[-1].id)
    with pytest.raises(MyApiError) as exc_info:
        await service.create(owner=alice, request=request)
    assert exc_info.value.error_enum is ErrorEnum.JOB_NAME_DUPLICATED


# 정상 삭제: soft delete하고 시계의 시각을 쓴다.
async def test_delete_job() -> None:
    repository = FakeJobRepository()
    service = _service(repository)
    job = await service.create_job(owner_id="alice", name="nb", template=_TEMPLATE)
    await service.delete_job(owner=_user("alice"), job_id=job.id)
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
        await service.delete_job(owner=_user("alice"), job_id=job.id)
    elif case == "bad_id":
        job_id = "not-an-id"
    with pytest.raises(MyApiError) as error:
        await service.delete_job(owner=_user(owner_id), job_id=job_id)
    assert error.value.error_enum is ErrorEnum.JOB_NOT_FOUND


# 목록: 인증된 유저의 삭제되지 않은 job만 최신순. 응답에는 내부 필드가 없다.
async def test_list_jobs() -> None:
    repository = FakeJobRepository()
    service = _service(repository)
    older, deleted = await _create_many(service, 2)
    newer = older.model_copy(
        update={
            "id": repository.new_id(),
            "name": "newer",
            "slot": 5,
            "created_at": _NOW + timedelta(milliseconds=1),
        }
    )
    await repository.insert(newer)
    await service.delete_job(owner=_user("alice"), job_id=deleted.id)
    await service.create_job(owner_id="bob", name="bob-nb", template=_TEMPLATE)

    response = await service.list_jobs(owner=_user("alice"), status=None)

    assert [item.id for item in response.items] == [newer.id, older.id]
    assert set(response.model_dump()["items"][0]) == {
        "id",
        "type",
        "name",
        "size",
        "desired_state",
        "status",
        "reason",
        "created_at",
        "updated_at",
    }


# status를 저장소에 넘겨 그 상태만 받는다.
async def test_list_jobs_status_filter() -> None:
    repository = FakeJobRepository()
    service = _service(repository)
    [pending] = await _create_many(service, 1)
    failed = pending.model_copy(
        update={
            "id": repository.new_id(),
            "name": "failed",
            "slot": 1,
            "status": JobStatus.FAILED,
        }
    )
    await repository.insert(failed)

    response = await service.list_jobs(owner=_user("alice"), status=JobStatus.FAILED)
    assert [item.id for item in response.items] == [failed.id]
    assert pending.id not in {item.id for item in response.items}


# job이 없으면 빈 목록이다.
async def test_list_jobs_empty() -> None:
    response = await _service(FakeJobRepository()).list_jobs(
        owner=_user("alice"), status=None
    )
    assert response.items == []


# 상세: 인증된 유저의 자기 job을 응답으로 바꾼다. 응답에는 내부 필드가 없다.
async def test_get_job() -> None:
    repository = FakeJobRepository()
    service = _service(repository)
    [job] = await _create_many(service, 1)

    response = await service.get_job(owner=_user("alice"), job_id=job.id)

    assert response.id == job.id
    assert response.name == job.name
    assert response.status is JobStatus.PENDING
    assert set(response.model_dump()) == {
        "id",
        "type",
        "name",
        "size",
        "desired_state",
        "status",
        "reason",
        "created_at",
        "updated_at",
    }


# 없음·남의 것·삭제됨은 모두 같은 JOB_NOT_FOUND.
# 잘못된 ID를 거르는 것은 저장소다(저장소 테스트에서 확인). 여기서는 없음을 404로 바꾸는지만 본다.
@pytest.mark.parametrize("case", ["missing", "other_owner", "deleted"])
async def test_get_job_not_found(case: str) -> None:
    repository = FakeJobRepository()
    service = _service(repository)
    [job] = await _create_many(service, 1)
    owner_id, job_id = "alice", job.id
    if case == "missing":
        job_id = "f" * 24
    elif case == "other_owner":
        owner_id = "bob"
    elif case == "deleted":
        await service.delete_job(owner=_user("alice"), job_id=job.id)
    with pytest.raises(MyApiError) as error:
        await service.get_job(owner=_user(owner_id), job_id=job_id)
    assert error.value.error_enum is ErrorEnum.JOB_NOT_FOUND
