from collections.abc import AsyncIterator, Iterator

import pytest
from sqlalchemy import func, insert, text
from sqlalchemy.ext.asyncio import AsyncEngine

from src import main
from src.core.db import postgres
from src.core.dependencies import get_tenant_repository
from src.models.daily_usage_models import USAGE_TIME_ZONE
from src.models.db_tables import daily_usage_basis
from tests.fakes import FakeTenantRepository

# 테스트 DB 준비는 클러스터 테스트와 함께 쓰는 `tests/pg_test_db.py`에 있다. 기존 테스트가 여기서 가져간다.
from tests.pg_test_db import DATABASE_TEST_URL, alembic_config

__all__ = ["DATABASE_TEST_URL", "alembic_config"]


# 테스트마다 새 엔진(이벤트 루프가 테스트마다 바뀜)과 빈 테이블.
@pytest.fixture
async def engine(pg_schema: None) -> AsyncIterator[AsyncEngine]:
    test_engine = postgres.create_db_engine(DATABASE_TEST_URL)
    async with test_engine.begin() as connection:
        await connection.execute(
            text("TRUNCATE users, usage_segments, daily_usage, daily_usage_basis")
        )
        # 일 집계를 한국 날짜로 만든 상태에서 시작한다. 다시 집계를 보는 테스트만 이 행을 지운다.
        await connection.execute(
            insert(daily_usage_basis).values(
                id=1, time_zone=USAGE_TIME_ZONE, updated_at=func.now()
            )
        )
    yield test_engine
    await test_engine.dispose()


# --- 앱을 띄우는 테스트 ---
# 앱을 띄우는 테스트는 이 fixture를 요청한다. lifespan이 개발 DB 대신 테스트 DB에 붙고,
# `engine` fixture가 스키마 준비·테이블 비우기를 한다.
# `create_db_engine`의 기본 URL은 정의 시점에 정해지므로 환경 변수가 아니라 `main`의 함수를 바꿔치운다.
# 가입이 개발 클러스터에 Tenant를 남기지 않게 Tenant 저장소는 가짜로 덮고, 끝나면 전역 `app`에서 지운다.
@pytest.fixture
def app_databases(
    engine: AsyncEngine, monkeypatch: pytest.MonkeyPatch
) -> Iterator[FakeTenantRepository]:
    monkeypatch.setattr(
        main, "create_db_engine", lambda: postgres.create_db_engine(DATABASE_TEST_URL)
    )
    tenants = FakeTenantRepository()
    main.app.dependency_overrides[get_tenant_repository] = lambda: tenants
    try:
        yield tenants
    finally:
        main.app.dependency_overrides.pop(get_tenant_repository, None)
