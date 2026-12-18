"""WorkspaceService를 실제 저장소로 조립해 클러스터에서 확인한다(`docs/010-api-workspace/spec.md` "테스트 범위").

- 저장소는 API 서비스 계정으로 가장한 클라이언트(`api_sa_client`)로 만든다. 그래서 RBAC도 함께 확인된다.
- `Tenant`는 operator(`operator_process`)가 `Ready`로 만든다. 유저 네임스페이스도 operator가 만든다.
- HTTP 층(앱·PostgreSQL)은 띄우지 않는다. HTTP는 `tests/test_workspace_router.py`가 가짜 저장소로 본다.
- 저장소 수준에서 이미 확인한 것(Quota 동시 생성, 정리 중 조회)과 네임스페이스 종료 중 변환은
  `tests/k8s/test_workspace_repository.py`가 맡는다.
- operator가 workspace도 반영하므로 Pod가 뜬다. 삭제는 하위 리소스가 지워진 뒤 끝난다.
- 테스트를 중간에 끊으면 test-hold finalizer가 남아 `user-t*` 네임스페이스가 Terminating에 머문다.
  `kubectl patch workspace <이름> -n user-t... --type=merge -p '{"metadata":{"finalizers":null}}'`로 뗀다.
"""

from collections.abc import Iterator
from datetime import UTC, datetime
from typing import Any

import pytest
from kubernetes import client

from src.core.dependencies import build_tenant_repository, build_workspace_repository
from src.core.exception.my_exception import ErrorEnum, MyApiError
from src.models.tenant_models import MAX_WORKSPACES_PER_USER
from src.models.user_models import User
from src.models.workspace_models import CRD_GROUP, CRD_VERSION, WORKSPACE_PLURAL
from src.schemas.workspace_request import CreateWorkspaceRequest
from src.services.workspace_service import WorkspaceService
from tests.k8s.conftest import delete_tenant, new_test_name, wait_until

pytestmark = pytest.mark.usefixtures("operator_process")

# operator가 돌고 있으면 Tenant를 만든 뒤 10초 안에 Ready다(component-operator-tenant SPEC).
READY_TIMEOUT_S = 10
# 정리 중 상태를 재현하려고 붙이는 더미 finalizer. 테스트가 끝나면 뗀다.
_HOLD_FINALIZER = "k8slab.io/test-hold"
# 삭제 → CR이 사라짐(component-operator-workspace SPEC "시간 상한"): Pod 종료와 PVC 정리를 기다린다.
DELETE_TIMEOUT_S = 60


@pytest.fixture
def service(api_sa_client: client.ApiClient) -> WorkspaceService:
    """API 서비스 계정 권한의 실제 저장소로 조립한 서비스(`dependencies.py`의 조립 함수 그대로)."""
    return WorkspaceService(
        workspaces=build_workspace_repository(api_sa_client, 5.0),
        tenants=build_tenant_repository(api_sa_client, 5.0),
    )


def _user(user_id: str) -> User:
    return User(
        id=user_id,
        email=f"{user_id}@example.com",
        password_hash="unused",
        created_at=datetime(2026, 12, 17, tzinfo=UTC),
    )


def _request(name: str) -> CreateWorkspaceRequest:
    return CreateWorkspaceRequest.model_validate({"name": name, "type": "notebook"})


def _tenant_phase(custom_api: client.CustomObjectsApi, name: str) -> str | None:
    try:
        tenant: dict[str, Any] = custom_api.get_cluster_custom_object(
            "k8slab.io", "v1alpha1", "tenants", name
        )
    except client.ApiException as error:
        if error.status == 404:
            return None
        raise
    return (tenant.get("status") or {}).get("phase")


def _wait_ready(custom_api: client.CustomObjectsApi, name: str) -> None:
    assert wait_until(
        lambda: _tenant_phase(custom_api, name) == "Ready", timeout_s=READY_TIMEOUT_S
    ), _tenant_phase(custom_api, name)


async def _expect(error: ErrorEnum, coro: Any) -> None:
    with pytest.raises(MyApiError) as exc_info:
        await coro
    assert exc_info.value.error_enum is error


def _set_hold(
    custom_api: client.CustomObjectsApi, user_id: str, name: str, *, hold: bool
) -> None:
    """관리자 권한으로 테스트 HOLD finalizer만 더하거나 뺀다. 이미 없으면(404) 넘어간다.

    목록 전체를 덮어쓰면 kopf finalizer까지 떼어 operator의 삭제 흐름을 건너뛴다. 그래서 읽고 고쳐 쓰며,
    그사이 kopf가 finalizer를 바꿨으면(resourceVersion 충돌 409) 다시 한다.
    """
    namespace = f"user-{user_id}"
    for _ in range(10):
        try:
            workspace = custom_api.get_namespaced_custom_object(
                CRD_GROUP, CRD_VERSION, namespace, WORKSPACE_PLURAL, name
            )
            finalizers = [
                f
                for f in workspace["metadata"].get("finalizers") or []
                if f != _HOLD_FINALIZER
            ]
            if hold:
                finalizers.append(_HOLD_FINALIZER)
            custom_api.patch_namespaced_custom_object(
                CRD_GROUP,
                CRD_VERSION,
                namespace,
                WORKSPACE_PLURAL,
                name,
                {
                    "metadata": {
                        "finalizers": finalizers,
                        "resourceVersion": workspace["metadata"]["resourceVersion"],
                    }
                },
            )
            return
        except client.ApiException as error:
            if error.status == 404:
                return
            if error.status != 409:
                raise
    raise AssertionError(f"{name}의 finalizer를 바꾸지 못했다(충돌 반복)")


