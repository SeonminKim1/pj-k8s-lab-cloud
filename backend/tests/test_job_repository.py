from datetime import UTC, datetime
from typing import cast

import pytest
from pymongo.asynchronous.database import AsyncDatabase

from src.repository.job_repository import COLLECTION_NAME, JobRepository

_NOW = datetime(2026, 12, 10, tzinfo=UTC)

# 소문자 16진수 24자가 아닌 ID. 대문자는 `ObjectId.is_valid`가 받지만 job ID로 보지 않는다.
_MALFORMED_IDS = [
    "6758A1F2C3D4E5F6A7B8C9D0",  # 대문자
    "6758a1f2c3d4e5f6a7b8c9d",  # 23자
    "6758a1f2c3d4e5f6a7b8c9d00",  # 25자
    "6758a1f2c3d4e5f6a7b8c9zz",  # 16진수가 아님
    "6758a1f2c3d4e5f6a7b8c9d0\n",  # 24자 뒤 줄바꿈(경로 %0A). re.match의 $는 통과시킨다
    "",
]


# 컬렉션 자리에 속성이 없는 object()를 둔다. DB를 건드리면 AttributeError로 실패한다.
def _repository_without_db() -> JobRepository:
    return JobRepository(cast(AsyncDatabase, {COLLECTION_NAME: object()}))


# 형식이 틀린 ID는 DB를 읽지 않고 없음이다.
@pytest.mark.parametrize("job_id", _MALFORMED_IDS)
async def test_find_active_by_id_malformed(job_id: str) -> None:
    repository = _repository_without_db()
    assert await repository.find_active_by_id(owner_id="alice", job_id=job_id) is None


# 삭제도 같은 형식 검사를 쓴다. 형식이 틀린 ID는 DB를 쓰지 않고 False다.
@pytest.mark.parametrize("job_id", _MALFORMED_IDS)
async def test_soft_delete_malformed(job_id: str) -> None:
    repository = _repository_without_db()
    assert (
        await repository.soft_delete(owner_id="alice", job_id=job_id, now=_NOW) is False
    )
