"""쿼터 라우터: HTTP 층(응답 형태, 400·401·500, 실제 조립으로 서비스 연결, OpenAPI).

Tenant·Quota 판단 규칙은 `test_quota_service.py`가 본다.
"""

from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from typing import Any, cast

import pytest
from fastapi.testclient import TestClient

from src.core.dependencies import (
    get_k8s_quota_service,
    get_tenant_repository,
    get_token_service,
    get_user_service,
)
from src.main import app
from src.models.k8s_names import namespace_for
from src.repository.user_repository import UserRepository
from src.schemas.error_response import UNKNOWN_ERROR_BODY
from src.schemas.quota_response import QUOTA_EXAMPLE
from src.services.k8s_service import K8sRejectedError, K8sTransientError, QuotaState
from src.services.user_service import UserService
from tests.fakes import (
    FakeClock,
    FakeQuotaService,
    FakeTenantRepository,
    FakeUserRepository,
    make_tenant,
    make_token_service,
)

_NOW = datetime(2026, 12, 23, 9, 0, tzinfo=UTC)
_PASSWORD = "correct-horse-battery"
_QUOTA = "/api/v1/quota"


class _App:
    def __init__(
        self,
        client: TestClient,
        tenants: FakeTenantRepository,
        quotas: FakeQuotaService,
    ) -> None:
        self.client = client
        self.tenants = tenants
        self.quotas = quotas

    def login(self) -> dict[str, str]:
        """가입·로그인을 실제 API로 거쳐 Bearer 헤더를 만든다."""
        body = {"email": "alice@example.com", "password": _PASSWORD}
        assert self.client.post("/api/v1/auth/signup", json=body).status_code == 201
        response = self.client.post("/api/v1/auth/login", json=body)
        return {"Authorization": f"Bearer {response.json()['access_token']}"}

    def ready(self) -> None:
        """가입으로 만든 Tenant를 Ready로 두고, 그 네임스페이스에 example과 같은 Quota 둘을 둔다."""
        (user_id,) = self.tenants.ensured
        self.tenants.tenants[user_id] = make_tenant(user_id)
        namespace = namespace_for(user_id)
        self.quotas.quotas[(namespace, "user-workspace-count")] = QuotaState(
            hard={"count/workspaces.k8slab.io": "10"},
            used={"count/workspaces.k8slab.io": "3"},
        )
        self.quotas.quotas[(namespace, "user-quota")] = QuotaState(
            hard={"requests.cpu": "2", "requests.memory": "4Gi"},
            used={"requests.cpu": "1500m", "requests.memory": "3Gi"},
        )


@pytest.fixture
def api() -> Iterator[_App]:
    """유저 저장소·Tenant 저장소·Quota 읽기를 가짜로 바꾼 앱. 쿼터 서비스는 실제 조립을 쓴다."""
    clock = FakeClock(_NOW)
    pool = ThreadPoolExecutor(max_workers=1)
    user_service = UserService(
        repository=cast(UserRepository, FakeUserRepository()),
        clock=clock,
        hash_executor=pool,
    )
    token_service = make_token_service(clock)
    tenants = FakeTenantRepository()
    quotas = FakeQuotaService()
    app.dependency_overrides[get_user_service] = lambda: user_service
    app.dependency_overrides[get_token_service] = lambda: token_service
    app.dependency_overrides[get_tenant_repository] = lambda: tenants
    app.dependency_overrides[get_k8s_quota_service] = lambda: quotas
    try:
        yield _App(TestClient(app), tenants, quotas)
    finally:
        app.dependency_overrides.clear()
        pool.shutdown()


def _assert_error(response: Any, status_code: int, code: str) -> None:
    assert response.status_code == status_code
    assert response.json()["code"] == code
    assert set(response.json()) == {"code", "message"}


# 정상: 응답이 /docs example과 같은 모양·값이다(같은 Quota를 넣었다).
def test_get_quota(api: _App) -> None:
    headers = api.login()
    api.ready()

    response = api.client.get(_QUOTA, headers=headers)

    assert response.status_code == 200
    assert response.json() == QUOTA_EXAMPLE


# 가입 직후 Tenant가 아직 Ready가 아니면 400 준비 중이다.
def test_tenant_not_ready_is_400(api: _App) -> None:
    headers = api.login()

    _assert_error(api.client.get(_QUOTA, headers=headers), 400, "tenant_not_ready")


@pytest.mark.parametrize(
    "headers", [{}, {"Authorization": "Bearer not-a-token"}], ids=["none", "invalid"]
)
def test_unauthenticated_is_401(api: _App, headers: dict[str, str]) -> None:
    _assert_error(api.client.get(_QUOTA, headers=headers), 401, "auth_invalid_token")


# Ready 뒤의 403(RoleBinding 없음)은 400 준비 중이다(콘솔이 다시 부른다).
def test_forbidden_after_ready_is_400(api: _App) -> None:
    headers = api.login()
    api.ready()
    api.quotas.error = K8sRejectedError(
        status=403, kind="ResourceQuota", name="user-quota", message="forbidden"
    )

    _assert_error(api.client.get(_QUOTA, headers=headers), 400, "tenant_not_ready")


# 클러스터 연결 실패 등은 전역 핸들러가 500으로 바꾼다.
def test_transient_error_is_500(api: _App) -> None:
    headers = api.login()
    api.ready()
    api.quotas.error = K8sTransientError("ResourceQuota user-quota 요청 실패(503)")
    client = TestClient(app, raise_server_exceptions=False)

    response = client.get(_QUOTA, headers=headers)

    assert response.status_code == 500
    assert response.json() == UNKNOWN_ERROR_BODY


# OpenAPI: 200 example, 400은 준비 중 example, 422는 없다.
def test_openapi() -> None:
    operation = app.openapi()["paths"][_QUOTA]["get"]
    responses = operation["responses"]

    assert set(responses) == {"200", "400", "401", "500"}
    assert responses["200"]["content"]["application/json"]["example"] == QUOTA_EXAMPLE
    assert (
        responses["400"]["content"]["application/json"]["example"]["code"]
        == "tenant_not_ready"
    )
