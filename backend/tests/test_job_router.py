import json
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from typing import Any, cast

import pytest
from fastapi.testclient import TestClient

from src.core.dependencies import (
    get_job_service,
    get_tenant_repository,
    get_token_service,
    get_user_service,
)
from src.main import app
from src.models.job_models import MAX_JOBS_PER_USER, JobStatus, JobType
from src.repository.job_repository import JobRepository
from src.repository.user_repository import UserRepository
from src.schemas.job_request import (
    CREATE_JOB_EXAMPLES,
    JOB_ID_PATH_EXAMPLES,
    LIST_JOBS_STATUS_EXAMPLES,
)
from src.schemas.job_response import (
    JOB_LIST_RESPONSE_EXAMPLE,
    JOB_RESPONSE_EXAMPLE,
    JobListResponse,
    JobResponse,
)
from src.services.job_service import JobService
from src.services.user_service import UserService
from tests.fakes import (
    FakeClock,
    FakeJobRepository,
    FakeTenantRepository,
    FakeUserRepository,
    make_token_service,
)

_NOW = datetime(2026, 12, 11, 9, 30, 0, 123000, tzinfo=UTC)
_PASSWORD = "correct-horse-battery"
_JOBS = "/api/v1/jobs"
_RESPONSE_FIELDS = set(JOB_RESPONSE_EXAMPLE)


class _App:
    """가짜 저장소로 바꾼 앱과, 테스트가 들여다볼 job 저장소."""

    def __init__(
        self, *, client: TestClient, jobs: FakeJobRepository, clock: FakeClock
    ) -> None:
        self.client = client
        self.jobs = jobs
        self.clock = clock

    def login(self, email: str = "alice@example.com") -> dict[str, str]:
        """가입·로그인을 실제 API로 거쳐 Bearer 헤더를 만든다."""
        body = {"email": email, "password": _PASSWORD}
        assert self.client.post("/api/v1/auth/signup", json=body).status_code == 201
        response = self.client.post("/api/v1/auth/login", json=body)
        assert response.status_code == 200
        return {"Authorization": f"Bearer {response.json()['access_token']}"}

    def create(self, headers: dict[str, str], **kwargs: Any) -> Any:
        return self.client.post(_JOBS, headers=headers, **kwargs)

    def create_named(self, headers: dict[str, str], name: str) -> str:
        """이름만 정해 job을 만들고 ID를 돌려준다."""
        response = self.create(headers, json={"name": name, "type": "notebook"})
        assert response.status_code == 201
        return response.json()["id"]

    def list(self, headers: dict[str, str], params: Any = None) -> Any:
        return self.client.get(_JOBS, headers=headers, params=params)

    def get(self, headers: dict[str, str], job_id: str, params: Any = None) -> Any:
        return self.client.get(f"{_JOBS}/{job_id}", headers=headers, params=params)

    def delete(self, headers: dict[str, str], job_id: str, **kwargs: Any) -> Any:
        # TestClient의 `.delete()`는 `json=`을 받지 않아 본문을 붙이려면 `request`로 보낸다.
        return self.client.request(
            "DELETE", f"{_JOBS}/{job_id}", headers=headers, **kwargs
        )

    def stored(self, job_id: str) -> Any:
        """가짜 저장소의 job. 상태·삭제처럼 API로 아직 못 바꾸는 값을 테스트가 직접 바꾼다."""
        return next(j for j in self.jobs.jobs if j.id == job_id)


@pytest.fixture
def api() -> Iterator[_App]:
    """job·user 저장소를 가짜로, 시계를 고정으로 바꾼 앱. lifespan(DB)은 돌리지 않는다."""
    clock = FakeClock(_NOW)
    jobs = FakeJobRepository()
    pool = ThreadPoolExecutor(max_workers=1)
    user_service = UserService(
        repository=cast(UserRepository, FakeUserRepository()),
        clock=clock,
        hash_executor=pool,
    )
    token_service = make_token_service(clock)
    job_service = JobService(cast(JobRepository, jobs), clock)
    app.dependency_overrides[get_user_service] = lambda: user_service
    app.dependency_overrides[get_token_service] = lambda: token_service
    app.dependency_overrides[get_job_service] = lambda: job_service
    # 유저를 가입 API로 만들므로 Tenant 저장소도 가짜로 둔다(클러스터에 붙지 않는다).
    tenants = FakeTenantRepository()
    app.dependency_overrides[get_tenant_repository] = lambda: tenants
    try:
        yield _App(client=TestClient(app), jobs=jobs, clock=clock)
    finally:
        app.dependency_overrides.clear()
        pool.shutdown()


