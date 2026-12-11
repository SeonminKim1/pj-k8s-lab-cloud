from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor

import pytest
from fastapi.testclient import TestClient
from pymongo import AsyncMongoClient, MongoClient
from pymongo.asynchronous.database import AsyncDatabase

from src import main
from src.models.job_models import MAX_JOBS_PER_USER, Job
from src.repository.job_repository import COLLECTION_NAME as JOBS_COLLECTION
from src.repository.job_repository import JobRepository, JobSlotConflictError

from .conftest import MONGODB_TEST_URL, TEST_DB_NAME

pytestmark = pytest.mark.integration

_PASSWORD = "correct-horse-battery"
_REQUESTS = 15
_LETTER_ID = "6758a1f2c3d4e5f6a7b8c9d0"


@pytest.fixture
def client(db: AsyncDatabase, monkeypatch: pytest.MonkeyPatch) -> Iterator[TestClient]:
    """실제 lifespan(JWT 설정·해시 풀·테스트 DB 인덱스)으로 띄운 앱. db fixture가 컬렉션을 비운다."""
    monkeypatch.setattr(
        main,
        "create_mongo_client",
        lambda: AsyncMongoClient(
            MONGODB_TEST_URL, tz_aware=True, serverSelectionTimeoutMS=2000
        ),
    )
    monkeypatch.setattr(main, "get_database", lambda client: client[TEST_DB_NAME])
    with TestClient(main.app) as test_client:
        yield test_client


@pytest.fixture
def slot_conflicts(monkeypatch: pytest.MonkeyPatch) -> list[int]:
    """저장소 insert를 감싸 슬롯 충돌(동시 요청이 같은 슬롯을 다툼)이 난 횟수를 센다."""
    conflicts: list[int] = []
    original = JobRepository.insert

    async def counting_insert(self: JobRepository, job: Job) -> None:
        try:
            await original(self, job)
        except JobSlotConflictError:
            conflicts.append(job.slot)
            raise

    monkeypatch.setattr(JobRepository, "insert", counting_insert)
    return conflicts


def _login(client: TestClient) -> dict[str, str]:
    body = {"email": "alice@example.com", "password": _PASSWORD}
    assert client.post("/api/v1/auth/signup", json=body).status_code == 201
    response = client.post("/api/v1/auth/login", json=body)
    assert response.status_code == 200
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


# 같은 유저가 이름이 모두 다른 job 15개를 HTTP로 동시에 만들어도 정확히 10개만 201이다.
# 이름이 같으면 job_name_duplicated가 섞이므로 다르게 한다. 슬롯 충돌이 한 번 이상 나야
# 실제로 경합한 것이다(경합 없이 차례로 처리돼 통과하는 것을 막는다).
def test_concurrent_create_respects_limit(
    client: TestClient, slot_conflicts: list[int]
) -> None:
    headers = _login(client)

    def create(i: int) -> tuple[int, str | None]:
        body = {"name": f"nb-{i}", "type": "notebook"}
        response = client.post("/api/v1/jobs", headers=headers, json=body)
        return response.status_code, response.json().get("code")

    with ThreadPoolExecutor(max_workers=_REQUESTS) as pool:
        results = list(pool.map(create, range(_REQUESTS)))

    created = [r for r in results if r[0] == 201]
    rejected = [r for r in results if r[0] != 201]
    assert len(created) == MAX_JOBS_PER_USER
    assert rejected == [(400, "job_limit_exceeded")] * (_REQUESTS - MAX_JOBS_PER_USER)
    assert slot_conflicts, "요청이 겹치지 않아 경합을 확인하지 못했다"

    # DB에도 삭제되지 않은 job이 정확히 10개이고 슬롯이 겹치지 않는다.
    with MongoClient(MONGODB_TEST_URL, serverSelectionTimeoutMS=2000) as sync_client:
        docs = list(
            sync_client[TEST_DB_NAME][JOBS_COLLECTION].find({"is_deleted": False})
        )
    assert len(docs) == MAX_JOBS_PER_USER
    assert sorted(d["slot"] for d in docs) == list(range(MAX_JOBS_PER_USER))


# 실제 저장소로 HTTP 생성 → 상세. 대문자로 바꾼 같은 ID는 형식 검사(저장소)에 걸려 404다.
# 가짜 저장소로는 형식 검사가 라우터까지 이어지는지 확인할 수 없어서 둔다.
def test_get_created_job(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    # 숫자뿐인 ObjectId는 대문자로 바꿔도 같으므로, 영문자가 든 ID를 만들게 고정한다.
    monkeypatch.setattr(JobRepository, "new_id", lambda self: _LETTER_ID)
    headers = _login(client)
    created = client.post(
        "/api/v1/jobs", headers=headers, json={"name": "nb", "type": "notebook"}
    )
    assert created.status_code == 201
    job_id = created.json()["id"]

    response = client.get(f"/api/v1/jobs/{job_id}", headers=headers)
    assert response.status_code == 200
    assert response.json() == created.json()

    upper = client.get(f"/api/v1/jobs/{job_id.upper()}", headers=headers)
    assert upper.status_code == 404
    assert upper.json()["code"] == "job_not_found"
