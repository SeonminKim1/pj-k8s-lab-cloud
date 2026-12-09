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

from .conftest import MONGODB_TEST_URL, TEST_DB_NAME

pytestmark = pytest.mark.integration


# 앱을 띄우면 lifespan이 테스트 DB에 인덱스를 만들고, 종료 시 연결을 닫는다.
async def test_lifespan_creates_indexes(
    db: AsyncDatabase, monkeypatch: pytest.MonkeyPatch
) -> None:
    await db[COLLECTION_NAME].drop()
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
    index_names = {
        index["name"] async for index in await db[COLLECTION_NAME].list_indexes()
    }
    assert {SLOT_INDEX_NAME, NAME_INDEX_NAME} <= index_names
