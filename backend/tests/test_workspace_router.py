"""workspace 라우터: `api-job-*` 라우터 테스트 시나리오를 옮겼다(401, 검증 코드, 검사 순서, 상태 코드, 404, OpenAPI). 중지·시작도 같은 항목을 본다.

비즈니스 규칙의 줄마다 확인은 `test_workspace_service.py`가 한다. 여기서는 HTTP 층만 본다.
옛 `test_delete_frees_slot`은 옮기지 않았다. workspace는 정리 중에도 개수에 들어가 가짜 저장소로는
의미가 없고, 지운 뒤 다시 만들 수 있는지는 클러스터 테스트(`tests/k8s/test_workspace_api.py`)가 본다.
"""

import asyncio
import json
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from typing import Any, cast

import pytest
from fastapi.testclient import TestClient

from src.core.dependencies import (
    get_k8s_secret_service,
    get_tenant_repository,
    get_token_service,
    get_user_service,
    get_workspace_repository,
)
from src.main import app
from src.models.tenant_models import MAX_WORKSPACES_PER_USER, Tenant, TenantPhase
from src.models.workspace_models import WorkspacePhase
from src.repository.user_repository import UserRepository
from src.schemas.error_response import UNKNOWN_ERROR_BODY
from src.schemas.workspace_request import (
    CREATE_WORKSPACE_EXAMPLES,
    LIST_WORKSPACES_STATUS_EXAMPLES,
    WORKSPACE_NAME_PATH_EXAMPLES,
)
from src.schemas.workspace_response import (
    WORKSPACE_DETAIL_RESPONSE_EXAMPLE,
    WORKSPACE_LIST_RESPONSE_EXAMPLE,
    WORKSPACE_RESPONSE_EXAMPLE,
    WORKSPACE_STOP_RESPONSE_EXAMPLE,
    WorkspaceStatusValue,
)
from src.services.k8s_service import K8sRejectedError, K8sTransientError
from src.services.user_service import UserService
from tests.fakes import (
    FakeClock,
    FakeSecretService,
    FakeTenantRepository,
    FakeUserRepository,
    FakeWorkspaceRepository,
    NamespaceState,
    make_tenant,
    make_token_service,
)

_NOW = datetime(2026, 12, 17, 9, 30, 0, tzinfo=UTC)
_PASSWORD = "correct-horse-battery"
_WORKSPACES = "/api/v1/workspaces"
_RESPONSE_FIELDS = set(WORKSPACE_RESPONSE_EXAMPLE)


class _ReadyTenants(FakeTenantRepository):
    """가입한 유저의 Tenant를 Ready로 본다. `not_ready`에 넣은 유저는 그 Tenant를 돌려준다."""

    def __init__(self) -> None:
        super().__init__()
        self.overrides: dict[str, Tenant | None] = {}

    async def get(self, user_id: str) -> Tenant | None:
        if user_id in self.overrides:
            return self.overrides[user_id]
        return make_tenant(user_id)


class _App:
    """가짜 저장소로 바꾼 앱과, 테스트가 들여다볼 저장소."""

    def __init__(
        self,
        *,
        client: TestClient,
        workspaces: FakeWorkspaceRepository,
        tenants: _ReadyTenants,
        secrets: FakeSecretService,
        clock: FakeClock,
    ) -> None:
        self.client = client
        self.workspaces = workspaces
        self.tenants = tenants
        self.secrets = secrets
        self.clock = clock

    def login(self, email: str = "alice@example.com") -> dict[str, str]:
        """가입·로그인을 실제 API로 거쳐 Bearer 헤더를 만든다."""
        body = {"email": email, "password": _PASSWORD}
        assert self.client.post("/api/v1/auth/signup", json=body).status_code == 201
        response = self.client.post("/api/v1/auth/login", json=body)
        assert response.status_code == 200
        return {"Authorization": f"Bearer {response.json()['access_token']}"}

    def user_id(self, headers: dict[str, str]) -> str:
        return self.client.get("/api/v1/users/me", headers=headers).json()["id"]

    def create(self, headers: dict[str, str], **kwargs: Any) -> Any:
        return self.client.post(_WORKSPACES, headers=headers, **kwargs)

    def create_named(self, headers: dict[str, str], name: str) -> None:
        response = self.create(headers, json={"name": name, "type": "notebook"})
        assert response.status_code == 201

    def list(self, headers: dict[str, str], params: Any = None) -> Any:
        return self.client.get(_WORKSPACES, headers=headers, params=params)

    def get(self, headers: dict[str, str], name: str, params: Any = None) -> Any:
        return self.client.get(f"{_WORKSPACES}/{name}", headers=headers, params=params)

    def delete(self, headers: dict[str, str], name: str, **kwargs: Any) -> Any:
        # TestClient의 `.delete()`는 `json=`을 받지 않아 본문을 붙이려면 `request`로 보낸다.
        return self.client.request(
            "DELETE", f"{_WORKSPACES}/{name}", headers=headers, **kwargs
        )

    def action(
        self, headers: dict[str, str], name: str, verb: str, **kwargs: Any
    ) -> Any:
        """중지·시작(`verb`는 `stop` 또는 `start`)."""
        return self.client.post(
            f"{_WORKSPACES}/{name}/{verb}", headers=headers, **kwargs
        )

    def stored(self, headers: dict[str, str]) -> dict[str, Any]:
        """가짜 저장소에 있는 그 유저의 CR(정리 중 포함)."""
        namespace = self.workspaces.namespaces.get(self.user_id(headers))
        return dict(namespace.workspaces) if namespace else {}


