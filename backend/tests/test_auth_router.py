import inspect
import json
import logging
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from typing import Any, cast

import jwt
import pytest
from fastapi.testclient import TestClient

from src.core.auth_settings import AuthSettings
from src.core.dependencies import (
    check_ip_rate_limit,
    get_email_limiter,
    get_ip_limiter,
    get_tenant_repository,
    get_token_service,
    get_user_service,
)
from src.main import app
from src.repository.user_repository import UserRepository
from src.schemas.auth_request import LOGIN_EXAMPLES, SIGNUP_EXAMPLES
from src.schemas.auth_response import TOKEN_RESPONSE_EXAMPLE, TokenResponse
from src.schemas.error_response import (
    ERROR_400,
    ERROR_401,
    ERROR_429,
    ERROR_500,
    LOGIN_ERROR_401,
    ErrorResponse,
)
from src.schemas.user_response import USER_RESPONSE_EXAMPLE, UserResponse
from src.services import user_service as user_service_module
from src.services.rate_limiter import SlidingWindowLimiter
from src.services.token_service import TokenService
from src.services.user_service import UserService
from tests.fakes import FakeClock, FakeTenantRepository, FakeUserRepository
from tests.k8s_fakes import api_error

_KEY = "router-test-secret-key-0123456789abcdef"
_NOW = datetime(2026, 12, 10, 1, 2, 3, 456000, tzinfo=UTC)
_NOW_SECONDS = int(_NOW.timestamp())
_EMAIL = "alice@example.com"
_PASSWORD = "correct-horse-battery"
_SIGNUP = "/api/v1/auth/signup"
_LOGIN = "/api/v1/auth/login"
_ME = "/api/v1/users/me"
_TRIAL = "/api/v1/auth/trial"


@pytest.fixture
def clock() -> FakeClock:
    return FakeClock(_NOW)


@pytest.fixture
def tenants() -> FakeTenantRepository:
    return FakeTenantRepository()


@pytest.fixture
def client(clock: FakeClock, tenants: FakeTenantRepository) -> Iterator[TestClient]:
    """가짜 저장소·고정 시계로 서비스를 바꾼 앱. lifespan(DB·쿠버네티스)은 돌리지 않는다."""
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
    app.dependency_overrides[get_tenant_repository] = lambda: tenants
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
    """에러 응답의 상태·code. 토큰 401에만 WWW-Authenticate: Bearer가 붙는다(로그인 실패 401에는 없다)."""
    assert response.status_code == status_code
    assert response.json()["code"] == code
    assert set(response.json()) == {"code", "message"}
    if code == "auth_invalid_token":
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


# Tenant 생성이 실패해도 가입은 201이고 본문이 성공할 때와 같다.
def test_signup_when_tenant_fails(
    client: TestClient, tenants: FakeTenantRepository
) -> None:
    tenants.error = api_error(500, "internal error")
    user = _signup(client)
    assert user == {
        "id": user["id"],
        "email": _EMAIL,
        "created_at": "2026-12-10T01:02:03.456Z",
    }
    assert tenants.ensured == [user["id"]]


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
        ({"email": "a\x00@example.com", "password": _PASSWORD}, "user_invalid_email"),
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
        # NUL은 PostgreSQL 조회에서 500이 나므로 입력 단계에서 거절한다(JSON "\u0000").
        ({"email": "a\x00@example.com", "password": _PASSWORD}, "user_invalid_email"),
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


# 형식이 틀린 가입에서 입력한 비밀번호가 응답에도, 어떤 로그(DEBUG 포함)에도 없다.
# 앞의 둘은 비밀번호 에러(Pydantic 에러의 input이 비밀번호 원문)를 응답·로그에 싣는 실수를,
# 마지막은 이메일 에러인데 요청 body 전체를 로그에 남기는 실수를 잡는다.
@pytest.mark.parametrize(
    "body",
    [
        {"email": _EMAIL, "password": "Sec7-pw"},
        {"email": _EMAIL, "password": "SECRET-" + "p" * 130},
        {"email": "not-an-email", "password": "SECRET-password-ok"},
    ],
    ids=["short-password", "long-password", "email-error-body"],
)
def test_validation_error_hides_password(
    client: TestClient, caplog: pytest.LogCaptureFixture, body: dict[str, str]
) -> None:
    caplog.set_level(logging.DEBUG)
    response = client.post(_SIGNUP, json=body)
    assert response.status_code == 400
    assert body["password"] not in response.text
    assert body["password"] not in caplog.text


# 요청 example을 실제로 보내면 가입·로그인이 성공한다.
def test_request_examples(client: TestClient) -> None:
    for example in SIGNUP_EXAMPLES.values():
        assert client.post(_SIGNUP, json=example["value"]).status_code == 201
    for example in LOGIN_EXAMPLES.values():
        assert client.post(_LOGIN, json=example["value"]).status_code == 200


