from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from typing import cast

import jwt
import pytest

from src.core.auth_settings import AuthSettings
from src.core.exception.my_exception import ErrorEnum, MyApiError
from src.models.user_models import User
from src.repository.user_repository import UserRepository
from src.services.auth_service import AuthService
from src.services.token_service import TokenService
from src.services.user_service import UserService
from tests.fakes import FakeClock, FakeUserRepository

_KEY = "auth-service-test-secret-key-0123456789"
_NOW = datetime(2026, 12, 10, 1, 2, 3, 456000, tzinfo=UTC)
_EMAIL = "alice@example.com"
_PASSWORD = "correct-horse-battery"


@pytest.fixture
def repository() -> FakeUserRepository:
    return FakeUserRepository()


@pytest.fixture
def clock() -> FakeClock:
    return FakeClock(_NOW)


@pytest.fixture
def token_service(clock: FakeClock) -> TokenService:
    return TokenService(
        settings=AuthSettings(secret_key=_KEY, expire_minutes=60), clock=clock
    )


@pytest.fixture
def service(
    repository: FakeUserRepository, clock: FakeClock, token_service: TokenService
) -> Iterator[AuthService]:
    pool = ThreadPoolExecutor(max_workers=1)
    user_service = UserService(
        repository=cast(UserRepository, repository), clock=clock, hash_executor=pool
    )
    yield AuthService(user_service=user_service, token_service=token_service)
    pool.shutdown()


async def _assert_invalid_token(service: AuthService, token: str | None) -> None:
    with pytest.raises(MyApiError) as exc_info:
        await service.current_user(token)
    assert exc_info.value.error_enum is ErrorEnum.AUTH_INVALID_TOKEN


# 가입은 유저 응답을 돌려주고, 응답에는 해시가 없다.
async def test_signup(service: AuthService) -> None:
    response = await service.signup(email=_EMAIL, password=_PASSWORD)
    assert response.email == _EMAIL
    assert response.created_at == _NOW
    assert "password_hash" not in response.model_dump()


# 로그인하면 sub가 그 유저 ID인 토큰을 준다.
async def test_login(service: AuthService) -> None:
    user = await service.signup(email=_EMAIL, password=_PASSWORD)
    token = await service.login(email=_EMAIL, password=_PASSWORD)
    claims = jwt.decode(
        token.access_token,
        _KEY,
        algorithms=["HS256"],
        options={"verify_exp": False, "verify_iat": False},
    )
    assert claims["sub"] == user.id
    assert token.expires_in == 3600


# 틀린 비밀번호는 유저 규칙대로 USER_INVALID_CREDENTIALS다(토큰을 만들지 않는다).
async def test_login_wrong_password(service: AuthService) -> None:
    await service.signup(email=_EMAIL, password=_PASSWORD)
    with pytest.raises(MyApiError) as exc_info:
        await service.login(email=_EMAIL, password="wrong-password")
    assert exc_info.value.error_enum is ErrorEnum.USER_INVALID_CREDENTIALS


# 로그인 토큰으로 현재 유저를 얻는다.
async def test_current_user(service: AuthService) -> None:
    await service.signup(email=_EMAIL, password=_PASSWORD)
    token = await service.login(email=_EMAIL, password=_PASSWORD)
    user = await service.current_user(token.access_token)
    assert isinstance(user, User)
    assert user.email == _EMAIL


# 토큰 없음(None)·빈 토큰은 401이다.
@pytest.mark.parametrize("token", [None, ""])
async def test_current_user_without_token(
    service: AuthService, token: str | None
) -> None:
    await _assert_invalid_token(service, token)


# 서명이 맞아도 DB에 없는 유저면 401이다.
async def test_current_user_unknown_user(
    service: AuthService, token_service: TokenService
) -> None:
    token = token_service.issue("u0123456789ab").access_token
    await _assert_invalid_token(service, token)


# 무효한 토큰은 토큰 서비스의 401이 그대로 나간다.
async def test_current_user_invalid_token(service: AuthService) -> None:
    await _assert_invalid_token(service, "not-a-jwt")


# 유저 조회 중 DB가 실패하면 401로 바꾸지 않는다(전역 핸들러가 500으로 응답).
async def test_current_user_db_failure(
    service: AuthService,
    repository: FakeUserRepository,
    token_service: TokenService,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async def fail(user_id: str) -> User | None:
        raise RuntimeError("db down")

    monkeypatch.setattr(repository, "find_by_id", fail)
    token = token_service.issue("u0123456789ab").access_token
    with pytest.raises(RuntimeError, match="db down"):
        await service.current_user(token)


# me는 현재 유저를 해시 없는 응답으로 바꾼다.
async def test_me(service: AuthService) -> None:
    await service.signup(email=_EMAIL, password=_PASSWORD)
    token = await service.login(email=_EMAIL, password=_PASSWORD)
    user = await service.current_user(token.access_token)
    response = service.me(user)
    assert response.model_dump() == {
        "id": user.id,
        "email": _EMAIL,
        "created_at": _NOW,
    }
