import pytest
from fastapi.testclient import TestClient
from pymongo import AsyncMongoClient
from pymongo.asynchronous.database import AsyncDatabase

from src import main
from src.repository.job_repository import (
    COLLECTION_NAME,
    NAME_INDEX_NAME,
    SLOT_INDEX_NAME,
)
from src.repository.user_repository import COLLECTION_NAME as USERS_COLLECTION
from src.repository.user_repository import EMAIL_INDEX_NAME

from .conftest import MONGODB_TEST_URL, TEST_DB_NAME

pytestmark = pytest.mark.integration


# 앱을 띄우면 lifespan이 테스트 DB에 인덱스와 해시 풀을 만들고, 종료 시 풀·연결을 닫는다.
async def test_lifespan_creates_indexes(
    db: AsyncDatabase, monkeypatch: pytest.MonkeyPatch
) -> None:
    await db[COLLECTION_NAME].drop()
    await db[USERS_COLLECTION].drop()
    monkeypatch.setattr(
        main,
        "create_mongo_client",
        lambda: AsyncMongoClient(
            MONGODB_TEST_URL, tz_aware=True, serverSelectionTimeoutMS=2000
        ),
    )
    monkeypatch.setattr(main, "get_database", lambda client: client[TEST_DB_NAME])
    with TestClient(main.app) as client:
        assert client.get("/docs").status_code == 200
        hash_executor = main.app.state.hash_executor
        # 해시 풀이 실제로 일을 받는다.
        assert hash_executor.submit(lambda: 1).result() == 1
    # 종료 후에는 풀이 닫혀 새 일을 받지 않는다.
    with pytest.raises(RuntimeError):
        hash_executor.submit(lambda: 1)
    index_names = {
        index["name"] async for index in await db[COLLECTION_NAME].list_indexes()
    }
    assert {SLOT_INDEX_NAME, NAME_INDEX_NAME} <= index_names
    user_index_names = {
        index["name"] async for index in await db[USERS_COLLECTION].list_indexes()
    }
    assert EMAIL_INDEX_NAME in user_index_names
