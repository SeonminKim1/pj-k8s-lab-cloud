"""WorkspaceService: spec 에러 표·예외 변환표의 줄마다, Tenant 분기, 404 규칙, 정렬·필터, 중지·시작."""

from datetime import UTC, datetime
from typing import cast

import pytest

from src.core.exception.my_exception import ErrorEnum, MyApiError
from src.models.tenant_models import TenantPhase
from src.models.user_models import User
from src.models.workspace_models import (
    WorkspaceDesiredState,
    WorkspacePhase,
    WorkspaceSize,
    WorkspaceSpec,
    WorkspaceType,
)
from src.repository.tenant_repository import TenantRepository
from src.repository.workspace_repository import WorkspaceNotFound, WorkspaceRepository
from src.schemas.workspace_request import CreateWorkspaceRequest
from src.schemas.workspace_response import WorkspaceStatusValue
from src.services.k8s_service import (
    K8sRejectedError,
    K8sSecretService,
    K8sTransientError,
)
from src.services.workspace_service import WorkspaceService
from tests.fakes import (
    FakeSecretService,
    FakeTenantRepository,
    FakeWorkspaceRepository,
    NamespaceState,
    make_tenant,
)

_OWNER = User(
    id="u3f9c2a1b7d0e",
    email="alice@example.com",
    password_hash="hash",
    created_at=datetime(2026, 12, 1, tzinfo=UTC),
)
_OTHER = "u000000000002"
_SPEC = WorkspaceSpec(type=WorkspaceType.NOTEBOOK, size=WorkspaceSize.SMALL)


@pytest.fixture
def workspaces() -> FakeWorkspaceRepository:
    repository = FakeWorkspaceRepository()
    repository.namespace_state(_OWNER.id, NamespaceState.READY)
    return repository


@pytest.fixture
def tenants() -> FakeTenantRepository:
    repository = FakeTenantRepository()
    repository.tenants[_OWNER.id] = make_tenant(_OWNER.id)
    return repository


@pytest.fixture
def secrets() -> FakeSecretService:
    return FakeSecretService()


@pytest.fixture
def service(
    workspaces: FakeWorkspaceRepository,
    tenants: FakeTenantRepository,
    secrets: FakeSecretService,
) -> WorkspaceService:
    return WorkspaceService(
        workspaces=cast(WorkspaceRepository, workspaces),
        tenants=cast(TenantRepository, tenants),
        secrets=cast(K8sSecretService, secrets),
    )


def _request(name: str = "ml-practice", size: str = "medium") -> CreateWorkspaceRequest:
    return CreateWorkspaceRequest.model_validate(
        {"name": name, "type": "notebook", "size": size}
    )


async def _expect(error: ErrorEnum, coro: object) -> None:
    with pytest.raises(MyApiError) as exc_info:
        await coro  # type: ignore[misc]
    assert exc_info.value.error_enum is error


# --- 생성 ---


# 정상: CR을 만들고 running/pending으로 응답한다. 소유자는 인증된 유저다.
async def test_create(
    service: WorkspaceService, workspaces: FakeWorkspaceRepository
) -> None:
    response = await service.create(owner=_OWNER, request=_request())

    assert response.name == "ml-practice"
    assert response.size == "medium"
    assert response.desired_state == "running"
    assert response.status == "pending"
    assert response.reason is None
    stored = workspaces.namespaces[_OWNER.id].workspaces["ml-practice"]
    assert stored.spec.desired_state is WorkspaceDesiredState.RUNNING


# Tenant가 없으면 다시 만들고(ensure) 준비 중이다. 쿠버네티스에 CR을 만들지 않는다.
async def test_create_without_tenant_ensures(
    service: WorkspaceService,
    workspaces: FakeWorkspaceRepository,
    tenants: FakeTenantRepository,
) -> None:
    del tenants.tenants[_OWNER.id]

    await _expect(
        ErrorEnum.TENANT_NOT_READY, service.create(owner=_OWNER, request=_request())
    )
    assert tenants.ensured == [_OWNER.id]
    assert "create" not in workspaces.calls


