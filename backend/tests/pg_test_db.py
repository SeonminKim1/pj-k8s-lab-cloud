"""PostgreSQL 테스트 DB 준비. 통합 테스트(`tests/integration/`)와 클러스터 테스트(`tests/k8s/`, operator가 붙는다)가 함께 쓴다.

세션 fixture `pg_schema`(`tests/conftest.py`)가 `reset_schema`를 한 번 부른다. 두 폴더를 함께 돌려도 한 번이다.
"""

import os
from pathlib import Path

from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, make_url, text

from src.core.db import postgres

# 테스트 전용 DB. 세션 시작 때 스키마를 지우므로 개발 DB(`DATABASE_URL`)와 같으면 실패한다.
DATABASE_TEST_URL = os.getenv(
    "DATABASE_TEST_URL",
    "postgresql+psycopg://k8s_lab:k8s_lab@localhost:5432/k8s_lab_test",
)
ALEMBIC_INI = Path(__file__).resolve().parents[1] / "alembic.ini"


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


def reset_schema() -> None:
    """테스트 DB의 스키마를 비우고 배포와 같은 경로(`alembic upgrade head`)로 만든다."""
    _ensure_test_database()
    engine = create_engine(DATABASE_TEST_URL)
    try:
        with engine.begin() as connection:
            connection.execute(text("DROP SCHEMA public CASCADE"))
            connection.execute(text("CREATE SCHEMA public"))
    finally:
        engine.dispose()
    command.upgrade(alembic_config(), "head")
