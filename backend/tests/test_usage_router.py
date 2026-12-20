"""사용량 라우터: HTTP 층(응답 형태, 400·401·500, 검사 순서, 반복 쿼리, OpenAPI).

합계 계산은 `test_usage_summary.py`, 달 결정은 `test_usage_service.py`가 본다.
"""

import json
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, date, datetime
from typing import Any, cast

import pytest
from fastapi.testclient import TestClient

from src.core.dependencies import (
    get_tenant_repository,
    get_token_service,
    get_usage_service,
    get_user_service,
)
from src.main import app
from src.models.daily_usage_models import DailyUsage
from src.repository.user_repository import UserRepository
from src.schemas.error_response import UNKNOWN_ERROR_BODY
from src.schemas.usage_request import USAGE_MONTH_EXAMPLES
from src.schemas.usage_response import USAGE_RESPONSE_EXAMPLE, UsageResponse
from src.services.usage_service import UsageService
from src.services.user_service import UserService
from tests.fakes import (
    FakeClock,
    FakeTenantRepository,
    FakeUserRepository,
    make_token_service,
)

_NOW = datetime(2026, 12, 20, 9, 30, tzinfo=UTC)
_PASSWORD = "correct-horse-battery"
_USAGE = "/api/v1/usage"


class _Reader:
    """받은 인자를 남기고, 정해 둔 행(또는 예외)을 돌려주는 가짜 `daily_usage` 저장소."""

    def __init__(self) -> None:
        self.rows: list[DailyUsage] = []
        self.error: Exception | None = None
        self.calls: list[tuple[str, date, date]] = []

    async def list_for_owner(
        self, *, owner_id: str, first_day: date, last_day: date
    ) -> list[DailyUsage]:
        self.calls.append((owner_id, first_day, last_day))
        if self.error is not None:
            raise self.error
        return self.rows


class _App:
    def __init__(self, client: TestClient, reader: _Reader) -> None:
        self.client = client
        self.reader = reader

    def login(self) -> dict[str, str]:
        """가입·로그인을 실제 API로 거쳐 Bearer 헤더를 만든다."""
        body = {"email": "alice@example.com", "password": _PASSWORD}
        assert self.client.post("/api/v1/auth/signup", json=body).status_code == 201
        response = self.client.post("/api/v1/auth/login", json=body)
        return {"Authorization": f"Bearer {response.json()['access_token']}"}


@pytest.fixture
def api() -> Iterator[_App]:
    """저장소를 가짜로, 시계를 고정으로 바꾼 앱. lifespan(DB·클러스터)은 돌리지 않는다."""
    clock = FakeClock(_NOW)
    reader = _Reader()
    pool = ThreadPoolExecutor(max_workers=1)
    user_service = UserService(
        repository=cast(UserRepository, FakeUserRepository()),
        clock=clock,
        hash_executor=pool,
    )
    token_service = make_token_service(clock)
    usage_service = UsageService(repository=reader, clock=clock)
    app.dependency_overrides[get_user_service] = lambda: user_service
    app.dependency_overrides[get_token_service] = lambda: token_service
    app.dependency_overrides[get_usage_service] = lambda: usage_service
    # 가입이 Tenant를 만든다. 사용량은 클러스터와 상관없어 가짜로 둔다.
    tenants = FakeTenantRepository()
    app.dependency_overrides[get_tenant_repository] = lambda: tenants
    try:
        yield _App(TestClient(app), reader)
    finally:
        app.dependency_overrides.clear()
        pool.shutdown()


def _assert_error(response: Any, status_code: int, code: str) -> None:
    assert response.status_code == status_code
    assert response.json()["code"] == code
    assert set(response.json()) == {"code", "message"}