# ensure 뒤에는 이미 Ready인 Tenant가 돌아와도(동시 요청이 먼저 만듦) 준비 중이다.
async def test_create_after_ensure_is_not_ready_even_if_ready(
    service: WorkspaceService,
    workspaces: FakeWorkspaceRepository,
    tenants: FakeTenantRepository,
) -> None:
    del tenants.tenants[_OWNER.id]

    async def ensure_ready(user_id: str) -> object:
        tenants.ensured.append(user_id)
        return make_tenant(user_id)

    tenants.ensure = ensure_ready  # type: ignore[method-assign]
    await _expect(
        ErrorEnum.TENANT_NOT_READY, service.create(owner=_OWNER, request=_request())
    )
    assert "create" not in workspaces.calls


# Tenant가 Ready가 아니거나(status 없음 포함) 지워지는 중이면 준비 중이다.
@pytest.mark.parametrize(
    ("phase", "deleting"),
    [
        (None, False),
        (TenantPhase.PENDING, False),
        (TenantPhase.FAILED, False),
        (TenantPhase.READY, True),
    ],
)
async def test_create_tenant_not_ready(
    service: WorkspaceService,
    workspaces: FakeWorkspaceRepository,
    tenants: FakeTenantRepository,
    phase: TenantPhase | None,
    deleting: bool,
) -> None:
    tenants.tenants[_OWNER.id] = make_tenant(_OWNER.id, phase=phase, deleting=deleting)

    await _expect(
        ErrorEnum.TENANT_NOT_READY, service.create(owner=_OWNER, request=_request())
    )
    assert tenants.ensured == []
    assert "create" not in workspaces.calls


# 낡은 Ready: 네임스페이스 없음·지워지는 중·Quota 미준비로 생성이 거절되면 준비 중이다.
@pytest.mark.parametrize(
    "state",
    [
        NamespaceState.MISSING,
        NamespaceState.TERMINATING,
        NamespaceState.QUOTA_NOT_READY,
    ],
)
async def test_create_stale_ready(
    service: WorkspaceService,
    workspaces: FakeWorkspaceRepository,
    state: NamespaceState,
) -> None:
    workspaces.namespace_state(_OWNER.id, state)

    await _expect(
        ErrorEnum.TENANT_NOT_READY, service.create(owner=_OWNER, request=_request())
    )


# 정리 중인 것을 포함해 이미 한도면 한도 초과다.
async def test_create_limit_exceeded(
    service: WorkspaceService, workspaces: FakeWorkspaceRepository
) -> None:
    for i in range(workspaces.limit - 1):
        workspaces.put(owner_id=_OWNER.id, name=f"ws-{i}", spec=_SPEC)
    workspaces.put(owner_id=_OWNER.id, name="leaving", spec=_SPEC, deleting=True)

    await _expect(
        ErrorEnum.WORKSPACE_LIMIT_EXCEEDED,
        service.create(owner=_OWNER, request=_request()),
    )


# 이름이 한도보다 먼저다: 꽉 찼어도 같은 이름이면 중복이고, 생성(Quota)을 부르지 않는다.
async def test_create_name_before_limit(
    service: WorkspaceService, workspaces: FakeWorkspaceRepository
) -> None:
    for i in range(workspaces.limit - 1):
        workspaces.put(owner_id=_OWNER.id, name=f"ws-{i}", spec=_SPEC)
    workspaces.put(owner_id=_OWNER.id, name="ml-practice", spec=_SPEC)

    await _expect(
        ErrorEnum.WORKSPACE_NAME_DUPLICATED,
        service.create(owner=_OWNER, request=_request()),
    )
    assert "create" not in workspaces.calls


# 같은 이름이 있으면 중복, 정리 중이면 정리 중이다. 먼저 조회해 생성(Quota)을 부르지 않는다.
@pytest.mark.parametrize(
    ("deleting", "expected"),
    [
        (False, ErrorEnum.WORKSPACE_NAME_DUPLICATED),
        (True, ErrorEnum.WORKSPACE_NAME_DELETING),
    ],
)
async def test_create_name_conflict(
    service: WorkspaceService,
    workspaces: FakeWorkspaceRepository,
    deleting: bool,
    expected: ErrorEnum,
) -> None:
    workspaces.put(
        owner_id=_OWNER.id, name="ml-practice", spec=_SPEC, deleting=deleting
    )

    await _expect(expected, service.create(owner=_OWNER, request=_request()))
    assert workspaces.calls == ["get"]