@pytest.fixture
def api() -> Iterator[_App]:
    """저장소를 가짜로, 시계를 고정으로 바꾼 앱. lifespan(DB·클러스터)은 돌리지 않는다."""
    clock = FakeClock(_NOW)
    workspaces = FakeWorkspaceRepository()
    workspaces.default_namespace_state = NamespaceState.READY
    tenants = _ReadyTenants()
    secrets = FakeSecretService()
    pool = ThreadPoolExecutor(max_workers=1)
    user_service = UserService(
        repository=cast(UserRepository, FakeUserRepository()),
        clock=clock,
        hash_executor=pool,
    )
    token_service = make_token_service(clock)
    app.dependency_overrides[get_user_service] = lambda: user_service
    app.dependency_overrides[get_token_service] = lambda: token_service
    app.dependency_overrides[get_tenant_repository] = lambda: tenants
    app.dependency_overrides[get_workspace_repository] = lambda: workspaces
    app.dependency_overrides[get_k8s_secret_service] = lambda: secrets
    try:
        yield _App(
            client=TestClient(app),
            workspaces=workspaces,
            tenants=tenants,
            secrets=secrets,
            clock=clock,
        )
    finally:
        app.dependency_overrides.clear()
        pool.shutdown()


def _assert_error(response: Any, status_code: int, code: str) -> None:
    assert response.status_code == status_code
    assert response.json()["code"] == code
    assert set(response.json()) == {"code", "message"}


def _expired_or_unknown(
    api: _App, headers: dict[str, str] | None = None
) -> list[dict[str, str]]:
    """만료된 토큰과 없는 유저의 토큰. 시계를 1시간 옮기므로 이 뒤에는 새 로그인이 필요하다."""
    expired = headers or api.login("expired@example.com")
    api.clock.current = _NOW + timedelta(hours=1)
    token = make_token_service(api.clock).issue("u0123456789ab").access_token
    return [expired, {"Authorization": f"Bearer {token}"}]


def _names(response: Any) -> list[str]:
    assert response.status_code == 200
    assert set(response.json()) == {"items"}
    return [item["name"] for item in response.json()["items"]]


# FastAPI는 OpenAPI example에서 값이 None인 필드(reason)를 뺀다.
def _without_none(example: dict[str, Any]) -> dict[str, Any]:
    return {k: v for k, v in example.items() if v is not None}


# --- 생성 ---


# 타입과 이름만 보내면 small 크기의 pending workspace가 201로 만들어진다. 내부 필드가 없다.
def test_create(api: _App) -> None:
    alice = api.login()

    response = api.create(alice, json={"name": "ml-practice", "type": "notebook"})

    assert response.status_code == 201
    body = response.json()
    assert set(body) == _RESPONSE_FIELDS
    assert body | {"created_at": None} == {
        "name": "ml-practice",
        "type": "notebook",
        "size": "small",
        "desired_state": "running",
        "status": "pending",
        "reason": None,
        "stop_reason": None,
        "url": None,
        "created_at": None,
    }
    assert body["created_at"].endswith(".000Z")
    for internal in ("namespace", "uid", "generation", "user-"):
        assert internal not in response.text


# 본문의 owner_id·desired_state는 무시된다. 토큰의 유저 네임스페이스에 Running으로 만들어진다.
def test_owner_from_token(api: _App) -> None:
    alice = api.login()
    body = {
        "name": "ml-practice",
        "type": "notebook",
        "owner_id": "intruder",
        "desired_state": "stopped",
    }
    assert api.create(alice, json=body).status_code == 201
    stored = api.stored(alice)["ml-practice"]
    assert stored.namespace == f"user-{api.user_id(alice)}"
    assert stored.spec.desired_state.value == "Running"
    assert "intruder" not in api.workspaces.namespaces