def _assert_error(response: Any, status_code: int, code: str) -> None:
    assert response.status_code == status_code
    assert response.json()["code"] == code
    assert set(response.json()) == {"code", "message"}


# 타입과 이름만 보내면 small 크기의 pending job이 201로 만들어진다. 응답에 내부 필드가 없다.
def test_create(api: _App) -> None:
    response = api.create(api.login(), json={"name": "ml-practice", "type": "notebook"})
    assert response.status_code == 201
    body = response.json()
    assert set(body) == _RESPONSE_FIELDS
    [job] = api.jobs.jobs
    assert body == {
        "id": job.id,
        "type": "notebook",
        "name": "ml-practice",
        "size": "small",
        "desired_state": "running",
        "status": "pending",
        "reason": None,
        "created_at": "2026-12-11T09:30:00.123Z",
        "updated_at": "2026-12-11T09:30:00.123Z",
    }
    for internal in ("resources", "slot", "namespace", "owner_id", "user-"):
        assert internal not in response.text


# 본문의 owner_id는 무시되고 토큰의 유저 소유로 만들어진다.
def test_owner_from_token(api: _App) -> None:
    bob = api.login("bob@example.com")
    alice = api.login("alice@example.com")
    bob_id = api.client.get("/api/v1/users/me", headers=bob).json()["id"]
    alice_id = api.client.get("/api/v1/users/me", headers=alice).json()["id"]
    body = {"name": "ml-practice", "type": "notebook", "owner_id": bob_id}
    assert api.create(alice, json=body).status_code == 201
    assert api.jobs.jobs[0].owner_id == alice_id


# 형식 오류: 이름은 job_invalid_name, 타입·크기는 invalid_parameter.
# 여러 필드가 함께 틀리면 첫 필드인 name의 코드다.
@pytest.mark.parametrize(
    ("body", "code"),
    [
        ({"type": "notebook"}, "job_invalid_name"),
        ({"name": "", "type": "notebook"}, "job_invalid_name"),
        ({"name": "a" * 31, "type": "notebook"}, "job_invalid_name"),
        ({"name": "ML", "type": "notebook"}, "job_invalid_name"),
        ({"name": "1ml", "type": "notebook"}, "job_invalid_name"),
        ({"name": "ml-", "type": "notebook"}, "job_invalid_name"),
        ({"name": "ml practice", "type": "notebook"}, "job_invalid_name"),
        ({"name": 123, "type": "notebook"}, "job_invalid_name"),
        ({"name": "ml"}, "invalid_parameter"),
        ({"name": "ml", "type": "web"}, "invalid_parameter"),
        ({"name": "ml", "type": "NOTEBOOK"}, "invalid_parameter"),
        ({"name": "ml", "type": "notebook", "size": "huge"}, "invalid_parameter"),
        ({"name": "ml", "type": "notebook", "size": None}, "invalid_parameter"),
        ({"name": "ML", "type": "web", "size": "huge"}, "job_invalid_name"),
    ],
)
def test_invalid_fields(api: _App, body: dict[str, Any], code: str) -> None:
    _assert_error(api.create(api.login(), json=body), 400, code)
    assert api.jobs.jobs == []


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


# 11번째는 job_limit_exceeded, 삭제되지 않은 자기 job과 같은 이름은 job_name_duplicated.
def test_limit_and_duplicate(api: _App) -> None:
    alice = api.login()
    assert (
        api.create(alice, json={"name": "nb-0", "type": "notebook"}).status_code == 201
    )
    response = api.create(alice, json={"name": "nb-0", "type": "notebook"})
    _assert_error(response, 400, "job_name_duplicated")
    for i in range(1, MAX_JOBS_PER_USER):
        body = {"name": f"nb-{i}", "type": "notebook"}
        assert api.create(alice, json=body).status_code == 201
    response = api.create(alice, json={"name": "nb-extra", "type": "notebook"})
    _assert_error(response, 400, "job_limit_exceeded")
    assert len(api.jobs.jobs) == MAX_JOBS_PER_USER


# 다른 유저와는 이름이 겹쳐도 된다.
def test_same_name_other_user(api: _App) -> None:
    body = {"name": "ml-practice", "type": "notebook"}
    assert api.create(api.login("alice@example.com"), json=body).status_code == 201
    assert api.create(api.login("bob@example.com"), json=body).status_code == 201