# 경합: 먼저 조회할 때는 없었는데 생성이 409면, 다시 조회해 가른다.
# 그 조회에서도 사라졌으면(정리가 끝남) 정리 중으로 다시 시도를 안내한다.
@pytest.mark.parametrize(
    ("deleting", "next_get", "expected"),
    [
        (False, [None], ErrorEnum.WORKSPACE_NAME_DUPLICATED),
        (True, [None], ErrorEnum.WORKSPACE_NAME_DELETING),
        (True, [None, None], ErrorEnum.WORKSPACE_NAME_DELETING),
    ],
    ids=["appeared", "appeared-deleting", "then-gone"],
)
async def test_create_name_race(
    service: WorkspaceService,
    workspaces: FakeWorkspaceRepository,
    deleting: bool,
    next_get: list[None],
    expected: ErrorEnum,
) -> None:
    workspaces.put(
        owner_id=_OWNER.id, name="ml-practice", spec=_SPEC, deleting=deleting
    )
    workspaces.next_get = list(next_get)

    await _expect(expected, service.create(owner=_OWNER, request=_request()))
    assert workspaces.calls == ["get", "create", "get"]


# 다른 유저의 같은 이름은 상관없다(네임스페이스가 다르다).
async def test_create_same_name_other_user(
    service: WorkspaceService, workspaces: FakeWorkspaceRepository
) -> None:
    workspaces.put(owner_id=_OTHER, name="ml-practice", spec=_SPEC)

    response = await service.create(owner=_OWNER, request=_request())
    assert response.name == "ml-practice"


# Tenant 조회·생성, Workspace 생성의 예상 밖 실패는 그대로 올린다(전역 핸들러가 500).
async def test_create_passes_unexpected_errors(
    service: WorkspaceService, tenants: FakeTenantRepository
) -> None:
    tenants.get_error = RuntimeError("cluster down")
    with pytest.raises(RuntimeError, match="cluster down"):
        await service.create(owner=_OWNER, request=_request())

    tenants.get_error = None
    del tenants.tenants[_OWNER.id]
    tenants.error = RuntimeError("cluster down")
    with pytest.raises(RuntimeError, match="cluster down"):
        await service.create(owner=_OWNER, request=_request())


# Workspace 생성의 예상 밖 실패(연결 끊김·RBAC 403 등)도 그대로 올린다.
async def test_create_passes_unexpected_repository_errors(
    service: WorkspaceService, workspaces: FakeWorkspaceRepository
) -> None:
    async def fail(**kwargs: object) -> None:
        raise RuntimeError("cluster down")

    workspaces.create = fail  # type: ignore[method-assign]
    with pytest.raises(RuntimeError, match="cluster down"):
        await service.create(owner=_OWNER, request=_request())


# --- 목록 ---


# 정리 중인 것까지 최신순, 같은 초는 이름 오름차순. 상태는 계산된 값이다.
async def test_list_order_and_status(
    service: WorkspaceService, workspaces: FakeWorkspaceRepository
) -> None:
    early = datetime(2026, 12, 17, 9, 0, 0, tzinfo=UTC)
    late = datetime(2026, 12, 17, 9, 0, 1, tzinfo=UTC)
    # 가짜 list는 넣은 순서를 뒤집어 준다(zeta, old, alpha). 기대 순서와 달라야 정렬을 확인한다.
    workspaces.put(
        owner_id=_OWNER.id,
        name="alpha",
        spec=_SPEC,
        created_at=late,
        phase=WorkspacePhase.RUNNING,
    )
    workspaces.put(
        owner_id=_OWNER.id, name="old", spec=_SPEC, created_at=early, deleting=True
    )
    workspaces.put(owner_id=_OWNER.id, name="zeta", spec=_SPEC, created_at=late)

    response = await service.list_workspaces(owner=_OWNER, status=None)

    assert [(w.name, w.status) for w in response.items] == [
        ("alpha", "running"),
        ("zeta", "pending"),
        ("old", "deleting"),
    ]


