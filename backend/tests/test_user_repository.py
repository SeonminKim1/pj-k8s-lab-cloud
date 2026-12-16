from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from types import SimpleNamespace
from typing import Any, cast

import pytest
from psycopg.errors import UniqueViolation
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine

from src.models.k8s_names import is_user_id
from src.models.user_models import User
from src.repository.user_repository import UserRepository


# 새 ID는 유저 ID 형식 규칙을 만족하고(13자) 매번 다르다. DB에는 붙지 않는다.
def test_new_id_format() -> None:
    repository = UserRepository(cast(AsyncEngine, object()))
    ids = {repository.new_id() for _ in range(100)}
    assert len(ids) == 100
    assert all(is_user_id(user_id) and len(user_id) == 13 for user_id in ids)


class _FailingEngine:
    """`begin()`에 들어가면 주어진 예외를 내는 가짜 엔진. DB에는 붙지 않는다."""

    def __init__(self, error: Exception) -> None:
        self._error = error

    @asynccontextmanager
    async def begin(self) -> AsyncIterator[None]:
        raise self._error
        yield  # 제너레이터로 만들기 위한 줄(도달하지 않음)


class _UnknownUniqueViolation(UniqueViolation):
    """저장소가 모르는 제약의 유니크 위반. diag는 서버 응답에서만 채워지므로 바꿔 끼운다."""

    @property
    def diag(self) -> Any:
        return SimpleNamespace(constraint_name="uq_users_other")


class _OtherIntegrityError(Exception):
    """UniqueViolation이 아닌 드라이버 무결성 에러(예: NOT NULL 위반)를 흉내 낸다."""


# 모르는 제약의 유니크 위반과 UniqueViolation이 아닌 무결성 에러는 내부 예외로 바꾸지 않고 그대로 올린다.
@pytest.mark.parametrize(
    "orig", [_UnknownUniqueViolation(), _OtherIntegrityError("not null")]
)
async def test_insert_reraises_unknown_integrity_error(orig: Exception) -> None:
    error = IntegrityError("INSERT", {}, orig)
    repository = UserRepository(cast(AsyncEngine, _FailingEngine(error)))
    user = User(
        id="u0123456789ab",
        email="a@example.com",
        password_hash="h",
        created_at=datetime(2026, 12, 10, tzinfo=UTC),
    )
    with pytest.raises(IntegrityError) as raised:
        await repository.insert(user)
    assert raised.value is error