# 토큰이 없거나 틀리면 올바른 본문이어도 401이고 job이 만들어지지 않는다.
@pytest.mark.parametrize(
    "headers",
    [{}, {"Authorization": "Bearer not-a-token"}, {"Authorization": "Basic abc"}],
    ids=["no-header", "malformed", "basic"],
)
def test_unauthenticated(api: _App, headers: dict[str, str]) -> None:
    response = api.create(headers, json={"name": "ml-practice", "type": "notebook"})
    _assert_error(response, 401, "auth_invalid_token")
    assert response.headers["www-authenticate"] == "Bearer"
    assert api.jobs.jobs == []


# 만료된 토큰과 없는 유저의 토큰도 401이고 job이 만들어지지 않는다.
def test_expired_or_unknown_user(api: _App) -> None:
    body = {"name": "ml-practice", "type": "notebook"}
    expired = api.login()
    api.clock.current = _NOW + timedelta(hours=1)
    _assert_error(api.create(expired, json=body), 401, "auth_invalid_token")

    token = make_token_service(api.clock).issue("u0123456789ab").access_token
    unknown = {"Authorization": f"Bearer {token}"}
    _assert_error(api.create(unknown, json=body), 401, "auth_invalid_token")
    assert api.jobs.jobs == []


# 요청 example을 실제로 보내면 201이고, 응답 example은 응답 schema로 왕복한다.
def test_examples(api: _App) -> None:
    alice = api.login()
    for example in CREATE_JOB_EXAMPLES.values():
        # example들의 이름이 같아 중복이 되므로 보내기 전에 저장소를 비운다.
        api.jobs.jobs.clear()
        assert api.create(alice, json=example["value"]).status_code == 201
    model = JobResponse.model_validate(JOB_RESPONSE_EXAMPLE)
    assert model.model_dump(mode="json") == JOB_RESPONSE_EXAMPLE


# OpenAPI: 201·400·401·500만 있고 Bearer 보안 스킴, type은 notebook 하나, 필수는 name·type.
def test_openapi() -> None:
    schema = app.openapi()
    operation = schema["paths"][_JOBS]["post"]
    assert set(operation["responses"]) == {"201", "400", "401", "500"}
    assert operation["security"] == [{"HTTPBearer": []}]
    assert '"422"' not in json.dumps(schema)
    request = schema["components"]["schemas"]["CreateJobRequest"]
    assert request["required"] == ["name", "type"]
    assert list(request["properties"]) == ["name", "type", "size"]
    assert request["properties"]["type"]["const"] == JobType.NOTEBOOK.value
    assert request["properties"]["size"]["default"] == "small"
    example = operation["responses"]["401"]["content"]["application/json"]["example"]
    assert example["code"] == "auth_invalid_token"


def _ids(response: Any) -> list[str]:
    assert response.status_code == 200
    assert set(response.json()) == {"items"}
    return [item["id"] for item in response.json()["items"]]


# 목록: 자기 job만 최신순(생성 시각, 같으면 ID 내림차순). 삭제된 job과 다른 유저의 job은 없다.
def test_list(api: _App) -> None:
    alice, bob = api.login("alice@example.com"), api.login("bob@example.com")
    first = api.create_named(alice, "first")
    second = api.create_named(alice, "second")  # first와 같은 시각, ID가 더 크다
    deleted = api.create_named(alice, "deleted")
    api.create_named(bob, "bob-nb")
    api.clock.current = _NOW + timedelta(milliseconds=1)
    newest = api.create_named(alice, "newest")
    api.stored(deleted).is_deleted = True

    response = api.list(alice)
    assert _ids(response) == [newest, second, first]
    item = response.json()["items"][0]
    assert set(item) == _RESPONSE_FIELDS
    assert item["created_at"] == "2026-12-11T09:30:00.124Z"
    for internal in ("resources", "slot", "namespace", "owner_id", "user-"):
        assert internal not in response.text


