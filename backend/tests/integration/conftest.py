import os
from collections.abc import AsyncIterator, Iterator
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from pymongo import AsyncMongoClient
from pymongo.asynchronous.database import AsyncDatabase
from sqlalchemy import create_engine, make_url, text
from sqlalchemy.ext.asyncio import AsyncEngine

from src import main
from src.core.db import postgres
from src.core.dependencies import get_tenant_repository
from src.repository.job_repository import COLLECTION_NAME as JOBS_COLLECTION
from src.repository.job_repository import JobRepository
from tests.fakes import FakeTenantRepository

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
    await JobRepository(database).ensure_indexes()
    yield database
    await client.close()


# --- PostgreSQL ---
# 테스트 전용 DB. 세션 시작 때 스키마를 지우므로 개발 DB(`DATABASE_URL`)와 같으면 실패한다.
DATABASE_TEST_URL = os.getenv(
    "DATABASE_TEST_URL",
    "postgresql+psycopg://k8s_lab:k8s_lab@localhost:5432/k8s_lab_test",
)
ALEMBIC_INI = Path(__file__).resolve().parents[2] / "alembic.ini"


def alembic_config() -> Config:
    """테스트 DB를 가리키는 Alembic 설정. 실행 폴더와 상관없게 절대 경로로 연다."""
    config = Config(str(ALEMBIC_INI))
    config.attributes["database_url"] = DATABASE_TEST_URL
    return config


def _ensure_test_database() -> None:
    """테스트 DB가 없으면 만든다. `CREATE DATABASE`는 트랜잭션 밖에서만 되므로 AUTOCOMMIT."""
    test_url = make_url(DATABASE_TEST_URL)
    if test_url.database == make_url(postgres.DATABASE_URL).database:
        raise RuntimeError(
            "DATABASE_TEST_URL이 개발 DB와 같다. 테스트가 스키마를 지운다."
        )
    admin = create_engine(
        test_url.set(database="postgres"), isolation_level="AUTOCOMMIT"
    )
    try:
        with admin.connect() as connection:
            exists = connection.execute(
                text("SELECT 1 FROM pg_database WHERE datname = :name"),
                {"name": test_url.database},
            ).scalar()
            if not exists:
                connection.execute(text(f'CREATE DATABASE "{test_url.database}"'))
    finally:
        admin.dispose()


# 세션에 한 번: 테스트 DB의 스키마를 비우고 배포와 같은 경로(`alembic upgrade head`)로 만든다.
# sync fixture다(세션 스코프 async fixture는 함수 스코프 이벤트 루프와 맞지 않는다).
@pytest.fixture(scope="session")
def pg_schema() -> None:
    _ensure_test_database()
    engine = create_engine(DATABASE_TEST_URL)
    try:
        with engine.begin() as connection:
            connection.execute(text("DROP SCHEMA public CASCADE"))
            connection.execute(text("CREATE SCHEMA public"))
    finally:
        engine.dispose()
    command.upgrade(alembic_config(), "head")


# 테스트마다 새 엔진(이벤트 루프가 테스트마다 바뀜)과 빈 테이블.
@pytest.fixture
async def engine(pg_schema: None) -> AsyncIterator[AsyncEngine]:
    test_engine = postgres.create_db_engine(DATABASE_TEST_URL)
    async with test_engine.begin() as connection:
        await connection.execute(text("TRUNCATE users"))
    yield test_engine
    await test_engine.dispose()


# --- 앱을 띄우는 테스트 ---
# 앱을 띄우는 테스트는 이 fixture를 요청한다. lifespan이 개발 DB 대신 테스트 DB(MongoDB·PostgreSQL)에 붙고,
# `db`·`engine` fixture가 Mongo 컬렉션 비우기와 PostgreSQL 스키마 준비·테이블 비우기를 함께 한다.
# `create_db_engine`의 기본 URL은 정의 시점에 정해지므로 환경 변수가 아니라 `main`의 함수를 바꿔치운다.
# 가입이 개발 클러스터에 Tenant를 남기지 않게 Tenant 저장소는 가짜로 덮고, 끝나면 전역 `app`에서 지운다.
@pytest.fixture
def app_databases(
    db: AsyncDatabase, engine: AsyncEngine, monkeypatch: pytest.MonkeyPatch
) -> Iterator[FakeTenantRepository]:
    monkeypatch.setattr(
        main,
        "create_mongo_client",
        lambda: AsyncMongoClient(
            MONGODB_TEST_URL, tz_aware=True, serverSelectionTimeoutMS=2000
        ),
    )
    monkeypatch.setattr(main, "get_database", lambda client: client[TEST_DB_NAME])
    monkeypatch.setattr(
        main, "create_db_engine", lambda: postgres.create_db_engine(DATABASE_TEST_URL)
    )
    tenants = FakeTenantRepository()
    main.app.dependency_overrides[get_tenant_repository] = lambda: tenants
    try:
        yield tenants
    finally:
        main.app.dependency_overrides.pop(get_tenant_repository, None)
