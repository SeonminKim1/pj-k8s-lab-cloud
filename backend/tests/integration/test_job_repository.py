from datetime import UTC, datetime, timedelta

import pytest
from bson import ObjectId
from pymongo.asynchronous.database import AsyncDatabase

from src.models.job_models import (
    DesiredState,
    Job,
    JobSize,
    JobStatus,
    JobType,
    NotebookTemplate,
)
from src.models.k8s_names import namespace_for
from src.repository.job_repository import (
    COLLECTION_NAME,
    JobNameConflictError,
    JobRepository,
    JobSlotConflictError,
)
from src.services.job_service import render_job_manifests

pytestmark = pytest.mark.integration

_NOW = datetime(2026, 12, 10, 0, 0, 0, tzinfo=UTC)


# 저장용 job 하나. 테스트에 필요한 값(소유자·이름·슬롯·상태·생성 시각)만 받는다.
# ID는 매번 새 ObjectId라 나중에 만든 job의 ID가 더 크다.
def _job(
    *,
    owner_id: str = "alice",
    name: str = "nb",
    slot: int = 0,
    status: JobStatus = JobStatus.PENDING,
    created_at: datetime = _NOW,
) -> Job:
    job_id = str(ObjectId())
    template = NotebookTemplate(size=JobSize.SMALL)
    return Job(
        id=job_id,
        owner_id=owner_id,
        namespace=namespace_for(owner_id),
        name=name,
        type=JobType.NOTEBOOK,
        template=template,
        # 실제 매니페스트를 넣어 라벨 키의 점(.)이 저장되는지도 확인한다.
        resources=render_job_manifests(
            job_id=job_id,
            namespace=namespace_for(owner_id),
            name=name,
            template=template,
            created_at=created_at,
        ),
        slot=slot,
        desired_state=DesiredState.RUNNING,
        status=status,
        created_at=created_at,
        updated_at=created_at,
    )


# 저장한 문서: _id는 ObjectId, enum은 문자열, 시각은 UTC로 돌아온다.
# is_deleted가 실제로 있어야 부분 유니크 인덱스가 검사하므로 함께 확인한다.
async def test_insert_stores_document(db: AsyncDatabase) -> None:
    job = _job()
    await JobRepository(db).insert(job)
    document = await db[COLLECTION_NAME].find_one({"_id": ObjectId(job.id)})
    assert document is not None
    assert document["status"] == "pending"
    assert document["template"] == {"size": "small"}
    assert document["created_at"] == _NOW
    assert document["is_deleted"] is False
    assert "id" not in document
    labels = document["resources"][0]["metadata"]["labels"]
    assert labels["app.kubernetes.io/managed-by"] == "k8s-lab-operator"


# 앱을 띄울 때마다 인덱스를 만들어도 에러가 없다.
async def test_ensure_indexes_is_idempotent(db: AsyncDatabase) -> None:
    await JobRepository(db).ensure_indexes()


# 같은 슬롯이면 슬롯 충돌로 구분한다.
async def test_insert_slot_conflict(db: AsyncDatabase) -> None:
    repository = JobRepository(db)
    await repository.insert(_job(name="a", slot=0))
    with pytest.raises(JobSlotConflictError):
        await repository.insert(_job(name="b", slot=0))


# 같은 이름이면 이름 충돌로 구분한다.
async def test_insert_name_conflict(db: AsyncDatabase) -> None:
    repository = JobRepository(db)
    await repository.insert(_job(name="a", slot=0))
    with pytest.raises(JobNameConflictError):
        await repository.insert(_job(name="a", slot=1))


# 다른 유저는 같은 이름·슬롯을 쓸 수 있다.
async def test_other_owner_is_independent(db: AsyncDatabase) -> None:
    repository = JobRepository(db)
    await repository.insert(_job(owner_id="alice", name="a", slot=0))
    await repository.insert(_job(owner_id="bob", name="a", slot=0))


# 사용 중 슬롯은 삭제되지 않은 job만 센다.
async def test_find_used_slots_excludes_deleted(db: AsyncDatabase) -> None:
    repository = JobRepository(db)
    kept, deleted = _job(name="a", slot=0), _job(name="b", slot=3)
    await repository.insert(kept)
    await repository.insert(deleted)
    await repository.soft_delete(owner_id="alice", job_id=deleted.id, now=_NOW)
    assert await repository.find_used_slots("alice") == {0}