# 상태 필터는 그 상태만. 반복하면 마지막 값, 정의되지 않은 쿼리(파이썬 이름 status_filter 포함)는 무시.
@pytest.mark.parametrize(
    ("params", "expected"),
    [
        ({"status": "failed"}, ["failed"]),
        ({"status": "pending"}, ["pending"]),
        ({"status": "stopped"}, []),
        ([("status", "pending"), ("status", "failed")], ["failed"]),
        ({"status_filter": "failed", "page": "2"}, ["pending", "failed"]),
    ],
    ids=["failed", "pending", "none-match", "repeated-last", "unknown-ignored"],
)
def test_list_status_filter(api: _App, params: Any, expected: list[str]) -> None:
    alice = api.login()
    ids = {"failed": api.create_named(alice, "failed")}
    ids["pending"] = api.create_named(alice, "pending")
    api.stored(ids["failed"]).status = JobStatus.FAILED
    # 두 job은 같은 시각이라 ID가 큰 pending이 앞이다.
    order = [ids["pending"], ids["failed"]]
    assert _ids(api.list(alice, params)) == [
        i for i in order if i in {ids[n] for n in expected}
    ]


# job이 없으면 빈 목록이다.
def test_list_empty(api: _App) -> None:
    response = api.list(api.login())
    assert response.status_code == 200
    assert response.json() == {"items": []}


# 상태 값이 아니면(빈 값·대문자 포함) invalid_parameter다.
@pytest.mark.parametrize("value", ["", "RUNNING", "deleted", "bogus"])
def test_list_invalid_status(api: _App, value: str) -> None:
    _assert_error(api.list(api.login(), {"status": value}), 400, "invalid_parameter")


# 토큰이 없거나 틀리거나 만료·없는 유저면 401. 쿼리가 틀려도 401이 먼저다.
def test_list_unauthenticated(api: _App) -> None:
    for headers in ({}, {"Authorization": "Bearer not-a-token"}):
        for params in (None, {"status": "bogus"}):
            response = api.list(headers, params)
            _assert_error(response, 401, "auth_invalid_token")
            assert response.headers["www-authenticate"] == "Bearer"

    expired = api.login()
    api.clock.current = _NOW + timedelta(hours=1)
    _assert_error(api.list(expired), 401, "auth_invalid_token")
    token = make_token_service(api.clock).issue("u0123456789ab").access_token
    unknown = {"Authorization": f"Bearer {token}"}
    _assert_error(api.list(unknown), 401, "auth_invalid_token")


# 쿼리 example을 실제로 보내면 200이고, 응답 example은 응답 schema로 왕복한다.
def test_list_examples(api: _App) -> None:
    alice = api.login()
    for example in LIST_JOBS_STATUS_EXAMPLES.values():
        assert api.list(alice, {"status": example["value"]}).status_code == 200
    model = JobListResponse.model_validate(JOB_LIST_RESPONSE_EXAMPLE)
    assert model.model_dump(mode="json") == JOB_LIST_RESPONSE_EXAMPLE


# OpenAPI: 200·400·401·500만, Bearer 스킴, 쿼리는 선택 `status` 하나이고 JobStatus를 가리킨다.
def test_list_openapi() -> None:
    schema = app.openapi()
    operation = schema["paths"][_JOBS]["get"]
    assert set(operation["responses"]) == {"200", "400", "401", "500"}
    assert operation["security"] == [{"HTTPBearer": []}]
    [parameter] = operation["parameters"]
    assert (parameter["name"], parameter["in"], parameter["required"]) == (
        "status",
        "query",
        False,
    )
    refs = [s.get("$ref") for s in parameter["schema"]["anyOf"]]
    assert "#/components/schemas/JobStatus" in refs
    statuses = schema["components"]["schemas"]["JobStatus"]["enum"]
    assert statuses == [s.value for s in JobStatus]
    assert set(parameter["examples"]) == set(LIST_JOBS_STATUS_EXAMPLES)
    # FastAPI는 OpenAPI example에서 값이 None인 필드(reason)를 뺀다.
    example = operation["responses"]["200"]["content"]["application/json"]["example"]
    assert example == {
        "items": [
            {k: v for k, v in item.items() if v is not None}
            for item in JOB_LIST_RESPONSE_EXAMPLE["items"]
        ]
    }


# 상세: 자기 job을 목록 항목과 같은 모양으로 받는다. 응답에 내부 필드가 없다.
def test_get(api: _App) -> None:
    alice = api.login()
    job_id = api.create_named(alice, "ml-practice")

    response = api.get(alice, job_id)

    assert response.status_code == 200
    assert set(response.json()) == _RESPONSE_FIELDS
    assert response.json() == api.list(alice).json()["items"][0]
    for internal in ("resources", "slot", "namespace", "owner_id", "user-"):
        assert internal not in response.text


