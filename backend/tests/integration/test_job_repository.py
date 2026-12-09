from datetime import UTC, datetime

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
from src.services.job_templates import build_notebook_manifests

pytestmark = pytest.mark.integration

_NOW = datetime(2026, 12, 10, 0, 0, 0, tzinfo=UTC)


# 저장용 job 하나. 테스트에 필요한 값(소유자·이름·슬롯)만 받는다.
def _job(*, owner_id: str = "alice", name: str = "nb", slot: int = 0) -> Job:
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
        resources=build_notebook_manifests(
            job_id=job_id,
            namespace=namespace_for(owner_id),
            name=name,
            template=template,
        ),
        slot=slot,
        desired_state=DesiredState.RUNNING,
        status=JobStatus.PENDING,
        created_at=_NOW,
        updated_at=_NOW,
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


# soft delete: 자기 job만, 한 번만 성공한다. 남의 것·이미 삭제됨·잘못된 ID는 False.
async def test_soft_delete_conditions(db: AsyncDatabase) -> None:
    repository = JobRepository(db)
    job = _job()
    await repository.insert(job)
    assert (
        await repository.soft_delete(owner_id="bob", job_id=job.id, now=_NOW) is False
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