# 형식 오류: 이름은 workspace_invalid_name, 타입·크기는 invalid_parameter.
# 여러 필드가 함께 틀리면 첫 필드인 name의 코드다.
@pytest.mark.parametrize(
    ("body", "code"),
    [
        ({"type": "notebook"}, "workspace_invalid_name"),
        ({"name": "Bad", "type": "notebook"}, "workspace_invalid_name"),
        ({"name": "a" * 31, "type": "notebook"}, "workspace_invalid_name"),
        ({"name": "1a", "type": "notebook"}, "workspace_invalid_name"),
        ({"name": "ok"}, "invalid_parameter"),
        ({"name": "ok", "type": "web"}, "invalid_parameter"),
        ({"name": "ok", "type": "notebook", "size": "huge"}, "invalid_parameter"),
        ({"name": "Bad", "type": "web", "size": "huge"}, "workspace_invalid_name"),
    ],
)
def test_invalid_fields(api: _App, body: dict[str, Any], code: str) -> None:
    _assert_error(api.create(api.login(), json=body), 400, code)


# 본문 자체가 잘못되면 invalid_parameter다.
@pytest.mark.parametrize(
    "kwargs",
    [
        {},
        {"content": b"{bad", "headers": {"Content-Type": "application/json"}},
        {"json": [1, 2]},
        {"json": "text"},
        {"content": b"name=ml", "headers": {"Content-Type": "text/plain"}},
    ],
    ids=["no-body", "broken-json", "array", "string", "not-json"],
)
def test_invalid_body(api: _App, kwargs: dict[str, Any]) -> None:
    kwargs = dict(kwargs)  # parametrize 값을 바꾸지 않게 복사한다.
    headers = api.login() | kwargs.pop("headers", {})
    _assert_error(api.create(headers, **kwargs), 400, "invalid_parameter")


# 같은 이름은 workspace_name_duplicated, 정리 중이면 workspace_name_deleting,
# 정리 중을 포함해 10개면 11번째는 workspace_limit_exceeded.
def test_limit_duplicate_and_deleting(api: _App) -> None:
    alice = api.login()
    api.create_named(alice, "nb-0")
    _assert_error(
        api.create(alice, json={"name": "nb-0", "type": "notebook"}),
        400,
        "workspace_name_duplicated",
    )
    api.workspaces.hold_on_delete = True
    assert api.delete(alice, "nb-0").status_code == 204
    _assert_error(
        api.create(alice, json={"name": "nb-0", "type": "notebook"}),
        400,
        "workspace_name_deleting",
    )
    for i in range(1, MAX_WORKSPACES_PER_USER):
        api.create_named(alice, f"nb-{i}")
    _assert_error(
        api.create(alice, json={"name": "extra", "type": "notebook"}),
        400,
        "workspace_limit_exceeded",
    )
    assert len(api.stored(alice)) == MAX_WORKSPACES_PER_USER


# Tenant가 없으면(다시 만든다)·Ready가 아니면·네임스페이스가 낡았으면 tenant_not_ready다.
def test_tenant_not_ready(api: _App) -> None:
    alice = api.login()
    user_id = api.user_id(alice)
    body = {"name": "ml-practice", "type": "notebook"}

    api.tenants.overrides[user_id] = None
    api.tenants.ensured.clear()
    _assert_error(api.create(alice, json=body), 400, "tenant_not_ready")
    assert api.tenants.ensured == [user_id]

    api.tenants.overrides[user_id] = make_tenant(user_id, phase=TenantPhase.PENDING)
    _assert_error(api.create(alice, json=body), 400, "tenant_not_ready")

    del api.tenants.overrides[user_id]
    api.workspaces.namespace_state(user_id, NamespaceState.TERMINATING)
    _assert_error(api.create(alice, json=body), 400, "tenant_not_ready")
    assert api.stored(alice) == {}


# 다른 유저와는 이름이 겹쳐도 된다.
def test_same_name_other_user(api: _App) -> None:
    api.create_named(api.login("alice@example.com"), "ml-practice")
    api.create_named(api.login("bob@example.com"), "ml-practice")


# 토큰이 없거나 틀리면 올바른 본문이어도 401이고 workspace가 만들어지지 않는다.
@pytest.mark.parametrize(
    "headers",
    [{}, {"Authorization": "Bearer not-a-token"}, {"Authorization": "Basic abc"}],
    ids=["no-header", "malformed", "basic"],
)
def test_unauthenticated(api: _App, headers: dict[str, str]) -> None:
    response = api.create(headers, json={"name": "ml-practice", "type": "notebook"})
    _assert_error(response, 401, "auth_invalid_token")
    assert response.headers["www-authenticate"] == "Bearer"
    assert api.workspaces.calls == []


