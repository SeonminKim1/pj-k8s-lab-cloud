"""`users` 컬렉션 접근. 유저 ID 생성과 `_id` ↔ `id` 변환은 이 모듈에서만 한다."""

import secrets
from typing import Any

from pymongo.asynchronous.database import AsyncDatabase
from pymongo.errors import DuplicateKeyError

from src.models.user_models import User

COLLECTION_NAME = "users"
EMAIL_INDEX_NAME = "uniq_email"
# `_id` 기본 인덱스 이름(MongoDB 고정값).
_ID_INDEX_NAME = "_id_"
USER_ID_PREFIX = "u"


class UserIdConflictError(Exception):
    """새로 만든 유저 ID가 이미 있다(드묾). 서비스가 새 ID로 다시 시도한다."""


class UserEmailConflictError(Exception):
    """같은 (정규화한) 이메일의 유저가 이미 있다."""


def _to_document(user: User) -> dict[str, Any]:
    """User 모델 → MongoDB 문서. `id`를 `_id`로 옮긴다."""
    document = user.model_dump()
    document["_id"] = document.pop("id")
    return document


def _from_document(document: dict[str, Any]) -> User:
    """MongoDB 문서 → User 모델. `_id`를 `id`로 옮긴다."""
    fields = dict(document)
    fields["id"] = fields.pop("_id")
    return User.model_validate(fields)


class UserRepository:
    """`users` 컬렉션의 쿼리·쓰기만 담당한다."""

    def __init__(self, db: AsyncDatabase) -> None:
        self._collection = db[COLLECTION_NAME]

    def new_id(self) -> str:
        """새 유저 ID: `u` + 소문자 16진수 12자(48비트 랜덤). 유저 ID 형식 규칙을 만족한다."""
        return USER_ID_PREFIX + secrets.token_hex(6)

    async def ensure_indexes(self) -> None:
        """이메일 중복을 막는 유니크 인덱스를 만든다(이미 있으면 그대로)."""
        await self._collection.create_index(
            [("email", 1)], name=EMAIL_INDEX_NAME, unique=True
        )

    async def insert(self, user: User) -> None:
        """유저를 저장한다. 유니크 충돌은 어느 키인지 보고 내부 예외로 바꾼다."""
        try:
            await self._collection.insert_one(_to_document(user))
        except DuplicateKeyError as error:
            # keyPattern으로 충돌한 키를 구분하고, 없으면 메시지의 인덱스 이름으로 판단한다.
            # `_id`와 email이 함께 충돌하면 MongoDB는 `_id`만 알려 준다. 서비스가 새 ID로
            # 다시 시도하면 email 충돌이 드러난다.
            details = error.details or {}
            key_pattern = details.get("keyPattern", {})
            message = str(details.get("errmsg", error))
            if "_id" in key_pattern or f"index: {_ID_INDEX_NAME}" in message:
                raise UserIdConflictError from error
            if "email" in key_pattern or EMAIL_INDEX_NAME in message:
                raise UserEmailConflictError from error
            raise

    async def find_by_email(self, email: str) -> User | None:
        """정규화한 이메일로 유저를 찾는다. 없으면 None."""
        document = await self._collection.find_one({"email": email})
        return None if document is None else _from_document(document)

    async def find_by_id(self, user_id: str) -> User | None:
        """유저 ID로 유저를 찾는다. 없으면 None."""
        document = await self._collection.find_one({"_id": user_id})
        return None if document is None else _from_document(document)
