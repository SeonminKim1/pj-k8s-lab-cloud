"""크기 프리셋 라우터: HTTP 층(응답 형태, 401·500, 모르는 쿼리, 기본 크기 연결, 경로, OpenAPI).

변환·순서 규칙은 `test_workspace_size_service.py`가 본다.
"""

import json
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from typing import Any, cast

import pytest
from fastapi.testclient import TestClient

from src.core.dependencies import (
    get_tenant_repository,
    get_token_service,
    get_user_service,
    get_workspace_size_service,
)
from src.main import app
from src.models.usage_segment_models import UNIT_PRICES
from src.models.workspace_models import DEFAULT_WORKSPACE_SIZE, WorkspaceSize
from src.repository.user_repository import UserRepository
from src.schemas.error_response import UNKNOWN_ERROR_BODY
from src.schemas.workspace_request import CreateWorkspaceRequest
from src.schemas.workspace_size_response import (
    WORKSPACE_SIZE_LIST_EXAMPLE,
    WorkspaceSizeListResponse,
)
from src.services.user_service import UserService
from tests.fakes import (
    FakeClock,
    FakeTenantRepository,
    FakeUserRepository,
    make_token_service,
)

_NOW = datetime(2026, 12, 21, 9, 0, tzinfo=UTC)
_PASSWORD = "correct-horse-battery"
_SIZES = "/api/v1/workspace-sizes"


class _App:
    def __init__(self, client: TestClient) -> None:
        self.client = client

    def login(self) -> dict[str, str]:
        """가입·로그인을 실제 API로 거쳐 Bearer 헤더를 만든다."""
        body = {"email": "alice@example.com", "password": _PASSWORD}
        assert self.client.post("/api/v1/auth/signup", json=body).status_code == 201
        response = self.client.post("/api/v1/auth/login", json=body)
        return {"Authorization": f"Bearer {response.json()['access_token']}"}


@pytest.fixture
def api() -> Iterator[_App]:
    """유저 저장소를 가짜로 바꾼 앱. 크기 서비스는 실제 조립(`get_workspace_size_service`)을 쓴다."""
    clock = FakeClock(_NOW)
    pool = ThreadPoolExecutor(max_workers=1)
    user_service = UserService(
        repository=cast(UserRepository, FakeUserRepository()),
        clock=clock,
        hash_executor=pool,
    )
    token_service = make_token_service(clock)
    app.dependency_overrides[get_user_service] = lambda: user_service
    app.dependency_overrides[get_token_service] = lambda: token_service
    # 가입이 Tenant를 만든다. 이 API는 클러스터와 상관없어 가짜로 둔다.
    tenants = FakeTenantRepository()
    app.dependency_overrides[get_tenant_repository] = lambda: tenants
    try:
        yield _App(TestClient(app))
    finally:
        app.dependency_overrides.clear()
        pool.shutdown()


def _assert_error(response: Any, status_code: int, code: str) -> None:
    assert response.status_code == status_code
    assert response.json()["code"] == code
    assert set(response.json()) == {"code", "message"}


def test_list_sizes(api: _App) -> None:
    response = api.client.get(_SIZES, headers=api.login())

    assert response.status_code == 200
    body = WorkspaceSizeListResponse.model_validate(response.json())
    assert [item.size for item in body.items] == list(WorkspaceSize)
    assert [item.price_per_hour for item in body.items] == [
        UNIT_PRICES[size] for size in WorkspaceSize
    ]
    assert set(response.json()["items"][0]) == {
        "size",
        "cpu_millicores",
        "memory_bytes",
        "storage_bytes",
        "price_per_hour",
    }


# 실제 조립의 기본 크기는 생성 요청 모델의 `size` 기본값과 같은 상수다(값을 두 곳에 적지 않는다).
def test_default_size_is_create_request_default(api: _App) -> None:
    response = api.client.get(_SIZES, headers=api.login())

    assert response.json()["default_size"] == DEFAULT_WORKSPACE_SIZE.value
    assert CreateWorkspaceRequest.model_fields["size"].default is DEFAULT_WORKSPACE_SIZE


def test_unknown_query_is_ignored(api: _App) -> None:
    response = api.client.get(_SIZES, headers=api.login(), params={"type": "gpu"})

    assert response.status_code == 200


@pytest.mark.parametrize(
    "headers", [{}, {"Authorization": "Bearer not-a-token"}], ids=["none", "invalid"]
)
def test_unauthenticated_is_401(api: _App, headers: dict[str, str]) -> None:
    _assert_error(api.client.get(_SIZES, headers=headers), 401, "auth_invalid_token")


# 프리셋 값이 틀려 변환이 실패하면 전역 핸들러가 500으로 바꾼다(배포 전에는 서비스 테스트가 막는다).
def test_service_error_is_500(api: _App) -> None:
    headers = api.login()

    class _Broken:
        def list_sizes(self) -> WorkspaceSizeListResponse:
            raise ValueError("bad quantity")

    app.dependency_overrides[get_workspace_size_service] = _Broken
    client = TestClient(app, raise_server_exceptions=False)

    response = client.get(_SIZES, headers=headers)

    assert response.status_code == 500
    assert response.json() == UNKNOWN_ERROR_BODY


def test_openapi() -> None:
    schema = app.openapi()
    operation = schema["paths"][_SIZES]["get"]
    assert set(operation["responses"]) == {"200", "401", "500"}
    assert operation["security"] == [{"HTTPBearer": []}]
    assert "parameters" not in operation
    example = operation["responses"]["200"]["content"]["application/json"]["example"]
    assert example == WORKSPACE_SIZE_LIST_EXAMPLE
    WorkspaceSizeListResponse.model_validate(example)
    assert '"422"' not in json.dumps(schema)


# 이름 자리(`/workspaces/{name}`)를 가로채는 고정 경로가 없다(SPEC "경로를 정한 이유").
def test_no_fixed_path_under_workspaces() -> None:
    paths = app.openapi()["paths"]

    assert _SIZES in paths
    assert "/api/v1/workspaces/sizes" not in paths