def test_get_usage_default_month(api: _App) -> None:
    headers = api.login()
    api.reader.rows = [
        DailyUsage(
            workspace_uid="0b8e3f1a-0000-4000-8000-000000000001",
            usage_date=date(2026, 12, 2),
            owner_id="ignored-by-summary",
            workspace_name="ml-practice",
            usage_ms=5_400_000,
            price_ms=100 * 5_400_000,
        )
    ]

    response = api.client.get(_USAGE, headers=headers)

    assert response.status_code == 200
    body = response.json()
    assert set(body) == {"month", "total", "days", "workspaces"}
    assert body["month"] == "2026-12"
    # 금액은 JSON 문자열이다.
    assert body["total"] == {"usage_ms": 5_400_000, "amount": "150.00"}
    assert len(body["days"]) == 31
    assert body["days"][1] == {
        "date": "2026-12-02",
        "usage_ms": 5_400_000,
        "amount": "150.00",
    }
    assert body["workspaces"] == [
        {
            "name": "ml-practice",
            "first_date": "2026-12-02",
            "last_date": "2026-12-02",
            "usage_ms": 5_400_000,
            "amount": "150.00",
        }
    ]
    # uid·owner_id 같은 내부 값은 없다.
    assert "workspace_uid" not in json.dumps(body)
    # 로그인한 유저의 이번 달(고정 시계 12/20 → 12월)을 조회했다.
    me = api.client.get("/api/v1/users/me", headers=headers).json()["id"]
    assert api.reader.calls == [(me, date(2026, 12, 1), date(2026, 12, 31))]


def test_month_query_example_is_accepted(api: _App) -> None:
    headers = api.login()
    for example in USAGE_MONTH_EXAMPLES.values():
        response = api.client.get(
            _USAGE, headers=headers, params={"month": example["value"]}
        )
        assert response.status_code == 200
        assert response.json()["month"] == example["value"]
        UsageResponse.model_validate(response.json())


@pytest.mark.parametrize(
    "month", ["2026-1", "2026-13", "0000-01", "", "2०२६-12", "2026-12-01"]
)
def test_invalid_month_is_400(api: _App, month: str) -> None:
    headers = api.login()

    response = api.client.get(_USAGE, headers=headers, params={"month": month})

    _assert_error(response, 400, "invalid_parameter")
    # 응답 본문에 입력값을 싣지 않는다.
    if month:
        assert month not in response.text
    assert api.reader.calls == []


def test_repeated_month_uses_last(api: _App) -> None:
    headers = api.login()

    response = api.client.get(f"{_USAGE}?month=2026-01&month=2026-02", headers=headers)

    assert response.status_code == 200
    assert response.json()["month"] == "2026-02"


@pytest.mark.parametrize(
    "headers", [{}, {"Authorization": "Bearer not-a-token"}], ids=["none", "invalid"]
)
def test_unauthenticated_is_401(api: _App, headers: dict[str, str]) -> None:
    _assert_error(api.client.get(_USAGE, headers=headers), 401, "auth_invalid_token")


def test_401_before_month_validation(api: _App) -> None:
    # 의존성(CurrentUser)이 쿼리 검증보다 먼저 풀린다.
    response = api.client.get(_USAGE, params={"month": "bad"})

    _assert_error(response, 401, "auth_invalid_token")


def test_db_error_is_500(api: _App) -> None:
    headers = api.login()
    api.reader.error = RuntimeError("db down")
    client = TestClient(app, raise_server_exceptions=False)

    response = client.get(_USAGE, headers=headers)

    assert response.status_code == 500
    assert response.json() == UNKNOWN_ERROR_BODY


def test_openapi() -> None:
    schema = app.openapi()
    operation = schema["paths"][_USAGE]["get"]
    assert set(operation["responses"]) == {"200", "400", "401", "500"}
    assert operation["security"] == [{"HTTPBearer": []}]
    assert '"422"' not in json.dumps(schema)
    example = operation["responses"]["200"]["content"]["application/json"]["example"]
    assert example == USAGE_RESPONSE_EXAMPLE
    UsageResponse.model_validate(example)
    # 금액은 응답 schema에서 문자열이다(FastAPI가 출력 schema를 따로 만든다).
    components = schema["components"]["schemas"]
    for name in ["UsageTotal", "UsageDay", "UsageWorkspace"]:
        assert components[name]["properties"]["amount"]["type"] == "string"
    (param,) = operation["parameters"]
    assert param["name"] == "month"
    assert param["required"] is False
    assert param["examples"] == USAGE_MONTH_EXAMPLES