# 만료된 토큰과 없는 유저의 토큰도 401이다. 필드가 틀려도 401이 먼저다(검사 순서).
def test_expired_or_unknown_user(api: _App) -> None:
    body = {"name": "ml-practice", "type": "notebook"}
    expired = api.login()
    api.clock.current = _NOW + timedelta(hours=1)
    _assert_error(api.create(expired, json=body), 401, "auth_invalid_token")
    _assert_error(
        api.create(expired, json={"name": "Bad", "type": "web"}),
        401,
        "auth_invalid_token",
    )

    token = make_token_service(api.clock).issue("u0123456789ab").access_token
    unknown = {"Authorization": f"Bearer {token}"}
    _assert_error(api.create(unknown, json=body), 401, "auth_invalid_token")
    assert api.workspaces.calls == []


# 검사 순서의 첫 단계: body JSON이 깨졌으면 토큰이 없어도 400이 먼저다(spec "검사 순서").
def test_broken_json_before_auth(api: _App) -> None:
    response = api.create({"Content-Type": "application/json"}, content=b"{bad")
    _assert_error(response, 400, "invalid_parameter")


# 요청 example을 실제로 보내면 201이다.
def test_examples(api: _App) -> None:
    alice = api.login()
    for example in CREATE_WORKSPACE_EXAMPLES.values():
        # example들의 이름이 같아 중복이 되므로 보내기 전에 저장소를 비운다.
        api.workspaces.namespaces.clear()
        assert api.create(alice, json=example["value"]).status_code == 201


# OpenAPI: 201·400·401·500만 있고 Bearer 보안 스킴, type은 notebook 하나, 필수는 name·type.
def test_openapi() -> None:
    schema = app.openapi()
    operation = schema["paths"][_WORKSPACES]["post"]
    assert set(operation["responses"]) == {"201", "400", "401", "500"}
    assert operation["security"] == [{"HTTPBearer": []}]
    assert '"422"' not in json.dumps(schema)
    request = schema["components"]["schemas"]["CreateWorkspaceRequest"]
    assert request["required"] == ["name", "type"]
    assert list(request["properties"]) == ["name", "type", "size"]
    assert request["properties"]["type"]["const"] == "notebook"
    assert request["properties"]["size"]["default"] == "small"
    created = operation["responses"]["201"]["content"]["application/json"]["example"]
    assert created == _without_none(WORKSPACE_RESPONSE_EXAMPLE)
    example = operation["responses"]["401"]["content"]["application/json"]["example"]
    assert example["code"] == "auth_invalid_token"


# --- 목록 ---


# 자기 workspace만 최신순(같은 초는 이름 오름차순). 정리 중이면 deleting. 다른 유저 것은 없다.
def test_list(api: _App) -> None:
    alice, bob = api.login("alice@example.com"), api.login("bob@example.com")
    api.create_named(alice, "first")
    api.create_named(alice, "leaving")
    api.create_named(bob, "bob-nb")
    api.create_named(alice, "newest")
    api.workspaces.hold_on_delete = True
    assert api.delete(alice, "leaving").status_code == 204

    response = api.list(alice)

    assert _names(response) == ["newest", "leaving", "first"]
    statuses = [item["status"] for item in response.json()["items"]]
    assert statuses == ["pending", "deleting", "pending"]
    assert set(response.json()["items"][0]) == _RESPONSE_FIELDS


# 상태 필터는 그 상태만(deleting 포함). 반복하면 마지막 값, 정의되지 않은 쿼리는 무시.
@pytest.mark.parametrize(
    ("params", "expected"),
    [
        ({"status": "failed"}, ["broken"]),
        ({"status": "deleting"}, ["leaving"]),
        ({"status": "running"}, []),
        ([("status", "deleting"), ("status", "failed")], ["broken"]),
        ({"status_filter": "failed", "page": "2"}, ["broken", "leaving", "ok"]),
    ],
)
def test_list_status_filter(api: _App, params: Any, expected: list[str]) -> None:
    alice = api.login()
    user_id = api.user_id(alice)
    for name in ("ok", "leaving", "broken"):
        api.create_named(alice, name)
    stored = api.stored(alice)
    api.workspaces.put(
        owner_id=user_id,
        name="broken",
        spec=stored["broken"].spec,
        phase=WorkspacePhase.FAILED,
        reason="quota_exceeded",
        created_at=stored["broken"].created_at,
    )
    api.workspaces.hold_on_delete = True
    assert api.delete(alice, "leaving").status_code == 204

    assert _names(api.list(alice, params)) == expected


# workspace가 없으면 빈 목록이다(네임스페이스가 아직 없어도).
def test_list_empty(api: _App) -> None:
    response = api.list(api.login())
    assert response.json() == {"items": []}


# 상태 값이 아니면(빈 값·대문자 포함) invalid_parameter다.
@pytest.mark.parametrize("value", ["", "RUNNING", "Failed", "deleted"])
def test_list_invalid_status(api: _App, value: str) -> None:
    _assert_error(api.list(api.login(), {"status": value}), 400, "invalid_parameter")


