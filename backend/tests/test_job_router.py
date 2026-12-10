import json
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from typing import Any, cast

import pytest
from fastapi.testclient import TestClient

from src.core.dependencies import get_job_service, get_token_service, get_user_service
from src.main import app
from src.models.job_models import MAX_JOBS_PER_USER, JobType
from src.repository.job_repository import JobRepository
from src.repository.user_repository import UserRepository
from src.schemas.job_request import CREATE_JOB_EXAMPLES
from src.schemas.job_response import JOB_RESPONSE_EXAMPLE, JobResponse
from src.services.job_service import JobService
from src.services.user_service import UserService
from tests.fakes import (
    FakeClock,
    FakeJobRepository,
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