# 영문자가 든 ID로 바꾼 job. 숫자뿐인 ObjectId는 대문자로 바꿔도 같아 대문자 ID 검사가 무의미해진다.
def _with_letter_id(job: Job) -> Job:
    job_id = str(ObjectId())
    while job_id.upper() == job_id:
        job_id = str(ObjectId())
    return job.model_copy(update={"id": job_id})


# soft delete: 자기 job만, 한 번만 성공한다. 남의 것·이미 삭제됨·잘못된 ID는 False.
async def test_soft_delete_conditions(db: AsyncDatabase) -> None:
    repository = JobRepository(db)
    job = _with_letter_id(_job())
    await repository.insert(job)
    assert (
        await repository.soft_delete(owner_id="bob", job_id=job.id, now=_NOW) is False
    )
    # 대문자 ID는 성공 삭제 전에 본다. 살아 있는 job이어도 대문자 ID로는 지워지지 않는다.
    assert (
        await repository.soft_delete(owner_id="alice", job_id=job.id.upper(), now=_NOW)
        is False
    )
    assert (
        await repository.soft_delete(owner_id="alice", job_id=job.id, now=_NOW) is True
    )
    assert (
        await repository.soft_delete(owner_id="alice", job_id=job.id, now=_NOW) is False
    )
    assert (
        await repository.soft_delete(owner_id="alice", job_id="bad", now=_NOW) is False
    )
    document = await db[COLLECTION_NAME].find_one({"_id": ObjectId(job.id)})
    assert document is not None
    assert document["is_deleted"] is True
    assert document["deleted_at"] == _NOW


# 삭제하면 같은 이름·슬롯을 다시 쓸 수 있다.
async def test_reuse_after_delete(db: AsyncDatabase) -> None:
    repository = JobRepository(db)
    old = _job(name="a", slot=0)
    await repository.insert(old)
    await repository.soft_delete(owner_id="alice", job_id=old.id, now=_NOW)
    await repository.insert(_job(name="a", slot=0))


# 목록: 생성 시각 내림차순, 같은 시각이면 _id 내림차순. 삭제된 job과 다른 유저의 job은 없다.
async def test_find_active_by_owner_order_and_scope(db: AsyncDatabase) -> None:
    repository = JobRepository(db)
    same_first = _job(name="same-a", slot=1)
    same_second = _job(name="same-b", slot=2)
    # 생성 시각은 가장 이르지만 _id는 가장 크다. _id만으로 정렬하면 맨 앞에 와서 실패한다.
    older = _job(name="older", slot=0, created_at=_NOW - timedelta(milliseconds=1))
    deleted = _job(name="deleted", slot=3)
    for job in (older, same_first, same_second, deleted):
        await repository.insert(job)
    await repository.insert(_job(owner_id="bob", name="bob-nb"))
    await repository.soft_delete(owner_id="alice", job_id=deleted.id, now=_NOW)

    jobs = await repository.find_active_by_owner(owner_id="alice", status=None)

    assert [j.id for j in jobs] == [same_second.id, same_first.id, older.id]
    # 문서에서 되살린 job이 저장한 것과 같다(_id → id, UTC 시각, 라벨 키의 점).
    assert jobs[-1] == older


# 상태 필터를 주면 그 상태만 돌려준다. 맞는 job이 없으면 빈 목록이다.
async def test_find_active_by_owner_status_filter(db: AsyncDatabase) -> None:
    repository = JobRepository(db)
    failed = _job(name="failed", slot=0, status=JobStatus.FAILED)
    await repository.insert(failed)
    await repository.insert(_job(name="pending", slot=1))

    found = await repository.find_active_by_owner(
        owner_id="alice", status=JobStatus.FAILED
    )
    assert [j.id for j in found] == [failed.id]
    assert (
        await repository.find_active_by_owner(
            owner_id="alice", status=JobStatus.STOPPED
        )
        == []
    )


# 상세: 자기 job이면 저장한 그대로 돌려준다. 남의 것·삭제됨·대문자 ID·없는 ID는 None.
async def test_find_active_by_id(db: AsyncDatabase) -> None:
    repository = JobRepository(db)
    job, deleted = _with_letter_id(_job(name="a", slot=0)), _job(name="b", slot=1)
    await repository.insert(job)
    await repository.insert(deleted)
    await repository.soft_delete(owner_id="alice", job_id=deleted.id, now=_NOW)

    assert await repository.find_active_by_id(owner_id="alice", job_id=job.id) == job
    for owner_id, job_id in [
        ("bob", job.id),
        ("alice", deleted.id),
        ("alice", job.id.upper()),
        ("alice", str(ObjectId())),
    ]:
        assert (
            await repository.find_active_by_id(owner_id=owner_id, job_id=job_id) is None
        )
