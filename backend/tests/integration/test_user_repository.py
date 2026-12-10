from datetime import UTC, datetime

import pytest
from pymongo.asynchronous.database import AsyncDatabase

from src.models.user_models import User
from src.repository.user_repository import (
    COLLECTION_NAME,
    EMAIL_INDEX_NAME,
    UserEmailConflictError,
    UserIdConflictError,
    UserRepository,
)

pytestmark = pytest.mark.integration

_NOW = datetime(2026, 12, 10, 0, 0, 0, 123000, tzinfo=UTC)
_HASH = "$argon2id$v=19$m=65536,t=3,p=4$c2FsdA$aGFzaA"


# 저장용 유저 하나. 테스트에 필요한 값(ID·이메일)만 받는다.
def _user(*, user_id: str = "u0123456789ab", email: str = "a@example.com") -> User:
    return User(id=user_id, email=email, password_hash=_HASH, created_at=_NOW)


# 저장한 문서: 유저 ID는 `_id`(문자열)에, `id` 필드는 따로 남지 않는다.
async def test_insert_stores_document(db: AsyncDatabase) -> None:
    await UserRepository(db).insert(_user())
    document = await db[COLLECTION_NAME].find_one({"_id": "u0123456789ab"})
    assert document is not None
    assert "id" not in document
    assert document["email"] == "a@example.com"
    assert document["password_hash"] == _HASH
    assert document["created_at"] == _NOW


# 이메일·ID로 찾으면 저장한 값과 같은 모델로 돌아온다. 없으면 None.
async def test_find_round_trip(db: AsyncDatabase) -> None:
    repository = UserRepository(db)
    user = _user()
    await repository.insert(user)
    assert await repository.find_by_email("a@example.com") == user
    assert await repository.find_by_id("u0123456789ab") == user
    assert await repository.find_by_email("b@example.com") is None
    assert await repository.find_by_id("u000000000000") is None


# 같은 유저 ID는 UserIdConflictError.
async def test_insert_id_conflict(db: AsyncDatabase) -> None:
    repository = UserRepository(db)
    await repository.insert(_user(email="a@example.com"))
    with pytest.raises(UserIdConflictError):
        await repository.insert(_user(email="b@example.com"))


# 같은 이메일은 UserEmailConflictError.
async def test_insert_email_conflict(db: AsyncDatabase) -> None:
    repository = UserRepository(db)
    await repository.insert(_user(user_id="u000000000001"))
    with pytest.raises(UserEmailConflictError):
        await repository.insert(_user(user_id="u000000000002"))


# ID와 이메일이 함께 겹치면 MongoDB는 `_id`만 알려 준다(서비스가 다시 시도하면 이메일 충돌이 드러남).
async def test_insert_both_conflict_reports_id(db: AsyncDatabase) -> None:
    repository = UserRepository(db)
    await repository.insert(_user())
    with pytest.raises(UserIdConflictError):
        await repository.insert(_user())


# 인덱스를 다시 만들어도 실패하지 않는다(앱을 재시작할 때마다 호출됨).
async def test_ensure_indexes_idempotent(db: AsyncDatabase) -> None:
    await UserRepository(db).ensure_indexes()
    indexes = await db[COLLECTION_NAME].index_information()
    assert indexes[EMAIL_INDEX_NAME]["unique"] is True
