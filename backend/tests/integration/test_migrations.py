import pytest
from alembic import command
from alembic.autogenerate import compare_metadata
from alembic.runtime.migration import MigrationContext
from sqlalchemy import create_engine

from src.models.db_tables import metadata

from .conftest import DATABASE_TEST_URL, alembic_config

pytestmark = pytest.mark.integration


# 마이그레이션을 적용한 스키마가 코드의 테이블 정의(`db_tables`)와 같다.
# 기본 키 이름의 차이는 잡지 못하므로 제약 이름은 저장소 테스트의 실제 충돌로 확인한다.
def test_schema_matches_metadata(pg_schema: None) -> None:
    engine = create_engine(DATABASE_TEST_URL)
    try:
        with engine.connect() as connection:
            context = MigrationContext.configure(
                connection, opts={"compare_type": True}
            )
            assert compare_metadata(context, metadata) == []
    finally:
        engine.dispose()


# 끝까지 내렸다가 다시 올릴 수 있다. 실패해도 다른 테스트가 공유 스키마를 쓰도록 head로 되돌린다.
def test_downgrade_and_upgrade(pg_schema: None) -> None:
    config = alembic_config()
    try:
        command.downgrade(config, "base")
    finally:
        command.upgrade(config, "head")