# 토큰이 없거나 틀리면 401. 쿼리가 틀려도 401이 먼저다.
def test_list_unauthenticated(api: _App) -> None:
    for headers in ({}, {"Authorization": "Bearer not-a-token"}):
        for params in (None, {"status": "WRONG"}):
            response = api.list(headers, params)
            _assert_error(response, 401, "auth_invalid_token")
            assert response.headers["www-authenticate"] == "Bearer"
    for headers in _expired_or_unknown(api):
        _assert_error(api.list(headers), 401, "auth_invalid_token")


# 쿼리 example을 실제로 보내면 200이다.
def test_list_examples(api: _App) -> None:
    alice = api.login()
    for example in LIST_WORKSPACES_STATUS_EXAMPLES.values():
        assert api.list(alice, {"status": example["value"]}).status_code == 200


# OpenAPI: 200·400·401·500만, 쿼리는 선택 `status` 하나이고 응답 상태 enum(다섯 값)을 가리킨다.
def test_list_openapi() -> None:
    schema = app.openapi()
    operation = schema["paths"][_WORKSPACES]["get"]
    assert set(operation["responses"]) == {"200", "400", "401", "500"}
    assert operation["security"] == [{"HTTPBearer": []}]
    [parameter] = operation["parameters"]
    assert (parameter["name"], parameter["in"], parameter["required"]) == (
        "status",
        "query",
        False,
    )
    refs = [s.get("$ref") for s in parameter["schema"]["anyOf"]]
    assert "#/components/schemas/WorkspaceStatusValue" in refs
    statuses = schema["components"]["schemas"]["WorkspaceStatusValue"]["enum"]
    assert statuses == [s.value for s in WorkspaceStatusValue]
    assert "deleting" in statuses
    assert set(parameter["examples"]) == set(LIST_WORKSPACES_STATUS_EXAMPLES)
    example = operation["responses"]["200"]["content"]["application/json"]["example"]
    assert example == {
        "items": [_without_none(i) for i in WORKSPACE_LIST_RESPONSE_EXAMPLE["items"]]
    }


# --- 상세 ---


# 자기 workspace를 목록 항목 + token으로 받는다(아직 Secret이 없으면 null). 실패면 사유가 보인다.
def test_get(api: _App) -> None:
    alice = api.login()
    api.create_named(alice, "ml-practice")

    response = api.get(alice, "ml-practice")

    assert response.status_code == 200
    assert response.json() == {**api.list(alice).json()["items"][0], "token": None}

    stored = api.stored(alice)["ml-practice"]
    api.workspaces.put(
        owner_id=api.user_id(alice),
        name="ml-practice",
        spec=stored.spec,
        phase=WorkspacePhase.FAILED,
        reason="quota_exceeded",
        created_at=stored.created_at,
    )
    body = api.get(alice, "ml-practice").json()
    assert (body["status"], body["reason"]) == ("failed", "quota_exceeded")


# 없음·남의 것·정리 중·형식이 틀린 이름은 모두 같은 404 본문이다(존재 여부를 숨긴다).
def test_get_not_found(api: _App) -> None:
    alice, bob = api.login("alice@example.com"), api.login("bob@example.com")
    api.create_named(bob, "bobs")
    api.create_named(alice, "leaving")
    api.workspaces.hold_on_delete = True
    assert api.delete(alice, "leaving").status_code == 204

    bodies = []
    for name in ("nope", "bobs", "leaving", "Bad", "a" * 31, "%20"):
        response = api.get(alice, name)
        _assert_error(response, 404, "workspace_not_found")
        bodies.append(response.json())
    assert all(body == bodies[0] for body in bodies)
    assert api.get(bob, "bobs").status_code == 200


# 토큰이 없거나 틀리면 401. 이름이 무엇이든(자기 것·형식 틀림) 401이 먼저다.
def test_get_unauthenticated(api: _App) -> None:
    alice = api.login()
    api.create_named(alice, "nb")
    for headers in ({}, {"Authorization": "Bearer not-a-token"}):
        for target in ("nb", "Bad"):
            _assert_error(api.get(headers, target), 401, "auth_invalid_token")
    for headers in _expired_or_unknown(api, alice):
        _assert_error(api.get(headers, "nb"), 401, "auth_invalid_token")


# 정의되지 않은 쿼리는 무시한다.
def test_get_ignores_query(api: _App) -> None:
    alice = api.login()
    api.create_named(alice, "nb")
    assert api.get(alice, "nb", params={"verbose": "true"}).status_code == 200


