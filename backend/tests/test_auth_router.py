import json
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from typing import Any, cast

import jwt
import pytest
from fastapi.testclient import TestClient

from src.core.auth_settings import AuthSettings
from src.core.dependencies import get_token_service, get_user_service
from src.main import app
from src.repository.user_repository import UserRepository
from src.services.token_service import TokenService
from src.services.user_service import UserService
from tests.fakes import FakeClock, FakeUserRepository

_KEY = "router-test-secret-key-0123456789abcdef"
_NOW = datetime(2026, 12, 10, 1, 2, 3, 456000, tzinfo=UTC)
_NOW_SECONDS = int(_NOW.timestamp())
_EMAIL = "alice@example.com"
_PASSWORD = "correct-horse-battery"
_SIGNUP = "/api/v1/auth/signup"
_LOGIN = "/api/v1/auth/login"
_ME = "/api/v1/users/me"


@pytest.fixture
def clock() -> FakeClock:
    return FakeClock(_NOW)


@pytest.fixture
def client(clock: FakeClock) -> Iterator[TestClient]:
    """가짜 저장소·고정 시계로 서비스를 바꾼 앱. lifespan(DB)은 돌리지 않는다."""
    repository = FakeUserRepository()
    pool = ThreadPoolExecutor(max_workers=1)
    user_service = UserService(
        repository=cast(UserRepository, repository), clock=clock, hash_executor=pool
    )
    token_service = TokenService(
        settings=AuthSettings(secret_key=_KEY, expire_minutes=60), clock=clock
    )
    app.dependency_overrides[get_user_service] = lambda: user_service
    app.dependency_overrides[get_token_service] = lambda: token_service
    try:
        yield TestClient(app)
    finally:
        app.dependency_overrides.clear()
        pool.shutdown()


def _signup(client: TestClient, email: str = _EMAIL) -> dict[str, Any]:
    response = client.post(_SIGNUP, json={"email": email, "password": _PASSWORD})
    assert response.status_code == 201
    return response.json()


def _token(client: TestClient) -> str:
    _signup(client)
    response = client.post(_LOGIN, json={"email": _EMAIL, "password": _PASSWORD})
    assert response.status_code == 200
    return response.json()["access_token"]


def _post_json(client: TestClient, path: str, body: dict[str, str]) -> Any:
    """JSON을 ASCII 이스케이프로 보낸다. 짝 없는 서로게이트(`"\\ud800"`)도 실제 요청처럼 보낼 수 있다."""
    return client.post(
        path, content=json.dumps(body), headers={"Content-Type": "application/json"}
    )


def _assert_error(response: Any, status_code: int, code: str) -> None:
    """에러 응답의 상태·code. 401에는 WWW-Authenticate: Bearer가 붙고 그 밖에는 없다."""
    assert response.status_code == status_code
    assert response.json()["code"] == code
    assert set(response.json()) == {"code", "message"}
    if status_code == 401:
        assert response.headers["www-authenticate"] == "Bearer"
    else:
        assert "www-authenticate" not in response.headers


# 가입 → 로그인 → 내 정보. 응답 어디에도 비밀번호·해시가 없다.
def test_signup_login_me(client: TestClient) -> None:
    user = _signup(client, email=" Alice@Example.COM ")
    assert user == {
        "id": user["id"],
        "email": _EMAIL,
        "created_at": "2026-12-10T01:02:03.456Z",
    }
    login = client.post(_LOGIN, json={"email": _EMAIL, "password": _PASSWORD})
    assert login.status_code == 200
    body = login.json()
    assert body["token_type"] == "bearer"
    assert body["expires_in"] == 3600
    me = client.get(_ME, headers={"Authorization": f"Bearer {body['access_token']}"})
    assert me.status_code == 200
    assert me.json() == user
    for response in (login, me):
        assert "password" not in response.text
        assert _PASSWORD not in response.text


# 가입 에러 표: 형식 오류는 필드별 400, 중복은 대소문자만 달라도 400.
@pytest.mark.parametrize(
    ("body", "code"),
    [
        ({"email": "not-an-email", "password": _PASSWORD}, "user_invalid_email"),
        ({"email": "", "password": _PASSWORD}, "user_invalid_email"),
        (
            {"email": "a" * 245 + "@example.com", "password": _PASSWORD},
            "user_invalid_email",
        ),
        (
            {"email": "Alice <a@example.com>", "password": _PASSWORD},
            "user_invalid_email",
        ),
        ({"email": "ü@example.com", "password": _PASSWORD}, "user_invalid_email"),
        ({"password": _PASSWORD}, "user_invalid_email"),
        ({"email": _EMAIL, "password": "a" * 7}, "user_invalid_password"),
        ({"email": _EMAIL, "password": "a" * 129}, "user_invalid_password"),
        ({"email": _EMAIL}, "user_invalid_password"),
        ({"email": _EMAIL, "password": "\ud800" * 8}, "user_invalid_password"),
    ],
)
def test_signup_invalid(client: TestClient, body: dict[str, str], code: str) -> None:
    _assert_error(_post_json(client, _SIGNUP, body), 400, code)


