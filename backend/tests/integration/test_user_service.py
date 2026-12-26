import asyncio
from collections import Counter
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor

import pytest
from pydantic import TypeAdapter
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncEngine

from src.core.clock import SystemClock
from src.core.exception.my_exception import ErrorEnum, MyApiError
from src.models.db_tables import users
from src.models.user_models import Email, User
from src.repository.user_repository import UserRepository
from src.services.user_service import UserService

pytestmark = pytest.mark.integration

_EMAIL = TypeAdapter(Email)
_CONCURRENT = 10


@pytest.fixture
def hash_executor() -> Iterator[ThreadPoolExecutor]:
    # 해시가 모두 동시에 끝나 insert가 몰리도록 요청 수만큼 스레드를 둔다.
    pool = ThreadPoolExecutor(max_workers=_CONCURRENT)
    yield pool
    pool.shutdown()


# 결과를 "성공" 또는 에러 code로 세어 돌려준다.
def _outcomes(results: list[User | BaseException]) -> Counter[str]:
    counter: Counter[str] = Counter()
    for result in results:
        if isinstance(result, MyApiError):
            counter[result.error_enum.code] += 1
        elif isinstance(result, BaseException):
            raise result
        else:
            counter["ok"] += 1
    return counter


# 대소문자·공백만 다른 같은 이메일로 10명이 동시에 가입하면 1명만 성공한다.
# 서비스는 미리 조회하지 않으므로 중복은 오직 `uq_users_email` 제약이 막는다.
async def test_concurrent_register_same_email(
    engine: AsyncEngine, hash_executor: ThreadPoolExecutor
) -> None:
    repository = UserRepository(engine)
    service = UserService(
        repository=repository, clock=SystemClock(), hash_executor=hash_executor
    )
    variants = ["a@example.com", "A@Example.com", " a@EXAMPLE.COM ", "A@EXAMPLE.COM"]
    emails = [
        _EMAIL.validate_python(variants[i % len(variants)]) for i in range(_CONCURRENT)
    ]

    results = await asyncio.gather(
        *(service.register(email=email, password="correct-horse") for email in emails),
        return_exceptions=True,
    )

    assert _outcomes(results) == {
        "ok": 1,
        ErrorEnum.USER_EMAIL_DUPLICATED.code: _CONCURRENT - 1,
    }
    async with engine.connect() as connection:
        emails_saved = (await connection.execute(select(users.c.email))).scalars()
        assert list(emails_saved) == ["a@example.com"]


# 체험 계정을 10개 요청이 동시에 처음 만들면 행은 하나이고, 모두 같은 유저를 받으며 만든 쪽은 하나다.
async def test_concurrent_ensure_trial_user(
    engine: AsyncEngine, hash_executor: ThreadPoolExecutor
) -> None:
    repository = UserRepository(engine)
    service = UserService(
        repository=repository, clock=SystemClock(), hash_executor=hash_executor
    )

    results = await asyncio.gather(
        *(service.ensure_trial_user() for _ in range(_CONCURRENT))
    )

    assert [created for _, created in results].count(True) == 1
    assert {user.id for user, _ in results} == {"trial"}
    assert len({user.password_hash for user, _ in results}) == 1
    async with engine.connect() as connection:
        saved = (await connection.execute(select(users.c.id, users.c.email))).all()
        assert [tuple(row) for row in saved] == [("trial", "trial@k8slab.invalid")]
