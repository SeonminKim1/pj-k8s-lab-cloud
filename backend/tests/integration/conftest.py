import os
from collections.abc import AsyncIterator

import pytest
from pymongo import AsyncMongoClient
from pymongo.asynchronous.database import AsyncDatabase

from src.repository.job_repository import COLLECTION_NAME as JOBS_COLLECTION
from src.repository.job_repository import JobRepository
from src.repository.user_repository import COLLECTION_NAME as USERS_COLLECTION
from src.repository.user_repository import UserRepository

# 개발 DB와 섞이지 않게 테스트 전용 DB를 쓴다.
MONGODB_TEST_URL = os.getenv("MONGODB_TEST_URL", "mongodb://localhost:27017")
TEST_DB_NAME = "k8s_lab_test"


# 테스트마다 새 클라이언트(이벤트 루프가 테스트마다 바뀜), 빈 컬렉션, 인덱스를 준비한다.
# MongoDB가 꺼져 있으면 기본 30초 대신 2초 만에 실패하게 한다.
@pytest.fixture
async def db() -> AsyncIterator[AsyncDatabase]:
    client: AsyncMongoClient = AsyncMongoClient(
        MONGODB_TEST_URL, tz_aware=True, serverSelectionTimeoutMS=2000
    )
    database = client[TEST_DB_NAME]
    await database[JOBS_COLLECTION].drop()
    await database[USERS_COLLECTION].drop()
    await JobRepository(database).ensure_indexes()
    await UserRepository(database).ensure_indexes()
    yield database
    await client.close()