# status 필터는 계산된 상태로 거른다(`deleting`, phase 없는 `pending` 포함).
@pytest.mark.parametrize(
    ("status", "expected"),
    [
        ("deleting", ["old"]),
        ("pending", ["new"]),
        ("failed", ["broken"]),
        ("stopped", []),
    ],
)
async def test_list_filter(
    service: WorkspaceService,
    workspaces: FakeWorkspaceRepository,
    status: str,
    expected: list[str],
) -> None:
    workspaces.put(
        owner_id=_OWNER.id,
        name="old",
        spec=_SPEC,
        phase=WorkspacePhase.FAILED,
        deleting=True,
    )
    workspaces.put(owner_id=_OWNER.id, name="new", spec=_SPEC)
    workspaces.put(
        owner_id=_OWNER.id,
        name="broken",
        spec=_SPEC,
        phase=WorkspacePhase.FAILED,
        reason="x",
    )

    response = await service.list_workspaces(
        owner=_OWNER, status=WorkspaceStatusValue(status)
    )
    assert [w.name for w in response.items] == expected


# 네임스페이스가 없으면 빈 목록이다. Tenant는 보지 않는다. 남의 것은 나오지 않는다.
async def test_list_empty_and_isolated(
    service: WorkspaceService,
    workspaces: FakeWorkspaceRepository,
    tenants: FakeTenantRepository,
) -> None:
    workspaces.put(owner_id=_OTHER, name="theirs", spec=_SPEC)
    del workspaces.namespaces[_OWNER.id]
    tenants.get_error = RuntimeError("must not be called")

    response = await service.list_workspaces(owner=_OWNER, status=None)
    assert response.items == []


# --- 상세·삭제 ---


# 상세: 자기 workspace 하나. operator가 쓴 상태와 사유를 보여 준다.
async def test_get(
    service: WorkspaceService, workspaces: FakeWorkspaceRepository
) -> None:
    workspaces.put(
        owner_id=_OWNER.id,
        name="ml-practice",
        spec=_SPEC,
        phase=WorkspacePhase.FAILED,
        reason="quota_exceeded",
    )

    response = await service.get_workspace(owner=_OWNER, name="ml-practice")
    assert (response.status, response.reason) == ("failed", "quota_exceeded")


_URL = "http://w0123456789abcdef.127.0.0.1.sslip.io:8080/"
_TOKEN = "t" * 43


# 상세: url은 CR에서, 토큰은 유저 네임스페이스의 같은 이름 Secret에서 이 CR uid로 소유를 확인해 읽는다.
async def test_get_with_token(
    service: WorkspaceService,
    workspaces: FakeWorkspaceRepository,
    secrets: FakeSecretService,
) -> None:
    workspace = workspaces.put(
        owner_id=_OWNER.id,
        name="ml-practice",
        spec=_SPEC,
        phase=WorkspacePhase.RUNNING,
        url=_URL,
    )
    key = (workspace.namespace, "ml-practice", workspace.uid)
    secrets.tokens[key] = _TOKEN

    response = await service.get_workspace(owner=_OWNER, name="ml-practice")

    assert (response.url, response.token) == (_URL, _TOKEN)
    assert secrets.calls == [key]


# 상세: 쓸 수 있는 토큰이 없으면(없음·남의 것·옛 CR 소유) null이고 나머지는 그대로다.
# 같은 이름을 다시 만든 경합: 옛 CR uid 소유의 Secret은 새 CR의 토큰이 아니다.
async def test_get_without_token(
    service: WorkspaceService,
    workspaces: FakeWorkspaceRepository,
    secrets: FakeSecretService,
) -> None:
    workspace = workspaces.put(owner_id=_OWNER.id, name="ml-practice", spec=_SPEC)
    secrets.tokens[(workspace.namespace, "ml-practice", "uid-old")] = _TOKEN

    response = await service.get_workspace(owner=_OWNER, name="ml-practice")

    assert (response.status, response.url, response.token) == ("pending", None, None)


