"""Alembic 실행 환경. online 모드만 지원한다(offline SQL 생성은 쓰지 않는다)."""

from alembic import context
from sqlalchemy import create_engine

from src.core.db import postgres
from src.models.db_tables import metadata

config = context.config

# autogenerate와 스키마 비교 테스트가 코드의 테이블 정의와 DB를 맞춰 본다.
target_metadata = metadata


def run_migrations_online() -> None:
    """URL은 테스트가 넘긴 `database_url` 속성, 없으면 `DATABASE_URL`.

    sync 엔진을 직접 만든다. 큰 테이블의 DDL이 길어질 수 있어 쿼리 시간 제한은 걸지 않는다.
    """
    url = config.attributes.get("database_url", postgres.DATABASE_URL)
    engine = create_engine(
        url, connect_args=postgres.connect_args(statement_timeout=False)
    )
    try:
        with engine.connect() as connection:
            context.configure(connection=connection, target_metadata=target_metadata)
            with context.begin_transaction():
                context.run_migrations()
    finally:
        engine.dispose()


if context.is_offline_mode():
    raise RuntimeError("offline 모드는 지원하지 않는다. DB에 붙어 실행한다.")
run_migrations_online()