# 경로 example은 응답 example의 name과 같고, 그 workspace가 있으면 실제로 200이다.
def test_get_examples(api: _App) -> None:
    alice = api.login()
    [example] = WORKSPACE_NAME_PATH_EXAMPLES.values()
    assert example["value"] == WORKSPACE_RESPONSE_EXAMPLE["name"]
    api.create_named(alice, example["value"])
    assert api.get(alice, example["value"]).status_code == 200


# OpenAPI: 200·401·404·500만(400 없음), 경로 파라미터는 제약 없는 문자열과 example.
def test_get_openapi() -> None:
    schema = app.openapi()
    operation = schema["paths"][f"{_WORKSPACES}/{{name}}"]["get"]
    assert set(operation["responses"]) == {"200", "401", "404", "500"}
    assert operation["security"] == [{"HTTPBearer": []}]
    [parameter] = operation["parameters"]
    assert (parameter["name"], parameter["in"], parameter["required"]) == (
        "name",
        "path",
        True,
    )
    assert set(parameter["schema"]) <= {"type", "title", "description"}
    assert parameter["schema"]["type"] == "string"
    assert set(parameter["examples"]) == set(WORKSPACE_NAME_PATH_EXAMPLES)
    example = operation["responses"]["404"]["content"]["application/json"]["example"]
    assert example["code"] == "workspace_not_found"
    ok = operation["responses"]["200"]["content"]["application/json"]["example"]
    assert ok == _without_none(WORKSPACE_DETAIL_RESPONSE_EXAMPLE)
    # 200 스키마는 상세 모델(token 포함)이고, 목록 항목 스키마에는 token이 없다.
    ok_schema = operation["responses"]["200"]["content"]["application/json"]["schema"]
    assert ok_schema == {"$ref": "#/components/schemas/WorkspaceDetailResponse"}
    schemas = schema["components"]["schemas"]
    assert "token" in schemas["WorkspaceDetailResponse"]["properties"]
    assert "token" not in schemas["WorkspaceResponse"]["properties"]
    assert "url" in schemas["WorkspaceResponse"]["properties"]


_URL = "http://w0123456789abcdef.127.0.0.1.sslip.io:8080/"
_TOKEN = "t" * 43


# 접속 값: 상세는 url·token을, 목록·중지·시작은 url만 싣는다. 상세 200만 캐시 금지 헤더가 붙는다.
def test_get_access_values(api: _App) -> None:
    alice = api.login()
    api.create_named(alice, "ml-practice")
    stored = api.stored(alice)["ml-practice"]
    workspace = api.workspaces.put(
        owner_id=api.user_id(alice),
        name="ml-practice",
        spec=stored.spec,
        phase=WorkspacePhase.RUNNING,
        created_at=stored.created_at,
        url=_URL,
    )
    api.secrets.tokens[(workspace.namespace, "ml-practice", workspace.uid)] = _TOKEN

    detail = api.get(alice, "ml-practice")
    assert detail.status_code == 200
    assert (detail.json()["url"], detail.json()["token"]) == (_URL, _TOKEN)
    assert detail.headers["cache-control"] == "no-store"

    listing = api.list(alice)
    [item] = listing.json()["items"]
    assert item["url"] == _URL
    assert "token" not in item
    assert "cache-control" not in listing.headers
    for verb in ("stop", "start"):
        body = api.action(alice, "ml-practice", verb).json()
        assert body["url"] == _URL
        assert "token" not in body
    created = api.create(alice, json={"name": "second", "type": "notebook"}).json()
    assert "token" not in created

    missing = api.get(alice, "nope")
    assert missing.status_code == 404
    assert "cache-control" not in missing.headers


# Secret 조회 실패(403·일시적 오류)는 null로 숨기지 않고 500이다. 본문은 전역 500 본문뿐이다.
@pytest.mark.parametrize(
    "error",
    [
        K8sRejectedError(status=403, kind="Secret", name="ml-practice", message=""),
        K8sTransientError("Secret ml-practice 요청 실패(503): "),
    ],
)
def test_get_secret_failure(api: _App, error: Exception) -> None:
    alice = api.login()
    api.create_named(alice, "ml-practice")
    api.secrets.error = error
    client = TestClient(app, raise_server_exceptions=False)

    response = client.get(f"{_WORKSPACES}/ml-practice", headers=alice)

    assert response.status_code == 500
    assert response.json() == UNKNOWN_ERROR_BODY
    assert "cache-control" not in response.headers


# --- 삭제 ---


# 본문·content-type 없는 204. 그 뒤 상세 404, 목록에서 빠지고, 같은 이름으로 다시 만들 수 있다.
def test_delete(api: _App) -> None:
    alice = api.login()
    api.create_named(alice, "nb")
    api.create_named(alice, "kept")

    response = api.delete(alice, "nb")

    assert response.status_code == 204
    assert response.content == b""
    assert "content-type" not in response.headers
    _assert_error(api.get(alice, "nb"), 404, "workspace_not_found")
    assert _names(api.list(alice)) == ["kept"]
    api.create_named(alice, "nb")