# 응답 example은 응답 schema로 검증되고, 다시 직렬화해도 같은 값이다.
def test_response_examples() -> None:
    token = TokenResponse.model_validate(TOKEN_RESPONSE_EXAMPLE)
    assert token.model_dump(mode="json") == TOKEN_RESPONSE_EXAMPLE
    user = UserResponse.model_validate(USER_RESPONSE_EXAMPLE)
    assert user.model_dump(mode="json") == USER_RESPONSE_EXAMPLE
    for doc in (ERROR_400, ERROR_401, LOGIN_ERROR_401, ERROR_429, ERROR_500):
        for response in doc.values():
            example = response["content"]["application/json"]["example"]
            assert ErrorResponse.model_validate(example).model_dump() == example


# 실제 앱의 OpenAPI에 422가 없고, 내 정보 조회에만 Bearer 보안 스킴이 있다.
def test_openapi() -> None:
    schema = app.openapi()
    assert '"422"' not in json.dumps(schema)
    assert "HTTPValidationError" not in schema["components"]["schemas"]
    assert schema["components"]["securitySchemes"]["HTTPBearer"]["scheme"] == "bearer"
    paths = schema["paths"]
    assert paths[_ME]["get"]["security"] == [{"HTTPBearer": []}]
    assert "security" not in paths[_SIGNUP]["post"]
    assert "security" not in paths[_LOGIN]["post"]
    assert "security" not in paths[_TRIAL]["post"]
    assert "requestBody" not in paths[_TRIAL]["post"]
    assert set(paths[_SIGNUP]["post"]["responses"]) == {"201", "400", "429", "500"}
    assert set(paths[_LOGIN]["post"]["responses"]) == {
        "200",
        "400",
        "401",
        "429",
        "500",
    }
    assert set(paths[_TRIAL]["post"]["responses"]) == {"200", "400", "429", "500"}
    assert "Retry-After" in paths[_TRIAL]["post"]["responses"]["429"]["headers"]
    assert set(paths[_ME]["get"]["responses"]) == {"200", "401", "500"}
    # 401 example은 실제로 돌려주는 code다.
    login_401 = paths[_LOGIN]["post"]["responses"]["401"]
    me_401 = paths[_ME]["get"]["responses"]["401"]
    example = "content", "application/json", "example"
    assert _dig(login_401, example)["code"] == "user_invalid_credentials"
    assert _dig(me_401, example)["code"] == "auth_invalid_token"


def _dig(value: Any, keys: tuple[str, ...]) -> Any:
    for key in keys:
        value = value[key]
    return value


# ---- 체험 계정 로그인과 시도 제한 (`docs/045-api-auth-trial-and-rate-limit/spec.md`) ----


class _Monotonic:
    """테스트가 움직이는 단조 시계."""

    def __init__(self) -> None:
        self.now = 0.0

    def __call__(self) -> float:
        return self.now


@pytest.fixture
def limits() -> Iterator[tuple[_Monotonic, dict[str, SlidingWindowLimiter]]]:
    """IP 60초 3번, 이메일 900초 2번인 제한기로 바꾼다(기본 fixture의 넉넉한 제한기 대신)."""
    monotonic = _Monotonic()
    limiters = {
        "ip": SlidingWindowLimiter(
            name="ip", limit=3, window_s=60, monotonic=monotonic
        ),
        "email": SlidingWindowLimiter(
            name="email", limit=2, window_s=900, monotonic=monotonic
        ),
    }
    app.dependency_overrides[get_ip_limiter] = lambda: limiters["ip"]
    app.dependency_overrides[get_email_limiter] = lambda: limiters["email"]
    yield monotonic, limiters
    app.dependency_overrides.pop(get_ip_limiter, None)
    app.dependency_overrides.pop(get_email_limiter, None)


# IP 의존성은 이벤트 루프에서 돌아야 한다(동기 의존성은 스레드 풀에서 돌아 확인·기록이 겹칠 수 있다).
def test_ip_rate_limit_dependency_is_async() -> None:
    assert inspect.iscoroutinefunction(check_ip_rate_limit)


def _from_ip(client: TestClient, ip: str) -> TestClient:
    """같은 앱·같은 가짜 저장소로, 출발 주소만 다른 클라이언트."""
    return TestClient(client.app, client=(ip, 50000))


def _assert_rate_limited(response: Any, retry_after: int) -> None:
    _assert_error(response, 429, "auth_rate_limited")
    assert response.headers["retry-after"] == str(retry_after)


# 체험 로그인: 체험 계정의 토큰을 주고, 처음 만들 때만 `Tenant`를 만든다. 두 번째는 같은 계정이다.
def test_trial_login(
    client: TestClient, tenants: FakeTenantRepository, clock: FakeClock
) -> None:
    first = client.post(_TRIAL)
    assert first.status_code == 200
    body = TokenResponse.model_validate(first.json())
    assert body.token_type == "bearer"
    assert body.expires_in == 3600
    claims = jwt.decode(
        body.access_token, _KEY, algorithms=["HS256"], options={"verify_exp": False}
    )
    assert claims["sub"] == "trial"
    me = client.get(_ME, headers={"Authorization": f"Bearer {body.access_token}"})
    assert me.json()["email"] == "trial@k8slab.invalid"
    assert tenants.ensured == ["trial"]

    second = client.post(_TRIAL, json={"ignored": True})
    assert second.status_code == 200
    assert tenants.ensured == ["trial"]


