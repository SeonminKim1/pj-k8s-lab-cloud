"""PostgreSQL `users` 테이블 접근. 유저 ID 생성과 행 ↔ `User` 변환은 이 모듈에서만 한다."""

import secrets
from datetime import UTC
from typing import Any

from psycopg.errors import UniqueViolation
from sqlalchemy import Row, insert, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine

from src.models.db_tables import users
from src.models.user_models import User

# 충돌한 키를 구분하는 제약 이름(`models/db_tables.py`의 이름 규칙, 마이그레이션 `0001`).
PK_CONSTRAINT_NAME = "pk_users"
EMAIL_CONSTRAINT_NAME = "uq_users_email"
USER_ID_PREFIX = "u"


class UserIdConflictError(Exception):
    """새로 만든 유저 ID가 이미 있다(드묾). 서비스가 새 ID로 다시 시도한다."""


class UserEmailConflictError(Exception):
    """같은 (정규화한) 이메일의 유저가 이미 있다."""


def _from_row(row: Row[Any]) -> User:
    """행 → User 모델. 드라이버는 연결의 TimeZone대로 시각을 주므로 UTC로 바꾼다."""
    fields = dict(row._mapping)
    fields["created_at"] = fields["created_at"].astimezone(UTC)
    return User.model_validate(fields)


class UserRepository:
    """`users` 테이블의 쿼리·쓰기만 담당한다. 메서드마다 트랜잭션 하나를 열고 끝낸다."""

    def __init__(self, engine: AsyncEngine) -> None:
        self._engine = engine

    def new_id(self) -> str:
        """새 유저 ID: `u` + 소문자 16진수 12자(48비트 랜덤). 유저 ID 형식 규칙을 만족한다."""
        return USER_ID_PREFIX + secrets.token_hex(6)

    async def insert(self, user: User) -> None:
        """유저를 저장(커밋)한다. 유니크 위반은 어느 제약인지 보고 내부 예외로 바꾼다."""
        try:
            async with self._engine.begin() as connection:
                await connection.execute(insert(users).values(**user.model_dump()))
        except IntegrityError as error:
            # 제약 이름은 SQLAlchemy 예외가 아니라 드라이버 예외(`orig`)의 diag에 있다.
            # ID와 이메일이 함께 겹치면 PostgreSQL은 먼저 검사한 제약 하나만 알린다.
            # 어느 쪽이어도 결과는 맞다(ID면 서비스가 새 ID로 다시 시도해 이메일 충돌이 드러난다).
            if isinstance(error.orig, UniqueViolation):
                constraint = error.orig.diag.constraint_name
                if constraint == PK_CONSTRAINT_NAME:
                    raise UserIdConflictError from error
                if constraint == EMAIL_CONSTRAINT_NAME:
                    raise UserEmailConflictError from error
            raise

    async def find_by_email(self, email: str) -> User | None:
        """정규화한 이메일로 유저를 찾는다. 없으면 None."""
        async with self._engine.connect() as connection:
            result = await connection.execute(
                select(users).where(users.c.email == email)
            )
            row = result.one_or_none()
        return None if row is None else _from_row(row)

    async def find_by_id(self, user_id: str) -> User | None:
        """유저 ID로 유저를 찾는다. 없으면 None."""
        async with self._engine.connect() as connection:
            result = await connection.execute(
                select(users).where(users.c.id == user_id)
            )
            row = result.one_or_none()
        return None if row is None else _from_row(row)