# 상세: Secret 읽기 실패(403·일시적 오류)는 null로 숨기지 않고 그대로 올린다(전역 핸들러가 500).
@pytest.mark.parametrize(
    "error",
    [
        K8sRejectedError(status=403, kind="Secret", name="ml-practice", message=""),
        K8sTransientError("Secret ml-practice 요청 실패(503): "),
    ],
)
async def test_get_secret_errors_propagate(
    service: WorkspaceService,
    workspaces: FakeWorkspaceRepository,
    secrets: FakeSecretService,
    error: Exception,
) -> None:
    workspaces.put(owner_id=_OWNER.id, name="ml-practice", spec=_SPEC)
    secrets.error = error

    with pytest.raises(type(error)):
        await service.get_workspace(owner=_OWNER, name="ml-practice")


# 목록·생성·중지·시작은 Secret을 읽지 않는다(토큰은 상세에만). 목록에는 url이 실린다.
async def test_only_detail_reads_secret(
    service: WorkspaceService,
    workspaces: FakeWorkspaceRepository,
    secrets: FakeSecretService,
) -> None:
    workspaces.put(owner_id=_OWNER.id, name="ml-practice", spec=_SPEC, url=_URL)

    listing = await service.list_workspaces(owner=_OWNER, status=None)
    await service.create(owner=_OWNER, request=_request(name="second"))
    await service.stop_workspace(owner=_OWNER, name="ml-practice")
    await service.start_workspace(owner=_OWNER, name="ml-practice")

    assert [item.url for item in listing.items] == [_URL]
    assert secrets.calls == []


# 삭제: CR을 지운다.
async def test_delete(
    service: WorkspaceService, workspaces: FakeWorkspaceRepository
) -> None:
    workspaces.put(owner_id=_OWNER.id, name="ml-practice", spec=_SPEC)

    await service.delete_workspace(owner=_OWNER, name="ml-practice")
    assert "ml-practice" not in workspaces.namespaces[_OWNER.id].workspaces


# 없음·정리 중·남의 것·잘못된 이름은 상세·삭제 모두 같은 404다.
# 잘못된 이름은 쿠버네티스를 부르지 않고, 정리 중이면 delete를 부르지 않는다.
@pytest.mark.parametrize("action", ["get", "delete"])
@pytest.mark.parametrize(
    "name", ["nope", "leaving", "theirs", "Bad Name", "a" * 31, "../x", ""]
)
async def test_not_found(
    service: WorkspaceService,
    workspaces: FakeWorkspaceRepository,
    secrets: FakeSecretService,
    action: str,
    name: str,
) -> None:
    workspaces.put(owner_id=_OWNER.id, name="leaving", spec=_SPEC, deleting=True)
    workspaces.put(owner_id=_OTHER, name="theirs", spec=_SPEC)
    call = (
        service.get_workspace(owner=_OWNER, name=name)
        if action == "get"
        else service.delete_workspace(owner=_OWNER, name=name)
    )

    await _expect(ErrorEnum.WORKSPACE_NOT_FOUND, call)
    assert "delete" not in workspaces.calls
    assert secrets.calls == []  # 404면 토큰 Secret을 읽지 않는다
    if name in ("Bad Name", "a" * 31, "../x", ""):
        assert workspaces.calls == []


# 삭제: 조회 뒤 지우기 전에 사라졌으면 404다.
async def test_delete_vanished_after_get(
    service: WorkspaceService, workspaces: FakeWorkspaceRepository
) -> None:
    existing = workspaces.put(owner_id=_OWNER.id, name="ml-practice", spec=_SPEC)
    # 조회는 아직 있다고 보고, 실제로는 이미 사라졌다.
    workspaces.next_get = [existing]
    del workspaces.namespaces[_OWNER.id].workspaces["ml-practice"]

    await _expect(
        ErrorEnum.WORKSPACE_NOT_FOUND,
        service.delete_workspace(owner=_OWNER, name="ml-practice"),
    )
    assert workspaces.calls == ["get", "delete"]