@pytest.fixture
def user_without_tenant(custom_api: client.CustomObjectsApi) -> Iterator[str]:
    """Tenant가 없는 유저 ID(가입 때 Tenant 생성이 실패한 경우). 테스트가 만든 Tenant는 끝나면 지운다."""
    user_id = new_test_name()
    yield user_id
    delete_tenant(custom_api, user_id)


# API 서비스 계정 권한으로 생성 → 목록 → 상세 → 삭제가 한 바퀴 돈다.
async def test_round_trip(
    service: WorkspaceService, custom_api: client.CustomObjectsApi, tenant_name: str
) -> None:
    _wait_ready(custom_api, tenant_name)
    owner = _user(tenant_name)

    created = await service.create(owner=owner, request=_request("nb"))
    assert (created.status, created.desired_state) == ("pending", "running")

    listing = await service.list_workspaces(owner=owner, status=None)
    assert [w.name for w in listing.items] == ["nb"]
    assert await service.get_workspace(owner=owner, name="nb") == created

    await service.delete_workspace(owner=owner, name="nb")
    # operator가 하위 리소스를 지운 뒤 CR이 사라진다.
    assert wait_until(
        lambda: (
            not custom_api.list_namespaced_custom_object(
                CRD_GROUP, CRD_VERSION, f"user-{tenant_name}", WORKSPACE_PLURAL
            )["items"]
        ),
        timeout_s=DELETE_TIMEOUT_S,
        interval_s=0.5,
    )
    await _expect(
        ErrorEnum.WORKSPACE_NOT_FOUND, service.get_workspace(owner=owner, name="nb")
    )


# 정리 중: 같은 이름은 정리 중 코드, 목록에는 deleting, 상세·삭제는 404.
async def test_deleting_name(
    service: WorkspaceService, custom_api: client.CustomObjectsApi, tenant_name: str
) -> None:
    _wait_ready(custom_api, tenant_name)
    owner = _user(tenant_name)
    await service.create(owner=owner, request=_request("leaving"))
    _set_hold(custom_api, tenant_name, "leaving", hold=True)
    try:
        await service.delete_workspace(owner=owner, name="leaving")

        await _expect(
            ErrorEnum.WORKSPACE_NAME_DELETING,
            service.create(owner=owner, request=_request("leaving")),
        )
        listing = await service.list_workspaces(owner=owner, status=None)
        assert [(w.name, w.status) for w in listing.items] == [("leaving", "deleting")]
        await _expect(
            ErrorEnum.WORKSPACE_NOT_FOUND,
            service.get_workspace(owner=owner, name="leaving"),
        )
        await _expect(
            ErrorEnum.WORKSPACE_NOT_FOUND,
            service.delete_workspace(owner=owner, name="leaving"),
        )
    finally:
        _set_hold(custom_api, tenant_name, "leaving", hold=False)


# 정리 중인 하나를 포함해 10개까지만 받고, 11번째는 한도 초과다.
# 9개일 때 보낸 중복 이름은 Quota를 쓰지 않아 10번째가 바로 된다(409는 Quota를 약 5분 쓴다).
# operator가 반영하므로 기본 CPU 한도(2)에 맞는 small 몇 개는 Pod가 뜨고 나머지는 quota_exceeded가 된다.
# 이 테스트는 개수 한도만 보므로 결과와 상관없다. Tenant를 지울 때 모두 함께 지워진다.
async def test_limit_counts_deleting(
    service: WorkspaceService, custom_api: client.CustomObjectsApi, tenant_name: str
) -> None:
    _wait_ready(custom_api, tenant_name)
    owner = _user(tenant_name)
    await service.create(owner=owner, request=_request("leaving"))
    _set_hold(custom_api, tenant_name, "leaving", hold=True)
    try:
        await service.delete_workspace(owner=owner, name="leaving")
        for i in range(1, MAX_WORKSPACES_PER_USER - 1):
            await service.create(owner=owner, request=_request(f"nb-{i}"))
        await _expect(
            ErrorEnum.WORKSPACE_NAME_DUPLICATED,
            service.create(owner=owner, request=_request("nb-1")),
        )
        await _expect(
            ErrorEnum.WORKSPACE_NAME_DELETING,
            service.create(owner=owner, request=_request("leaving")),
        )
        await service.create(owner=owner, request=_request("last"))
        await _expect(
            ErrorEnum.WORKSPACE_LIMIT_EXCEEDED,
            service.create(owner=owner, request=_request("extra")),
        )
        listing = await service.list_workspaces(owner=owner, status=None)
        assert len(listing.items) == MAX_WORKSPACES_PER_USER
        assert [w.name for w in listing.items if w.status == "deleting"] == ["leaving"]
    finally:
        _set_hold(custom_api, tenant_name, "leaving", hold=False)


# Tenant가 없으면 다시 만들고 준비 중이다. operator가 Ready로 만든 뒤에는 생성이 된다.
async def test_missing_tenant_is_recreated(
    service: WorkspaceService,
    custom_api: client.CustomObjectsApi,
    user_without_tenant: str,
) -> None:
    owner = _user(user_without_tenant)
    assert _tenant_phase(custom_api, user_without_tenant) is None

    await _expect(
        ErrorEnum.TENANT_NOT_READY, service.create(owner=owner, request=_request("nb"))
    )
    _wait_ready(custom_api, user_without_tenant)

    created = await service.create(owner=owner, request=_request("nb"))
    assert created.name == "nb"