# 실패한 job은 사유(reason)와 함께 보인다.
def test_get_failed_reason(api: _App) -> None:
    alice = api.login()
    job_id = api.create_named(alice, "nb")
    api.stored(job_id).status = JobStatus.FAILED
    api.stored(job_id).reason = "ImagePullBackOff"

    body = api.get(alice, job_id).json()
    assert (body["status"], body["reason"]) == ("failed", "ImagePullBackOff")


# 없음·남의 것·삭제됨·형식이 틀린 ID는 모두 같은 404 본문이다(존재 여부를 숨긴다).
def test_get_not_found(api: _App) -> None:
    alice = api.login()
    bob = api.login("bob@example.com")
    kept = api.create_named(alice, "kept")
    deleted = api.create_named(alice, "deleted")
    api.stored(deleted).is_deleted = True
    bobs = api.create_named(bob, "bob-nb")

    assert kept.upper() != kept  # 가짜 ID에는 영문자가 있다
    bodies = []
    for job_id in ("f" * 24, bobs, deleted, kept.upper(), "not-an-id"):
        response = api.get(alice, job_id)
        _assert_error(response, 404, "job_not_found")
        bodies.append(response.json())
    assert all(body == bodies[0] for body in bodies)
    # 남의 job도 주인에게는 보인다(404가 조건 때문임을 확인).
    assert api.get(bob, bobs).status_code == 200


# 토큰이 없거나 틀리거나 만료·없는 유저면 401. ID가 무엇이든(자기 것·형식 틀림) 401이 먼저다.
def test_get_unauthenticated(api: _App) -> None:
    alice = api.login()
    job_id = api.create_named(alice, "nb")
    for headers in ({}, {"Authorization": "Bearer not-a-token"}):
        for target in (job_id, "not-an-id"):
            response = api.get(headers, target)
            _assert_error(response, 401, "auth_invalid_token")
            assert response.headers["www-authenticate"] == "Bearer"

    api.clock.current = _NOW + timedelta(hours=1)
    _assert_error(api.get(alice, job_id), 401, "auth_invalid_token")
    token = make_token_service(api.clock).issue("u0123456789ab").access_token
    unknown = {"Authorization": f"Bearer {token}"}
    _assert_error(api.get(unknown, job_id), 401, "auth_invalid_token")


# 정의되지 않은 쿼리는 무시한다.
def test_get_ignores_query(api: _App) -> None:
    alice = api.login()
    job_id = api.create_named(alice, "nb")
    response = api.get(alice, job_id, {"status": "bogus", "owner_id": "bob"})
    assert response.status_code == 200
    assert response.json()["id"] == job_id


# 경로 example은 응답 example의 id와 같고, 그 job이 있으면 실제로 200이다.
def test_get_examples(api: _App) -> None:
    alice = api.login()
    job_id = api.create_named(alice, "nb")
    [example] = JOB_ID_PATH_EXAMPLES.values()
    assert example["value"] == JOB_RESPONSE_EXAMPLE["id"]
    api.stored(job_id).id = example["value"]
    assert api.get(alice, example["value"]).status_code == 200


# OpenAPI: 200·401·404·500만(400 없음), Bearer 스킴, 경로 파라미터는 제약 없는 문자열과 example.
def test_get_openapi() -> None:
    schema = app.openapi()
    operation = schema["paths"][f"{_JOBS}/{{job_id}}"]["get"]
    assert set(operation["responses"]) == {"200", "401", "404", "500"}
    assert operation["security"] == [{"HTTPBearer": []}]
    [parameter] = operation["parameters"]
    assert (parameter["name"], parameter["in"], parameter["required"]) == (
        "job_id",
        "path",
        True,
    )
    assert set(parameter["schema"]) <= {"type", "title", "description"}
    assert parameter["schema"]["type"] == "string"
    assert set(parameter["examples"]) == set(JOB_ID_PATH_EXAMPLES)
    example = operation["responses"]["404"]["content"]["application/json"]["example"]
    assert example["code"] == "job_not_found"
    # FastAPI는 OpenAPI example에서 값이 None인 필드(reason)를 뺀다.
    ok = operation["responses"]["200"]["content"]["application/json"]["example"]
    assert ok == {k: v for k, v in JOB_RESPONSE_EXAMPLE.items() if v is not None}