# 없음·남의 것·이미 정리 중·형식이 틀린 이름은 모두 같은 404이고 아무것도 지워지지 않는다.
def test_delete_not_found(api: _App) -> None:
    alice, bob = api.login("alice@example.com"), api.login("bob@example.com")
    api.create_named(alice, "kept")
    api.create_named(alice, "leaving")
    api.create_named(bob, "bobs")
    api.workspaces.hold_on_delete = True
    assert api.delete(alice, "leaving").status_code == 204
    api.workspaces.calls.clear()

    bodies = []
    for name in ("nope", "bobs", "leaving", "KEPT", "Bad Name"):
        response = api.delete(alice, name)
        _assert_error(response, 404, "workspace_not_found")
        bodies.append(response.json())
    assert all(body == bodies[0] for body in bodies)
    assert "delete" not in api.workspaces.calls
    assert api.get(alice, "kept").status_code == 200
    assert api.get(bob, "bobs").status_code == 200


# 토큰이 없거나 틀리거나 만료·없는 유저면 401이고 지워지지 않는다. 이름이 무엇이든 401이 먼저다.
def test_delete_unauthenticated(api: _App) -> None:
    alice = api.login()
    api.create_named(alice, "nb")
    for headers in ({}, {"Authorization": "Bearer not-a-token"}):
        for target in ("nb", "Bad"):
            response = api.delete(headers, target)
            _assert_error(response, 401, "auth_invalid_token")
            assert response.headers["www-authenticate"] == "Bearer"

    api.clock.current = _NOW + timedelta(hours=1)
    _assert_error(api.delete(alice, "nb"), 401, "auth_invalid_token")
    token = make_token_service(api.clock).issue("u0123456789ab").access_token
    unknown = {"Authorization": f"Bearer {token}"}
    _assert_error(api.delete(unknown, "nb"), 401, "auth_invalid_token")
    api.clock.current = _NOW
    assert "nb" in api.stored(alice)


# 본문과 정의되지 않은 쿼리는 무시한다.
def test_delete_ignores_body_and_query(api: _App) -> None:
    alice = api.login()
    api.create_named(alice, "nb")
    response = api.delete(alice, "nb", json={"owner_id": "bob"}, params={"force": "1"})
    assert response.status_code == 204
    assert api.stored(alice) == {}


# OpenAPI: 204·401·404·500만(400 없음), 204는 본문 없음, 경로 파라미터는 상세와 같다.
def test_delete_openapi() -> None:
    schema = app.openapi()
    path = schema["paths"][f"{_WORKSPACES}/{{name}}"]
    operation = path["delete"]
    assert set(operation["responses"]) == {"204", "401", "404", "500"}
    assert operation["responses"]["204"] == {"description": "Successful Response"}
    assert operation["security"] == [{"HTTPBearer": []}]
    assert operation["parameters"] == path["get"]["parameters"]
    example = operation["responses"]["404"]["content"]["application/json"]["example"]
    assert example["code"] == "workspace_not_found"


# --- 중지·시작 ---


# 중지하면 desired_state만 stopped로 바뀐 200 본문이고, 다시 시작하면 running이다.
# status는 operator가 반영하기 전이라 그대로다. 같은 요청을 반복해도 200이다.
def test_stop_start(api: _App) -> None:
    alice = api.login()
    api.create_named(alice, "nb")

    for verb, desired in (
        ("stop", "stopped"),
        ("stop", "stopped"),
        ("start", "running"),
    ):
        response = api.action(alice, "nb", verb)
        assert response.status_code == 200
        body = response.json()
        assert set(body) == _RESPONSE_FIELDS
        assert (body["name"], body["desired_state"], body["status"]) == (
            "nb",
            desired,
            "pending",
        )
        stored = api.stored(alice)["nb"]
        assert stored.spec.desired_state.value.lower() == desired
    # 중지 한 번, 시작 한 번만 값이 바뀌었다(반복한 중지는 쓰지 않는다).
    assert api.stored(alice)["nb"].generation == 3


