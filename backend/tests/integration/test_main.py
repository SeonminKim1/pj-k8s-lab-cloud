import pytest
from fastapi.testclient import TestClient
from pymongo.asynchronous.database import AsyncDatabase
from sqlalchemy.ext.asyncio import AsyncEngine

from src import main
from src.core.db import postgres
from src.repository.job_repository import (
    COLLECTION_NAME,
    NAME_INDEX_NAME,
    SLOT_INDEX_NAME,
)
from tests.fakes import FakeTenantRepository

from .conftest import DATABASE_TEST_URL

pytestmark = pytest.mark.integration


# 앱을 띄우면 lifespan이 job 인덱스·해시 풀·PostgreSQL 엔진을 준비하고, 종료 시 모두 닫는다.
# lifespan이 만든 엔진의 연결은 TestClient 루프에 묶여 있어 테스트 루프에서 직접 쓰지 않고 HTTP로 확인한다.
async def test_lifespan_prepares_and_closes(
    app_databases: FakeTenantRepository,
    db: AsyncDatabase,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    await db[COLLECTION_NAME].drop()
    created: list[AsyncEngine] = []

    def create_engine() -> AsyncEngine:
        app_engine = postgres.create_db_engine(DATABASE_TEST_URL)
        created.append(app_engine)
        return app_engine

    monkeypatch.setattr(main, "create_db_engine", create_engine)
    body = {"email": "alice@example.com", "password": "correct-horse-battery"}
    with TestClient(main.app) as client:
        # 가입·로그인이 PostgreSQL에 쓰고 읽는다.
        assert client.post("/api/v1/auth/signup", json=body).status_code == 201
        assert client.post("/api/v1/auth/login", json=body).status_code == 200
        hash_executor = main.app.state.hash_executor
        assert main.app.state.engine is created[0]
        # 요청이 쓴 연결이 풀에 돌아와 있다. dispose는 새 풀로 바꿔 끼우므로 지금 풀을 잡아 둔다.
        pool = created[0].sync_engine.pool
        assert pool.checkedin() > 0
    # 종료 후: 해시 풀은 새 일을 받지 않고, 엔진은 dispose되어 기존 풀의 연결이 닫혔다.
    with pytest.raises(RuntimeError):
        hash_executor.submit(lambda: 1)
    assert pool.checkedin() == 0
    assert created[0].sync_engine.pool is not pool
    index_names = {
        index["name"] async for index in await db[COLLECTION_NAME].list_indexes()
    }
    assert {SLOT_INDEX_NAME, NAME_INDEX_NAME} <= index_names