# 삭제: 본문·content-type 없는 204. 그 뒤 상세 404, 목록에서 빠지고, 같은 이름으로 다시 만들 수 있다.
def test_delete(api: _App) -> None:
    alice = api.login()
    job_id = api.create_named(alice, "nb")
    kept = api.create_named(alice, "kept")

    response = api.delete(alice, job_id)

    assert response.status_code == 204
    assert response.content == b""
    assert "content-type" not in response.headers
    assert api.stored(job_id).is_deleted is True
    assert api.stored(job_id).deleted_at == _NOW
    _assert_error(api.get(alice, job_id), 404, "job_not_found")
    assert [item["id"] for item in api.list(alice).json()["items"]] == [kept]
    assert api.create(alice, json={"name": "nb", "type": "notebook"}).status_code == 201


# 10개를 가진 유저가 하나를 지우면 하나 더 만들 수 있다.
def test_delete_frees_slot(api: _App) -> None:
    alice = api.login()
    ids = [api.create_named(alice, f"nb-{i}") for i in range(MAX_JOBS_PER_USER)]
    response = api.create(alice, json={"name": "extra", "type": "notebook"})
    _assert_error(response, 400, "job_limit_exceeded")

    assert api.delete(alice, ids[3]).status_code == 204
    assert (
        api.create(alice, json={"name": "extra", "type": "notebook"}).status_code == 201
    )


# 없음·남의 것·이미 삭제됨·형식이 틀린 ID는 모두 같은 404이고 아무 job도 지워지지 않는다.
def test_delete_not_found(api: _App) -> None:
    alice = api.login()
    bob = api.login("bob@example.com")
    kept = api.create_named(alice, "kept")
    deleted = api.create_named(alice, "deleted")
    assert api.delete(alice, deleted).status_code == 204
    bobs = api.create_named(bob, "bob-nb")

    assert kept.upper() != kept  # 가짜 ID에는 영문자가 있다
    bodies = []
    for job_id in ("f" * 24, bobs, deleted, kept.upper(), "not-an-id"):
        response = api.delete(alice, job_id)
        _assert_error(response, 404, "job_not_found")
        bodies.append(response.json())
    assert all(body == bodies[0] for body in bodies)
    # 지운 것은 처음 하나뿐이다. 남의 job은 주인에게 여전히 보인다.
    assert [j.id for j in api.jobs.jobs if j.is_deleted] == [deleted]
    assert api.get(alice, kept).status_code == 200
    assert api.get(bob, bobs).status_code == 200


# 토큰이 없거나 틀리거나 만료·없는 유저면 401이고 지워지지 않는다. ID가 무엇이든 401이 먼저다.
def test_delete_unauthenticated(api: _App) -> None:
    alice = api.login()
    job_id = api.create_named(alice, "nb")
    for headers in ({}, {"Authorization": "Bearer not-a-token"}):
        for target in (job_id, "not-an-id"):
            response = api.delete(headers, target)
            _assert_error(response, 401, "auth_invalid_token")
            assert response.headers["www-authenticate"] == "Bearer"

    api.clock.current = _NOW + timedelta(hours=1)
    _assert_error(api.delete(alice, job_id), 401, "auth_invalid_token")
    token = make_token_service(api.clock).issue("u0123456789ab").access_token
    unknown = {"Authorization": f"Bearer {token}"}
    _assert_error(api.delete(unknown, job_id), 401, "auth_invalid_token")
    assert api.stored(job_id).is_deleted is False


# 본문과 정의되지 않은 쿼리는 무시한다.
def test_delete_ignores_body_and_query(api: _App) -> None:
    alice = api.login()
    job_id = api.create_named(alice, "nb")
    response = api.delete(
        alice, job_id, json={"owner_id": "bob"}, params={"force": "true"}
    )
    assert response.status_code == 204
    assert api.stored(job_id).is_deleted is True


# OpenAPI: 204·401·404·500만(400 없음), 204는 본문 없음, Bearer 스킴, 경로 파라미터는 상세와 같다.
def test_delete_openapi() -> None:
    schema = app.openapi()
    path = schema["paths"][f"{_JOBS}/{{job_id}}"]
    operation = path["delete"]
    assert set(operation["responses"]) == {"204", "401", "404", "500"}
    assert operation["responses"]["204"] == {"description": "Successful Response"}
    assert operation["security"] == [{"HTTPBearer": []}]
    assert operation["parameters"] == path["get"]["parameters"]
    example = operation["responses"]["404"]["content"]["application/json"]["example"]
    assert example["code"] == "job_not_found"
