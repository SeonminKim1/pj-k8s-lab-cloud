"""WorkspaceService를 실제 저장소로 조립해 클러스터에서 확인한다.

기준은 `docs/010-api-workspace/spec.md`와 `docs/012-api-workspace-lifecycle/spec.md`의 "테스트 범위"다.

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
from kubernetes.stream import stream

from src.core.dependencies import (
    build_k8s_secret_service,
    build_tenant_repository,
    build_workspace_repository,
)
from src.core.exception.my_exception import ErrorEnum, MyApiError
from src.core.k8s import build_k8s_api_client
from src.models.tenant_models import MAX_WORKSPACES_PER_USER
from src.models.user_models import User
from src.models.workspace_models import CRD_GROUP, CRD_VERSION, WORKSPACE_PLURAL
from src.schemas.workspace_request import CreateWorkspaceRequest
from src.services.workspace_service import WorkspaceService
from src.services.workspace_templates import NOTEBOOK_WORK_DIR
from tests.k8s.conftest import delete_tenant, new_test_name, wait_until

pytestmark = pytest.mark.usefixtures("operator_process")

# small 하나만 들어가는 CPU 한도. 개수 한도 테스트가 기본 한도(4코어)로 small 8개를 실제로 띄워 로컬 노드를 채우지
# 않게 한다. 실행까지 보는 테스트는 한 번에 하나만 띄운다.
OPERATOR_ENV_OVERRIDES = {"TENANT_QUOTA_CPU": "500m"}

# operator가 돌고 있으면 Tenant를 만든 뒤 10초 안에 Ready다(component-operator-tenant SPEC).
READY_TIMEOUT_S = 10
# 정리 중 상태를 재현하려고 붙이는 더미 finalizer. 테스트가 끝나면 뗀다.
_HOLD_FINALIZER = "k8slab.io/test-hold"
# 삭제 → CR이 사라짐(component-operator-workspace SPEC "시간 상한"): Pod 종료와 PVC 정리를 기다린다.
DELETE_TIMEOUT_S = 60
# 생성·시작 → Running(component-operator-workspace SPEC "시간 상한"). 이미지는 install.sh가 미리 받는다.
RUNNING_TIMEOUT_S = 180
# desiredState 변경 → 반영(Stopped). operator의 event handler가 깨운다.
DESIRED_STATE_TIMEOUT_S = 10
# Stopped(replicas 0 반영) 뒤 Pod가 사라질 때까지. Stopped는 Pod 종료를 기다리지 않는다.
POD_GONE_TIMEOUT_S = 60


@pytest.fixture
def service(api_sa_client: client.ApiClient) -> WorkspaceService:
    """API 서비스 계정 권한의 실제 저장소로 조립한 서비스(`dependencies.py`의 조립 함수 그대로)."""
    return WorkspaceService(
        workspaces=build_workspace_repository(api_sa_client, 5.0),
        tenants=build_tenant_repository(api_sa_client, 5.0),
        secrets=build_k8s_secret_service(api_sa_client, 5.0),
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
    detail = await service.get_workspace(owner=owner, name="nb")
    assert detail.model_dump(exclude={"token"}) == created.model_dump()
    # workspace operator가 없어 Secret이 없다. API 권한의 Secret 조회가 403 없이 404 → null로 끝난다.
    assert detail.token is None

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
# operator가 반영하므로 CPU 한도(500m)에 맞는 small 하나는 Pod가 뜨고 나머지는 quota_exceeded가 된다.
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


def _workspace(
    custom_api: client.CustomObjectsApi, user_id: str, name: str
) -> dict[str, Any]:
    return custom_api.get_namespaced_custom_object(
        CRD_GROUP, CRD_VERSION, f"user-{user_id}", WORKSPACE_PLURAL, name
    )


def _wait_phase(
    custom_api: client.CustomObjectsApi,
    user_id: str,
    name: str,
    phase: str,
    *,
    timeout_s: float,
) -> None:
    def phase_now() -> str | None:
        return (_workspace(custom_api, user_id, name).get("status") or {}).get("phase")

    assert wait_until(
        lambda: phase_now() == phase, timeout_s=timeout_s, interval_s=0.5
    ), phase_now()


def _pods(core_api: client.CoreV1Api, user_id: str, name: str) -> list[Any]:
    return core_api.list_namespaced_pod(
        f"user-{user_id}", label_selector=f"k8slab.io/workspace={name}"
    ).items


def _exec(user_id: str, pod: str, command: list[str]) -> str:
    """Pod 안에서 명령을 실행하고 출력을 돌려준다(관리자 권한, 테스트 도구).

    `stream`은 클라이언트의 요청 함수를 잠시 바꾸므로 다른 테스트와 함께 쓰는 세션 클라이언트 대신
    따로 만든 클라이언트를 쓴다.
    """
    exec_client = build_k8s_api_client()
    try:
        return stream(
            client.CoreV1Api(exec_client).connect_get_namespaced_pod_exec,
            pod,
            f"user-{user_id}",
            container="notebook",
            command=command,
            stderr=True,
            stdin=False,
            stdout=True,
            tty=False,
        )
    finally:
        exec_client.close()


# 중지·시작 한 바퀴(012 spec "테스트 범위"): 중지하면 Pod가 없어지고 PVC는 그대로이며,
# 다시 시작하면 중지 전에 노트북 디스크에 쓴 파일이 남아 있다. 중지를 반복해도 generation이 그대로다.
async def test_stop_and_start(
    service: WorkspaceService,
    custom_api: client.CustomObjectsApi,
    core_api: client.CoreV1Api,
    tenant_name: str,
) -> None:
    _wait_ready(custom_api, tenant_name)
    owner = _user(tenant_name)
    namespace = f"user-{tenant_name}"
    await service.create(owner=owner, request=_request("nb"))
    _wait_phase(custom_api, tenant_name, "nb", "Running", timeout_s=RUNNING_TIMEOUT_S)

    [pod] = _pods(core_api, tenant_name, "nb")
    path = f"{NOTEBOOK_WORK_DIR}/lifecycle.txt"
    _exec(tenant_name, pod.metadata.name, ["sh", "-c", f"echo kept > {path}"])
    pvc_uid = core_api.read_namespaced_persistent_volume_claim(
        "nb", namespace
    ).metadata.uid

    # 중지: 응답은 desired_state만 바뀌고, operator가 반영하면 Stopped·Pod 없음·PVC 그대로다.
    stopped = await service.stop_workspace(owner=owner, name="nb")
    assert stopped.desired_state == "stopped"
    _wait_phase(
        custom_api, tenant_name, "nb", "Stopped", timeout_s=DESIRED_STATE_TIMEOUT_S
    )
    assert wait_until(
        lambda: not _pods(core_api, tenant_name, "nb"), timeout_s=POD_GONE_TIMEOUT_S
    )
    pvc = core_api.read_namespaced_persistent_volume_claim("nb", namespace)
    assert pvc.metadata.uid == pvc_uid

    # 반복한 중지도 200이고 아무것도 바뀌지 않는다. 서비스는 같은 값도 쓰므로, 같은 값의 merge patch가
    # generation을 올리지 않는다는 것(component-operator-workspace 넘김 규칙)을 실제 클러스터로 확인한다.
    generation = _workspace(custom_api, tenant_name, "nb")["metadata"]["generation"]
    again = await service.stop_workspace(owner=owner, name="nb")
    assert (again.desired_state, again.status) == ("stopped", "stopped")
    assert (
        _workspace(custom_api, tenant_name, "nb")["metadata"]["generation"]
        == generation
    )

    # 시작: 다시 Running이 되고, 새 Pod에서 중지 전에 쓴 파일을 읽는다.
    started = await service.start_workspace(owner=owner, name="nb")
    assert (started.desired_state, started.status) == ("running", "stopped")
    _wait_phase(custom_api, tenant_name, "nb", "Running", timeout_s=RUNNING_TIMEOUT_S)
    [new_pod] = _pods(core_api, tenant_name, "nb")
    assert new_pod.metadata.uid != pod.metadata.uid
    assert _exec(tenant_name, new_pod.metadata.name, ["cat", path]).strip() == "kept"
    pvc = core_api.read_namespaced_persistent_volume_claim("nb", namespace)
    assert pvc.metadata.uid == pvc_uid
