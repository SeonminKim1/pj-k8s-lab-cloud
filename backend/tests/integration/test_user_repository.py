from datetime import UTC, datetime

import pytest
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncEngine, create_async_engine

from src.core.db import postgres
from src.models.db_tables import users
from src.models.user_models import User
from src.repository.user_repository import (
    UserEmailConflictError,
    UserIdConflictError,
    UserRepository,
)

from .conftest import DATABASE_TEST_URL

pytestmark = pytest.mark.integration

_NOW = datetime(2026, 12, 10, 0, 0, 0, 123000, tzinfo=UTC)
_HASH = "$argon2id$v=19$m=65536,t=3,p=4$c2FsdA$aGFzaA"


# 저장용 유저 하나. 테스트에 필요한 값(ID·이메일)만 받는다.
def _user(*, user_id: str = "u0123456789ab", email: str = "a@example.com") -> User:
    return User(id=user_id, email=email, password_hash=_HASH, created_at=_NOW)


# 저장한 행: 모델의 필드가 같은 이름의 컬럼에 그대로 들어간다(밀리초 유지).
async def test_insert_stores_row(engine: AsyncEngine) -> None:
    await UserRepository(engine).insert(_user())
    async with engine.connect() as connection:
        row = (await connection.execute(select(users))).one()
    assert row.id == "u0123456789ab"
    assert row.email == "a@example.com"
    assert row.password_hash == _HASH
    assert row.created_at == _NOW


# 이메일·ID로 찾으면 저장한 값과 같은 모델로 돌아온다. 없으면 None.
async def test_find_round_trip(engine: AsyncEngine) -> None:
    repository = UserRepository(engine)
    user = _user()
    await repository.insert(user)
    assert await repository.find_by_email("a@example.com") == user
    assert await repository.find_by_id("u0123456789ab") == user
    assert await repository.find_by_email("b@example.com") is None
    assert await repository.find_by_id("u000000000000") is None


# 연결의 TimeZone이 UTC가 아니어도 읽은 시각은 UTC다.
# 세션 SET은 풀을 통해 다른 테스트로 새므로, 시간대를 바꾼 엔진을 따로 만든다.
async def test_find_returns_utc_on_non_utc_connection(engine: AsyncEngine) -> None:
    await UserRepository(engine).insert(_user())
    seoul = create_async_engine(
        DATABASE_TEST_URL, connect_args={"options": "-c TimeZone=Asia/Seoul"}
    )
    try:
        found = await UserRepository(seoul).find_by_id("u0123456789ab")
    finally:
        await seoul.dispose()
    assert found is not None
    assert found.created_at.utcoffset() == UTC.utcoffset(None)
    assert found.created_at == _NOW


# 같은 유저 ID는 UserIdConflictError(`pk_users` 위반).
async def test_insert_id_conflict(engine: AsyncEngine) -> None:
    repository = UserRepository(engine)
    await repository.insert(_user(email="a@example.com"))
    with pytest.raises(UserIdConflictError):
        await repository.insert(_user(email="b@example.com"))


# 같은 이메일은 UserEmailConflictError(`uq_users_email` 위반).
async def test_insert_email_conflict(engine: AsyncEngine) -> None:
    repository = UserRepository(engine)
    await repository.insert(_user(user_id="u000000000001"))
    with pytest.raises(UserEmailConflictError):
        await repository.insert(_user(user_id="u000000000002"))


# ID와 이메일이 함께 겹치면 PostgreSQL은 먼저 검사한 기본 키 위반만 알린다.
# 서비스가 새 ID로 다시 시도하면 이메일 충돌이 드러난다.
async def test_insert_both_conflict_reports_id(engine: AsyncEngine) -> None:
    repository = UserRepository(engine)
    await repository.insert(_user())
    with pytest.raises(UserIdConflictError):
        await repository.insert(_user())


# 앱 엔진의 연결에는 쿼리 시간 제한이 걸려 있다(설정값 그대로).
async def test_statement_timeout_applied(engine: AsyncEngine) -> None:
    async with engine.connect() as connection:
        value = (await connection.execute(text("SHOW statement_timeout"))).scalar()
    assert value == f"{postgres.DATABASE_STATEMENT_TIMEOUT_MS // 1000}s"
