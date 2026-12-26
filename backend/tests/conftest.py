from collections.abc import Iterator

import pytest

from src import main
from src.core.auth_settings import RateLimitSettings
from src.core.dependencies import build_rate_limiters
from tests.k8s_fakes import FakeK8sApiClient
from tests.pg_test_db import reset_schema

# 테스트 전용 JWT 키(32바이트 이상).
TEST_JWT_SECRET_KEY = "test-jwt-secret-key-0123456789abcdef"


# 모든 테스트에 JWT 설정을 넣는다. lifespan을 돌리는 테스트가 키 없이 깨지지 않고,
# 개발자 셸의 환경 변수와 상관없이 결과가 같게 한다. 키 없음 테스트만 delenv로 지운다.
@pytest.fixture(autouse=True)
def jwt_env(monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    monkeypatch.setenv("JWT_SECRET_KEY", TEST_JWT_SECRET_KEY)
    monkeypatch.delenv("JWT_EXPIRE_MINUTES", raising=False)
    monkeypatch.delenv("K8S_REQUEST_TIMEOUT_S", raising=False)
    yield


# lifespan이 개발자의 kubeconfig에 기대지 않게 쿠버네티스 클라이언트를 가짜로 바꾼다(CI에는 kubeconfig가 없다).
# 클러스터에 붙는 `tests/k8s/`는 lifespan을 돌리지 않고 자기 클라이언트를 만든다.
@pytest.fixture(autouse=True)
def fake_k8s_api_client(monkeypatch: pytest.MonkeyPatch) -> FakeK8sApiClient:
    fake = FakeK8sApiClient()
    monkeypatch.setattr(main, "build_k8s_api_client", lambda: fake)
    return fake


# 라우터 테스트는 lifespan을 돌리지 않아 `app.state`에 제한기가 없다. 걸리지 않을 만큼 넉넉한 제한기를 넣는다.
# 시도 제한을 보는 테스트는 `get_ip_limiter`·`get_email_limiter`를 덮어쓴다. lifespan을 돌리면 설정값으로 바뀐다.
@pytest.fixture(autouse=True)
def generous_rate_limiters(monkeypatch: pytest.MonkeyPatch) -> None:
    ip, email = build_rate_limiters(
        RateLimitSettings(
            ip_limit=10**9, ip_window_s=1, email_limit=10**9, email_window_s=1
        )
    )
    monkeypatch.setattr(main.app.state, "ip_limiter", ip, raising=False)
    monkeypatch.setattr(main.app.state, "email_limiter", email, raising=False)
    for name in (
        "AUTH_IP_LIMIT",
        "AUTH_IP_WINDOW_S",
        "AUTH_EMAIL_LIMIT",
        "AUTH_EMAIL_WINDOW_S",
    ):
        monkeypatch.delenv(name, raising=False)


# 세션에 한 번: PostgreSQL 테스트 DB의 스키마를 비우고 `alembic upgrade head`로 만든다.
# 통합 테스트와 클러스터 테스트(operator가 붙는다)가 함께 쓰므로 여기 둔다(함께 돌려도 한 번).
# sync fixture다(세션 스코프 async fixture는 함수 스코프 이벤트 루프와 맞지 않는다).
@pytest.fixture(scope="session")
def pg_schema() -> None:
    reset_schema()