# body 없음·깨진 JSON·JSON 객체 아님·JSON이 아닌 Content-Type은 invalid_parameter다.
@pytest.mark.parametrize("path", [_SIGNUP, _LOGIN])
@pytest.mark.parametrize(
    "kwargs",
    [
        {},
        {"content": b"{bad", "headers": {"Content-Type": "application/json"}},
        {"json": [1, 2]},
        {"json": "text"},
        {"content": b"email=a", "headers": {"Content-Type": "text/plain"}},
    ],
)
def test_invalid_body(client: TestClient, path: str, kwargs: dict[str, Any]) -> None:
    _assert_error(client.post(path, **kwargs), 400, "invalid_parameter")


# 이미 가입된 이메일은 대소문자만 달라도 중복이다.
def test_signup_duplicated(client: TestClient) -> None:
    _signup(client)
    response = client.post(
        _SIGNUP, json={"email": "ALICE@example.com", "password": _PASSWORD}
    )
    _assert_error(response, 400, "user_email_duplicated")


# 틀린 비밀번호·없는 이메일·가입 형식이 아닌 이메일은 모두 같은 401 응답이다.
def test_login_invalid_credentials(client: TestClient) -> None:
    _signup(client)
    bodies = [
        {"email": _EMAIL, "password": "wrong-password"},
        {"email": "bob@example.com", "password": _PASSWORD},
        {"email": "not-an-email", "password": _PASSWORD},
    ]
    responses = [client.post(_LOGIN, json=body) for body in bodies]
    for response in responses:
        _assert_error(response, 401, "user_invalid_credentials")
    assert len({response.text for response in responses}) == 1


# 로그인 입력은 길이·인코딩만 본다. 넘으면 필드별 400이다.
@pytest.mark.parametrize(
    ("body", "code"),
    [
        ({"email": "", "password": _PASSWORD}, "user_invalid_email"),
        ({"email": "a" * 255, "password": _PASSWORD}, "user_invalid_email"),
        ({"email": "\ud800", "password": _PASSWORD}, "user_invalid_email"),
        ({"password": _PASSWORD}, "user_invalid_email"),
        ({"email": _EMAIL, "password": ""}, "user_invalid_password"),
        ({"email": _EMAIL, "password": "a" * 129}, "user_invalid_password"),
        ({"email": _EMAIL, "password": "\ud800"}, "user_invalid_password"),
        ({"email": _EMAIL}, "user_invalid_password"),
    ],
)
def test_login_invalid_input(
    client: TestClient, body: dict[str, str], code: str
) -> None:
    _assert_error(_post_json(client, _LOGIN, body), 400, code)


# scheme은 대소문자를 무시한다.
def test_me_lowercase_bearer(client: TestClient) -> None:
    token = _token(client)
    response = client.get(_ME, headers={"Authorization": f"bearer {token}"})
    assert response.status_code == 200


def _forged(payload: dict[str, Any], key: str = _KEY, algorithm: str = "HS256") -> str:
    return jwt.encode(payload, key, algorithm=algorithm)


_VALID_CLAIMS = {"iat": _NOW_SECONDS, "exp": _NOW_SECONDS + 60}


# 헤더 문제, 서명·알고리즘, claim 누락, sub 형식, 없는 유저는 모두 같은 401이다.
@pytest.mark.parametrize(
    "authorization",
    [
        None,
        "Basic YWxpY2U6cGFzcw==",
        "Bearer ",
        "Bearer not-a-jwt",
        "Bearer "
        + _forged(
            {"sub": "u0123456789ab", **_VALID_CLAIMS},
            key="other-secret-key-0123456789abcdefgh",
        ),
        "Bearer "
        + _forged(
            {"sub": "u0123456789ab", **_VALID_CLAIMS}, key=None, algorithm="none"
        ),
        "Bearer " + _forged({"sub": "u0123456789ab", "iat": _NOW_SECONDS}),
        "Bearer " + _forged({"sub": "u0123456789ab", "exp": _NOW_SECONDS + 60}),
        "Bearer " + _forged(_VALID_CLAIMS),
        "Bearer " + _forged({"sub": "Alice", **_VALID_CLAIMS}),
        "Bearer " + _forged({"sub": "u0123456789ab", **_VALID_CLAIMS}),
    ],
    ids=[
        "no-header",
        "basic",
        "empty-token",
        "malformed",
        "wrong-key",
        "alg-none",
        "missing-exp",
        "missing-iat",
        "missing-sub",
        "bad-sub",
        "unknown-user",
    ],
)
def test_me_invalid_token(client: TestClient, authorization: str | None) -> None:
    headers = {"Authorization": authorization} if authorization is not None else {}
    _assert_error(client.get(_ME, headers=headers), 401, "auth_invalid_token")


# 만료된 토큰은 401이다(주입한 시계를 만료 시각으로 옮긴다).
def test_me_expired(client: TestClient, clock: FakeClock) -> None:
    token = _token(client)
    clock.current = _NOW + timedelta(hours=1)
    response = client.get(_ME, headers={"Authorization": f"Bearer {token}"})
    _assert_error(response, 401, "auth_invalid_token")