# 지운 뒤 정리가 끝나기 전에는 목록에 `deleting`으로 남고, 상세는 404다.
async def test_deleted_shows_deleting_in_list(
    service: WorkspaceService, workspaces: FakeWorkspaceRepository
) -> None:
    workspaces.put(owner_id=_OWNER.id, name="ml-practice", spec=_SPEC)
    workspaces.hold_on_delete = True

    await service.delete_workspace(owner=_OWNER, name="ml-practice")

    listing = await service.list_workspaces(owner=_OWNER, status=None)
    assert [(w.name, w.status) for w in listing.items] == [("ml-practice", "deleting")]
    await _expect(
        ErrorEnum.WORKSPACE_NOT_FOUND,
        service.get_workspace(owner=_OWNER, name="ml-practice"),
    )


# 삭제의 예상 밖 실패는 그대로 올린다(전역 핸들러가 500).
async def test_delete_passes_unexpected_errors(
    service: WorkspaceService, workspaces: FakeWorkspaceRepository
) -> None:
    workspaces.put(owner_id=_OWNER.id, name="ml-practice", spec=_SPEC)
    workspaces.delete_error = RuntimeError("cluster down")

    with pytest.raises(RuntimeError, match="cluster down"):
        await service.delete_workspace(owner=_OWNER, name="ml-practice")


# --- 중지·시작 ---


# 정상: desired_state만 바뀌고 status는 operator가 반영하기 전이라 그대로다.
@pytest.mark.parametrize(
    ("action", "before", "after", "status"),
    [
        ("stop", WorkspaceDesiredState.RUNNING, "stopped", "running"),
        ("start", WorkspaceDesiredState.STOPPED, "running", "stopped"),
    ],
)
async def test_stop_start(
    service: WorkspaceService,
    workspaces: FakeWorkspaceRepository,
    action: str,
    before: WorkspaceDesiredState,
    after: str,
    status: str,
) -> None:
    workspaces.put(
        owner_id=_OWNER.id,
        name="ml-practice",
        spec=_SPEC.model_copy(update={"desired_state": before}),
        phase=WorkspacePhase.RUNNING
        if before is WorkspaceDesiredState.RUNNING
        else WorkspacePhase.STOPPED,
    )
    call = service.stop_workspace if action == "stop" else service.start_workspace

    response = await call(owner=_OWNER, name="ml-practice")

    assert response.desired_state == after
    assert response.status == status
    stored = workspaces.namespaces[_OWNER.id].workspaces["ml-practice"]
    assert (stored.spec.desired_state.value.lower(), stored.generation) == (after, 2)
    assert workspaces.calls == ["get", "set_desired_state"]


# 멱등: 이미 그 desired_state여도 쓰고(같은 값이라 generation은 그대로), 지금 값을 돌려준다.
# 관찰된 status는 보지 않는다. 조회한 값으로 건너뛰면 겹친 요청의 나중 쪽이 사라진다(아래 경합 테스트).
@pytest.mark.parametrize(
    ("action", "desired", "phase"),
    [
        ("stop", WorkspaceDesiredState.STOPPED, WorkspacePhase.RUNNING),
        ("start", WorkspaceDesiredState.RUNNING, WorkspacePhase.FAILED),
        ("start", WorkspaceDesiredState.RUNNING, None),
    ],
)
async def test_stop_start_idempotent(
    service: WorkspaceService,
    workspaces: FakeWorkspaceRepository,
    action: str,
    desired: WorkspaceDesiredState,
    phase: WorkspacePhase | None,
) -> None:
    existing = workspaces.put(
        owner_id=_OWNER.id,
        name="ml-practice",
        spec=_SPEC.model_copy(update={"desired_state": desired}),
        phase=phase,
    )
    call = service.stop_workspace if action == "stop" else service.start_workspace

    response = await call(owner=_OWNER, name="ml-practice")

    assert response.desired_state == desired.value.lower()
    assert workspaces.calls == ["get", "set_desired_state"]
    assert workspaces.namespaces[_OWNER.id].workspaces["ml-practice"] == existing


