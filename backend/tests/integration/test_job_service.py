import asyncio
from collections import Counter
from datetime import UTC, datetime

import pytest
from pymongo.asynchronous.database import AsyncDatabase

from src.core.clock import SystemClock
from src.core.exception.my_exception import ErrorEnum, MyApiError
from src.models.job_models import Job, JobSize, NotebookTemplate
from src.models.user_models import User
from src.repository.job_repository import (
    COLLECTION_NAME,
    JobRepository,
    JobSlotConflictError,
)
from src.services.job_service import JobService

pytestmark = pytest.mark.integration

_TEMPLATE = NotebookTemplate(size=JobSize.SMALL)
_ALICE = User(
    id="alice",
    email="alice@example.com",
    password_hash="x",
    created_at=datetime(2026, 12, 11, tzinfo=UTC),
)


class CountingJobRepository(JobRepository):
    """실제 저장소에 슬롯 충돌 횟수만 센다. 경합이 정말 일어났는지 확인하는 데 쓴다."""

    def __init__(self, db: AsyncDatabase) -> None:
        super().__init__(db)
        self.slot_conflicts = 0

    async def insert(self, job: Job) -> None:
        try:
            await super().insert(job)
        except JobSlotConflictError:
            self.slot_conflicts += 1
            raise


# 실제 저장소(충돌 횟수 집계)·실제 시계로 서비스를 조립하고 연결 풀을 데운다.
# 풀이 비어 있으면 첫 요청이 혼자 먼저 끝나 경합이 일어나지 않는다.
async def _setup(db: AsyncDatabase) -> tuple[JobService, CountingJobRepository]:
    await asyncio.gather(*(db[COLLECTION_NAME].find_one({}) for _ in range(10)))
    repository = CountingJobRepository(db)
    return JobService(repository, SystemClock()), repository


# 결과를 "성공" 또는 에러 code로 세어 돌려준다.
def _outcomes(results: list[Job | BaseException]) -> Counter[str]:
    counter: Counter[str] = Counter()
    for result in results:
        if isinstance(result, MyApiError):
            counter[result.error_enum.code] += 1
        elif isinstance(result, BaseException):
            raise result
        else:
            counter["ok"] += 1
    return counter


# 같은 유저가 서로 다른 이름으로 20개를 동시에 만들면 10개만 성공한다.
async def test_concurrent_create_respects_limit(db: AsyncDatabase) -> None:
    service, repository = await _setup(db)
    results = await asyncio.gather(
        *(
            service.create_job(owner_id="alice", name=f"nb-{i}", template=_TEMPLATE)
            for i in range(20)
        ),
        return_exceptions=True,
    )
    assert _outcomes(results) == {"ok": 10, ErrorEnum.JOB_LIMIT_EXCEEDED.code: 10}
    slots = await db[COLLECTION_NAME].distinct(
        "slot", {"owner_id": "alice", "is_deleted": False}
    )
    assert sorted(slots) == list(range(10))
    assert repository.slot_conflicts > 0  # 슬롯 재시도 경로를 실제로 지났다


# 같은 이름으로 동시에 만들면 하나만 성공한다(빈 슬롯은 충분하다).
async def test_concurrent_create_same_name(db: AsyncDatabase) -> None:
    service, repository = await _setup(db)
    results = await asyncio.gather(
        *(
            service.create_job(owner_id="alice", name="same", template=_TEMPLATE)
            for _ in range(5)
        ),
        return_exceptions=True,
    )
    assert _outcomes(results) == {"ok": 1, ErrorEnum.JOB_NAME_DUPLICATED.code: 4}
    assert await db[COLLECTION_NAME].count_documents({"name": "same"}) == 1
    # 진 요청들이 같은 빈 슬롯을 두고 경쟁한 뒤 다음 슬롯에서 이름 충돌로 갔다
    assert repository.slot_conflicts > 0


# 같은 job을 동시에 삭제하면 하나만 성공하고 나머지는 404다.
async def test_concurrent_delete_same_job(db: AsyncDatabase) -> None:
    service, _ = await _setup(db)
    job = await service.create_job(owner_id="alice", name="nb", template=_TEMPLATE)
    results = await asyncio.gather(
        *(service.delete_job(owner=_ALICE, job_id=job.id) for _ in range(5)),
        return_exceptions=True,
    )
    assert results.count(None) == 1
    errors = [r for r in results if isinstance(r, MyApiError)]
    assert len(errors) == 4
    assert all(e.error_enum is ErrorEnum.JOB_NOT_FOUND for e in errors)
    document = await db[COLLECTION_NAME].find_one({"name": "nb"})
    assert document is not None
    assert document["is_deleted"] is True
    assert document["deleted_at"] is not None