# 멈춘 이유가 목록·상세·생성·중지·시작 응답에 실린다(spec "응답별 값", 경합 표).
def test_stop_reason(api: _App) -> None:
    alice = api.login()
    created = api.create(alice, json={"name": "nb", "type": "notebook"})
    assert created.json()["stop_reason"] is None

    def idle_stop() -> None:
        """operator의 유휴 자동 중지를 흉내 낸다(같은 resourceVersion 조건 patch)."""
        stored = api.stored(alice)["nb"]
        stopped = asyncio.run(
            api.workspaces.stop_idle(
                namespace=stored.namespace,
                name="nb",
                resource_version=stored.resource_version,
                idle_generation=stored.generation + 1,
            )
        )
        assert stopped

    def listed_and_detail() -> tuple[str | None, str | None]:
        [item] = api.list(alice).json()["items"]
        return item["stop_reason"], api.get(alice, "nb").json()["stop_reason"]

    idle_stop()
    assert listed_and_detail() == ("idle", "idle")
    # 이미 유휴로 멈춘 것을 다시 중지하면 바뀌는 것이 없어 계속 idle이다.
    assert api.action(alice, "nb", "stop").json()["stop_reason"] == "idle"
    assert listed_and_detail() == ("idle", "idle")
    # 시작하면 null, 그 뒤 유저 중지는 user다(generation이 올라 annotation과 어긋난다).
    assert api.action(alice, "nb", "start").json()["stop_reason"] is None
    assert listed_and_detail() == (None, None)
    assert api.action(alice, "nb", "stop").json()["stop_reason"] == "user"
    assert listed_and_detail() == ("user", "user")

    # 유휴로 멈춘 것을 지우기 시작하면 정리 중이라 null이다.
    api.action(alice, "nb", "start")
    idle_stop()
    api.workspaces.hold_on_delete = True
    assert api.delete(alice, "nb").status_code == 204
    [item] = api.list(alice).json()["items"]
    assert (item["status"], item["stop_reason"]) == ("deleting", None)


# 없음·남의 것·정리 중·형식이 틀린 이름은 모두 같은 404이고 아무것도 바뀌지 않는다.
@pytest.mark.parametrize("verb", ["stop", "start"])
def test_stop_start_not_found(api: _App, verb: str) -> None:
    alice, bob = api.login("alice@example.com"), api.login("bob@example.com")
    api.create_named(alice, "leaving")
    api.create_named(bob, "bobs")
    api.workspaces.hold_on_delete = True
    assert api.delete(alice, "leaving").status_code == 204
    api.workspaces.calls.clear()

    bodies = []
    for name in ("nope", "bobs", "leaving", "KEPT", "Bad Name"):
        response = api.action(alice, name, verb)
        _assert_error(response, 404, "workspace_not_found")
        bodies.append(response.json())
    assert all(body == bodies[0] for body in bodies)
    assert "set_desired_state" not in api.workspaces.calls


# 토큰이 없거나 틀리거나 만료·없는 유저면 401이고 바뀌지 않는다. 이름이 무엇이든 401이 먼저다.
@pytest.mark.parametrize("verb", ["stop", "start"])
def test_stop_start_unauthenticated(api: _App, verb: str) -> None:
    alice = api.login()
    api.create_named(alice, "nb")
    for headers in ({}, {"Authorization": "Bearer not-a-token"}):
        for target in ("nb", "Bad"):
            response = api.action(headers, target, verb)
            _assert_error(response, 401, "auth_invalid_token")
            assert response.headers["www-authenticate"] == "Bearer"
    for headers in _expired_or_unknown(api, alice):
        _assert_error(api.action(headers, "nb", verb), 401, "auth_invalid_token")
    api.clock.current = _NOW
    assert "set_desired_state" not in api.workspaces.calls


# 본문과 정의되지 않은 쿼리는 무시한다(본문으로 다른 상태를 넣을 수 없다).
def test_stop_ignores_body_and_query(api: _App) -> None:
    alice = api.login()
    api.create_named(alice, "nb")
    response = api.action(
        alice, "nb", "stop", json={"desired_state": "running"}, params={"force": "1"}
    )
    assert response.status_code == 200
    assert response.json()["desired_state"] == "stopped"


# OpenAPI: 200·401·404·500만(400 없음), 본문 없음, 경로 파라미터는 상세와 같다.
@pytest.mark.parametrize(
    ("verb", "expected_ok"),
    [
        ("stop", WORKSPACE_STOP_RESPONSE_EXAMPLE),
        ("start", WORKSPACE_RESPONSE_EXAMPLE),
    ],
)
def test_stop_start_openapi(verb: str, expected_ok: dict[str, Any]) -> None:
    schema = app.openapi()
    operation = schema["paths"][f"{_WORKSPACES}/{{name}}/{verb}"]["post"]
    assert set(operation["responses"]) == {"200", "401", "404", "500"}
    assert "requestBody" not in operation
    assert operation["security"] == [{"HTTPBearer": []}]
    get_parameters = schema["paths"][f"{_WORKSPACES}/{{name}}"]["get"]["parameters"]
    assert operation["parameters"] == get_parameters
    example = operation["responses"]["404"]["content"]["application/json"]["example"]
    assert example["code"] == "workspace_not_found"
    ok = operation["responses"]["200"]["content"]["application/json"]["example"]
    assert ok == _without_none(expected_ok)
    assert "012-api-workspace-lifecycle" in operation["description"]
