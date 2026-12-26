import asyncio
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from typing import cast

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from starlette.requests import Request

from src import main
from src.core.auth_settings import AuthSettings
from src.core.dependencies import get_token_service, get_user_service
from src.core.exception.my_exception import ErrorEnum, MyApiError, RateLimitedError
from src.main import app
from src.models.user_models import User
from src.repository.user_repository import UserRepository
from src.schemas.error_response import UNKNOWN_ERROR_BODY
from src.services.token_service import TokenService
from src.services.user_service import UserService
from tests.fakes import FakeClock, FakeUserRepository
from tests.k8s_fakes import FakeK8sApiClient

client = TestClient(app)


# 앱이 import·기동되고 OpenAPI 문서가 열리는지 확인한다.
def test_openapi_docs() -> None:
    response = client.get("/docs")
    assert response.status_code == 200


# PostgreSQL 엔진 생성이 실패해도 먼저 만든 해시 풀은 닫힌다(DB에는 붙지 않는다).
async def test_lifespan_closes_pool_when_engine_fails(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    created: list[ThreadPoolExecutor] = []

    def build_pool() -> ThreadPoolExecutor:
        pool = ThreadPoolExecutor(max_workers=1)
        created.append(pool)
        return pool

    def fail() -> None:
        raise RuntimeError("bad url")

    monkeypatch.setattr(main, "build_hash_executor", build_pool)
    monkeypatch.setattr(main, "create_db_engine", fail)
    with pytest.raises(RuntimeError, match="bad url"):
        async with main.lifespan(FastAPI()):
            pass
    with pytest.raises(RuntimeError):
        created[0].submit(lambda: 1)


# JWT 키가 없으면 lifespan이 해시 풀·PostgreSQL 엔진을 만들기 전에 실패한다.
async def test_lifespan_fails_without_jwt_key(monkeypatch: pytest.MonkeyPatch) -> None:
    opened: list[str] = []

    def build_pool() -> ThreadPoolExecutor:
        opened.append("pool")
        return ThreadPoolExecutor(max_workers=1)

    def build_engine() -> None:
        opened.append("engine")

    monkeypatch.delenv("JWT_SECRET_KEY")
    monkeypatch.setattr(main, "build_hash_executor", build_pool)
    monkeypatch.setattr(main, "create_db_engine", build_engine)
    with pytest.raises(RuntimeError, match="JWT_SECRET_KEY"):
        async with main.lifespan(FastAPI()):
            pass
    assert opened == []


# 쿠버네티스 설정이 틀리면 해시 풀·DB를 열기 전에 기동이 실패한다.
@pytest.mark.parametrize("fail_at", ["timeout", "client"])
async def test_lifespan_fails_on_bad_k8s_config(
    monkeypatch: pytest.MonkeyPatch, fail_at: str
) -> None:
    opened: list[str] = []

    def build_pool() -> ThreadPoolExecutor:
        opened.append("pool")
        return ThreadPoolExecutor(max_workers=1)

    def no_kubeconfig() -> None:
        raise RuntimeError("no kubeconfig")

    if fail_at == "timeout":
        monkeypatch.setenv("K8S_REQUEST_TIMEOUT_S", "0")
    else:
        monkeypatch.setattr(main, "build_k8s_api_client", no_kubeconfig)
    monkeypatch.setattr(main, "build_hash_executor", build_pool)
    with pytest.raises(RuntimeError):
        async with main.lifespan(FastAPI()):
            pass
    assert opened == []


class _FakeEngine:
    """닫혔는지만 기록하는 PostgreSQL 엔진."""

    def __init__(self, closed: list[str]) -> None:
        self._closed = closed

    async def dispose(self) -> None:
        self._closed.append("engine")


# PostgreSQL 연결 확인이 실패하면 기동이 실패하고, 만든 엔진·해시 풀·쿠버네티스 클라이언트가 모두 닫힌다.
async def test_lifespan_closes_all_when_db_check_fails(
    monkeypatch: pytest.MonkeyPatch, fake_k8s_api_client: FakeK8sApiClient
) -> None:
    closed: list[str] = []
    pool = ThreadPoolExecutor(max_workers=1)
    # 풀 종료도 기록해 엔진과의 정리 순서를 함께 확인한다.
    shutdown = pool.shutdown

    def record_shutdown(wait: bool = True, *, cancel_futures: bool = False) -> None:
        closed.append("pool")
        shutdown(wait=wait, cancel_futures=cancel_futures)

    monkeypatch.setattr(pool, "shutdown", record_shutdown)

    async def fail_check(engine: object) -> None:
        raise RuntimeError("db down")

    monkeypatch.setattr(main, "build_hash_executor", lambda: pool)
    monkeypatch.setattr(main, "create_db_engine", lambda: _FakeEngine(closed))
    monkeypatch.setattr(main, "check_connection", fail_check)
    with pytest.raises(RuntimeError, match="db down"):
        async with main.lifespan(FastAPI()):
            pass
    # 만든 반대 순서로 닫힌다: 엔진 → 해시 풀.
    assert closed == ["engine", "pool"]
    with pytest.raises(RuntimeError):
        pool.submit(lambda: 1)
    # 가장 먼저 만든 쿠버네티스 클라이언트는 마지막에 닫힌다.
    assert fake_k8s_api_client.closed


# 전역 500 대표 테스트: 처리하지 않은 예외는 500 `UNKNOWN_ERROR_BODY`이고 예외 메시지가 응답에 없다.
# 500은 엔드포인트 규칙이 아니라 이 핸들러 하나의 동작이라 엔드포인트마다 테스트하지 않는다.
def test_unknown_error_returns_500() -> None:
    clock = FakeClock(datetime(2026, 12, 10, tzinfo=UTC))
    repository = FakeUserRepository()

    async def fail(user_id: str) -> User | None:
        raise RuntimeError("db down: secret detail")

    repository.find_by_id = fail  # type: ignore[method-assign]
    pool = ThreadPoolExecutor(max_workers=1)
    token_service = TokenService(
        settings=AuthSettings(secret_key="k" * 32, expire_minutes=60), clock=clock
    )
    app.dependency_overrides[get_user_service] = lambda: UserService(
        repository=cast(UserRepository, repository), clock=clock, hash_executor=pool
    )
    app.dependency_overrides[get_token_service] = lambda: token_service
    try:
        # 기본값이면 Starlette가 핸들러 응답 뒤에 예외를 다시 던져 테스트가 실패한다.
        error_client = TestClient(app, raise_server_exceptions=False)
        token = token_service.issue("u0123456789ab").access_token
        response = error_client.get(
            "/api/v1/users/me", headers={"Authorization": f"Bearer {token}"}
        )
    finally:
        app.dependency_overrides.clear()
        pool.shutdown()
    assert response.status_code == 500
    assert response.json() == UNKNOWN_ERROR_BODY
    assert "secret detail" not in response.text


# 시도 제한 초과는 429 `{code, message}`와 `Retry-After`(초)다. 다른 비즈니스 에러에는 이 헤더가 없다.
def test_rate_limited_error_response() -> None:
    request = Request({"type": "http", "method": "POST", "path": "/", "headers": []})
    limited = asyncio.run(main.my_api_error_handler(request, RateLimitedError(42)))
    assert limited.status_code == 429
    assert limited.headers["Retry-After"] == "42"
    assert limited.body == (
        b'{"code":"auth_rate_limited","message":"'
        + ErrorEnum.AUTH_RATE_LIMITED.message.encode()
        + b'"}'
    )
    other = asyncio.run(
        main.my_api_error_handler(
            request, MyApiError(ErrorEnum.USER_INVALID_CREDENTIALS)
        )
    )
    assert other.status_code == 401
    assert "Retry-After" not in other.headers
    assert "WWW-Authenticate" not in other.headers