# `Tenant` 생성이 실패해도 체험 로그인은 200이다(가입과 같은 규칙).
def test_trial_login_tenant_failure(
    client: TestClient, tenants: FakeTenantRepository, caplog: pytest.LogCaptureFixture
) -> None:
    tenants.error = api_error(500)
    with caplog.at_level(logging.WARNING):
        response = client.post(_TRIAL)
    assert response.status_code == 200
    assert "Tenant 생성 실패" in caplog.text


# 체험 계정 이메일로는 이메일·비밀번호 로그인을 할 수 없다.
def test_trial_email_password_login_fails(client: TestClient) -> None:
    client.post(_TRIAL)
    response = client.post(
        _LOGIN, json={"email": "trial@k8slab.invalid", "password": _PASSWORD}
    )
    _assert_error(response, 401, "user_invalid_credentials")


# IP 묶음은 가입·로그인·체험 로그인을 합쳐 센다. 넘으면 429와 `Retry-After`이고, 창이 지나면 풀린다.
def test_ip_limit_shared_across_auth_apis(
    client: TestClient, limits: tuple[_Monotonic, dict[str, SlidingWindowLimiter]]
) -> None:
    monotonic, _ = limits
    _signup(client)
    monotonic.now = 10
    assert (
        client.post(_LOGIN, json={"email": _EMAIL, "password": _PASSWORD}).status_code
        == 200
    )
    assert client.post(_TRIAL).status_code == 200
    monotonic.now = 20
    _assert_rate_limited(client.post(_TRIAL), retry_after=40)
    _assert_rate_limited(
        client.post(_SIGNUP, json={"email": "b@example.com", "password": _PASSWORD}),
        retry_after=40,
    )
    # 다른 IP는 따로 센다.
    assert _from_ip(client, "203.0.113.9").post(_TRIAL).status_code == 200
    monotonic.now = 60
    assert client.post(_TRIAL).status_code == 200


# 필드 형식이 틀린 요청도 IP 묶음에 센다(본문 검증보다 먼저 센다).
def test_ip_limit_counts_invalid_body(
    client: TestClient, limits: tuple[_Monotonic, dict[str, SlidingWindowLimiter]]
) -> None:
    for _ in range(3):
        _assert_error(
            client.post(_LOGIN, json={"email": "", "password": _PASSWORD}),
            400,
            "user_invalid_email",
        )
    _assert_rate_limited(client.post(_TRIAL), retry_after=60)


# 이메일 묶음: 같은 이메일은 IP가 달라도 걸리고, 그동안 비밀번호를 검증하지 않는다. 이메일은 정규화해 센다.
def test_email_limit_across_ips(
    client: TestClient,
    limits: tuple[_Monotonic, dict[str, SlidingWindowLimiter]],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _signup(client)
    wrong = {"email": _EMAIL, "password": "wrong-password"}
    _assert_error(
        _from_ip(client, "198.51.100.1").post(_LOGIN, json=wrong),
        401,
        "user_invalid_credentials",
    )
    upper = {"email": " ALICE@example.com", "password": "wrong-password"}
    _assert_error(
        _from_ip(client, "198.51.100.2").post(_LOGIN, json=upper),
        401,
        "user_invalid_credentials",
    )

    verified: list[str] = []
    monkeypatch.setattr(
        user_service_module,
        "verify_password",
        lambda *args: verified.append("x") or True,
    )
    correct = {"email": _EMAIL, "password": _PASSWORD}
    _assert_rate_limited(
        _from_ip(client, "198.51.100.3").post(_LOGIN, json=correct), retry_after=900
    )
    assert verified == []
    # 다른 이메일은 따로 센다.
    _assert_error(
        _from_ip(client, "198.51.100.4").post(
            _LOGIN, json={"email": "z@example.com", "password": "x"}
        ),
        401,
        "user_invalid_credentials",
    )


# 형식이 틀린 로그인(400)은 이메일 묶음을 세지 않는다.
def test_email_limit_skips_invalid_body(
    client: TestClient, limits: tuple[_Monotonic, dict[str, SlidingWindowLimiter]]
) -> None:
    _signup(client)
    for index in range(3):
        bad = {"email": _EMAIL, "password": ""}
        _assert_error(
            _from_ip(client, f"192.0.2.{index}").post(_LOGIN, json=bad),
            400,
            "user_invalid_password",
        )
    ok = _from_ip(client, "192.0.2.9").post(
        _LOGIN, json={"email": _EMAIL, "password": _PASSWORD}
    )
    assert ok.status_code == 200


# 보호된 API(현재 유저 확인)는 시도 제한을 세지 않는다.
def test_protected_api_not_limited(
    client: TestClient, limits: tuple[_Monotonic, dict[str, SlidingWindowLimiter]]
) -> None:
    token = client.post(_TRIAL).json()["access_token"]
    for _ in range(5):
        me = client.get(_ME, headers={"Authorization": f"Bearer {token}"})
        assert me.status_code == 200
    assert client.post(_TRIAL).status_code == 200