# Failed도 중지할 수 있다(종단 상태가 아니다).
async def test_stop_failed(
    service: WorkspaceService, workspaces: FakeWorkspaceRepository
) -> None:
    workspaces.put(
        owner_id=_OWNER.id,
        name="ml-practice",
        spec=_SPEC,
        phase=WorkspacePhase.FAILED,
        reason="crash_loop",
    )

    response = await service.stop_workspace(owner=_OWNER, name="ml-practice")
    assert (response.desired_state, response.status) == ("stopped", "failed")


# 없음·정리 중·남의 것·잘못된 이름은 상세와 같은 404다. 쓰지 않고, 잘못된 이름은 조회도 하지 않는다.
@pytest.mark.parametrize("action", ["stop", "start"])
@pytest.mark.parametrize(
    "name", ["nope", "leaving", "theirs", "Bad Name", "a" * 31, "../x", ""]
)
async def test_stop_start_not_found(
    service: WorkspaceService,
    workspaces: FakeWorkspaceRepository,
    action: str,
    name: str,
) -> None:
    stopped = _SPEC.model_copy(update={"desired_state": WorkspaceDesiredState.STOPPED})
    workspaces.put(owner_id=_OWNER.id, name="leaving", spec=stopped, deleting=True)
    workspaces.put(owner_id=_OTHER, name="theirs", spec=stopped)
    call = service.stop_workspace if action == "stop" else service.start_workspace

    await _expect(ErrorEnum.WORKSPACE_NOT_FOUND, call(owner=_OWNER, name=name))
    assert "set_desired_state" not in workspaces.calls
    if name in ("Bad Name", "a" * 31, "../x", ""):
        assert workspaces.calls == []


# 조회 뒤 쓰기 전에 사라졌거나 삭제가 시작됐으면 404다.
@pytest.mark.parametrize("race", ["vanished", "deleting"])
async def test_stop_after_get_race(
    service: WorkspaceService, workspaces: FakeWorkspaceRepository, race: str
) -> None:
    existing = workspaces.put(owner_id=_OWNER.id, name="ml-practice", spec=_SPEC)
    workspaces.next_set_result = [
        WorkspaceNotFound()
        if race == "vanished"
        else existing.model_copy(update={"deleting": True})
    ]

    await _expect(
        ErrorEnum.WORKSPACE_NOT_FOUND,
        service.stop_workspace(owner=_OWNER, name="ml-practice"),
    )
    assert workspaces.calls == ["get", "set_desired_state"]


# 쓰기의 예상 밖 실패는 그대로 올린다(전역 핸들러가 500).
async def test_stop_passes_unexpected_errors(
    service: WorkspaceService, workspaces: FakeWorkspaceRepository
) -> None:
    workspaces.put(owner_id=_OWNER.id, name="ml-practice", spec=_SPEC)
    workspaces.next_set_result = [RuntimeError("cluster down")]

    with pytest.raises(RuntimeError, match="cluster down"):
        await service.stop_workspace(owner=_OWNER, name="ml-practice")


# 중지와 시작이 겹치면 나중에 쓴 요청이 남는다(last write wins). 중지가 Stopped를 조회한 뒤
# 시작이 먼저 Running을 써도, 중지는 조회한 값으로 건너뛰지 않고 Stopped를 쓴다.
async def test_stop_after_concurrent_start(
    service: WorkspaceService, workspaces: FakeWorkspaceRepository
) -> None:
    stopped = workspaces.put(
        owner_id=_OWNER.id,
        name="ml-practice",
        spec=_SPEC.model_copy(update={"desired_state": WorkspaceDesiredState.STOPPED}),
    )
    # 중지의 조회는 Stopped를 보고, 그 뒤 실제 CR은 시작 요청이 Running으로 바꿨다.
    workspaces.next_get = [stopped]
    await workspaces.set_desired_state(
        owner_id=_OWNER.id,
        name="ml-practice",
        desired_state=WorkspaceDesiredState.RUNNING,
    )

    response = await service.stop_workspace(owner=_OWNER, name="ml-practice")

    assert response.desired_state == "stopped"
    stored = workspaces.namespaces[_OWNER.id].workspaces["ml-practice"]
    assert stored.spec.desired_state is WorkspaceDesiredState.STOPPED
