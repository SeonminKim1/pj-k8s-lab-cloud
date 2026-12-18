"""operator를 operator 서비스 계정 권한으로 띄워 `Workspace` 반영을 실제 클러스터에서 확인한다.

기준: `docs/011-component-operator-workspace/spec.md`(처리 흐름, 상태 계산, 삭제 흐름, 시간 상한).
시나리오는 `plan.md`의 `test_operator_workspace.py` 1~7이다. 노트북 이미지는 `deploy/k3d/install.sh`가 미리 받아 둔다.
"""

import asyncio
import re
from collections.abc import Callable
from typing import Any

import pytest
from kubernetes import client

from src.repository.workspace_repository import WorkspaceRepository
from tests.k8s.conftest import (
    KOPF_FINALIZER,
    delete_tenant,
    new_test_name,
    wait_until,
)

pytestmark = pytest.mark.usefixtures("operator_process")

# SPEC "workspace 클러스터 테스트의 operator 설정": small 하나만 들어가는 CPU 한도, 깨우기를 가려낼 만큼 긴 주기.
OPERATOR_ENV_OVERRIDES = {
    "TENANT_QUOTA_CPU": "500m",
    "OPERATOR_RECONCILE_INTERVAL_S": "20",
    "OPERATOR_RETRY_S": "0.5",
}

# SPEC "시간 상한".
RUNNING_TIMEOUT_S = 180
DESIRED_STATE_TIMEOUT_S = 10
DELETE_TIMEOUT_S = 60
QUOTA_RECOVER_TIMEOUT_S = 120
# Tenant Ready(tenant SPEC 10초)와 Failed 판정.
TENANT_TIMEOUT_S = 10
# 반영 한 번으로 정해지는 Workspace 상태(apply 없음·Tenant 확인만): operator가 처음 보고 곧바로 쓴다.
FIRST_RECONCILE_TIMEOUT_S = 10
# ReplicaSet이 Pod 생성을 Quota로 거절하고 ReplicaFailure 조건을 남길 때까지.
QUOTA_FAILED_TIMEOUT_S = 60
# 손으로 바꾼 리소스가 돌아오기까지: 주기(20초) + 반영 한 번의 여유.
RESTORE_TIMEOUT_S = 30

GROUP, VERSION, PLURAL = "k8slab.io", "v1alpha1", "workspaces"
NAME = "nb"
MANAGED_BY = ("app.kubernetes.io/managed-by", "k8slab-operator")


# --- 도우미 ---


def _tenant_phase(custom_api: client.CustomObjectsApi, name: str) -> str | None:
    tenant = custom_api.get_cluster_custom_object(GROUP, VERSION, "tenants", name)
    return (tenant.get("status") or {}).get("phase")


def _wait_tenant(custom_api: client.CustomObjectsApi, name: str, phase: str) -> None:
    assert wait_until(
        lambda: _tenant_phase(custom_api, name) == phase, timeout_s=TENANT_TIMEOUT_S
    ), _tenant_phase(custom_api, name)


def _create(
    custom_api: client.CustomObjectsApi,
    namespace: str,
    name: str = NAME,
    desired: str = "Running",
) -> dict[str, Any]:
    return custom_api.create_namespaced_custom_object(
        GROUP,
        VERSION,
        namespace,
        PLURAL,
        {
            "apiVersion": f"{GROUP}/{VERSION}",
            "kind": "Workspace",
            "metadata": {"name": name},
            "spec": {"type": "notebook", "size": "small", "desiredState": desired},
        },
    )


def _get(
    custom_api: client.CustomObjectsApi, namespace: str, name: str = NAME
) -> dict[str, Any] | None:
    try:
        return custom_api.get_namespaced_custom_object(
            GROUP, VERSION, namespace, PLURAL, name
        )
    except client.ApiException as error:
        if error.status == 404:
            return None
        raise


def _status(
    custom_api: client.CustomObjectsApi, namespace: str, name: str = NAME
) -> dict[str, Any]:
    return (_get(custom_api, namespace, name) or {}).get("status") or {}


def _wait_phase(
    custom_api: client.CustomObjectsApi,
    namespace: str,
    phase: str,
    *,
    timeout_s: float,
    name: str = NAME,
) -> None:
    assert wait_until(
        lambda: _status(custom_api, namespace, name).get("phase") == phase,
        timeout_s=timeout_s,
        interval_s=0.5,
    ), _status(custom_api, namespace, name)


def _set_desired(
    custom_api: client.CustomObjectsApi, namespace: str, desired: str
) -> None:
    custom_api.patch_namespaced_custom_object(
        GROUP, VERSION, namespace, PLURAL, NAME, {"spec": {"desiredState": desired}}
    )


def _children(
    api_client: client.ApiClient, namespace: str, name: str = NAME
) -> dict[str, Any]:
    """렌더러 리소스 셋(이름 = workspace 이름) 중 있는 것. 없는 kind는 빠진다."""
    core = client.CoreV1Api(api_client)
    apps = client.AppsV1Api(api_client)
    readers: dict[str, Callable[[], Any]] = {
        "PersistentVolumeClaim": lambda: core.read_namespaced_persistent_volume_claim(
            name, namespace
        ),
        "Deployment": lambda: apps.read_namespaced_deployment(name, namespace),
        "Service": lambda: core.read_namespaced_service(name, namespace),
        "Secret": lambda: core.read_namespaced_secret(name, namespace),
        "Ingress": lambda: client.NetworkingV1Api(api_client).read_namespaced_ingress(
            name, namespace
        ),
    }
    found: dict[str, Any] = {}
    for kind, read in readers.items():
        try:
            found[kind] = read()
        except client.ApiException as error:
            if error.status != 404:
                raise
    return found


def _pods(core_api: client.CoreV1Api, namespace: str, name: str = NAME) -> list[Any]:
    return core_api.list_namespaced_pod(
        namespace, label_selector=f"k8slab.io/workspace={name}"
    ).items


def _wait_gone_after_children(
    custom_api: client.CustomObjectsApi,
    api_client: client.ApiClient,
    namespace: str,
) -> None:
    """CR이 사라질 때까지 기다리고, 사라진 시점에 하위 리소스와 Pod가 하나도 없는지 본다."""
    assert wait_until(
        lambda: _get(custom_api, namespace) is None,
        timeout_s=DELETE_TIMEOUT_S,
        interval_s=0.5,
    ), _get(custom_api, namespace)
    assert _children(api_client, namespace) == {}
    assert _pods(client.CoreV1Api(api_client), namespace) == []


@pytest.fixture
def user_namespace(custom_api: client.CustomObjectsApi, tenant_name: str) -> str:
    """Ready인 Tenant의 유저 네임스페이스."""
    _wait_tenant(custom_api, tenant_name, "Ready")
    return f"user-{tenant_name}"


# --- 시나리오 ---


# 1. 생성 → Running. 세 리소스가 라벨·소유자와 함께 생기고, PSA restricted 네임스페이스에서 Pod가 뜬다.
def test_create_running(
    api_client: client.ApiClient,
    custom_api: client.CustomObjectsApi,
    core_api: client.CoreV1Api,
    user_namespace: str,
) -> None:
    created = _create(custom_api, user_namespace)
    _wait_phase(custom_api, user_namespace, "Running", timeout_s=RUNNING_TIMEOUT_S)

    workspace = _get(custom_api, user_namespace)
    assert workspace is not None
    status = dict(workspace["status"])
    url = status.pop("url")
    assert status == {"phase": "Running", "observedGeneration": 1}
    # 접속 URL: 불투명 호스트(이름·유저 ID 없음) + 로컬 k3d 기본 설정.
    assert re.fullmatch(r"http://w[0-9a-f]{16}\.127\.0\.0\.1\.sslip\.io:8080/", url)
    assert workspace["metadata"]["finalizers"] == [KOPF_FINALIZER]
    namespace = core_api.read_namespace(user_namespace)
    assert namespace.metadata.labels["pod-security.kubernetes.io/enforce"] == (
        "restricted"
    )
    children = _children(api_client, user_namespace)
    assert set(children) == {
        "PersistentVolumeClaim",
        "Secret",
        "Deployment",
        "Service",
        "Ingress",
    }
    for obj in children.values():
        assert obj.metadata.labels[MANAGED_BY[0]] == MANAGED_BY[1]
        assert obj.metadata.labels["k8slab.io/workspace"] == NAME
        [owner] = obj.metadata.owner_references
        assert (
            owner.kind,
            owner.uid,
            owner.controller,
            owner.block_owner_deletion,
        ) == (
            "Workspace",
            created["metadata"]["uid"],
            True,
            True,
        )
    [pod] = _pods(core_api, user_namespace)
    assert pod.status.phase == "Running"


# 2. Stopped는 깨우기로 10초 안에 반영되고(replicas 0, PVC 유지), 다시 Running으로 돌아온다.
def test_stop_and_start(
    api_client: client.ApiClient,
    custom_api: client.CustomObjectsApi,
    user_namespace: str,
) -> None:
    _create(custom_api, user_namespace)
    _wait_phase(custom_api, user_namespace, "Running", timeout_s=RUNNING_TIMEOUT_S)

    # Running을 본 직후(0.5초 안) 바꾼다. 다음 주기 반영은 약 20초 뒤라 10초 상한 안의 반영은 깨우기 덕이다.
    # 이 사이에 다른 기다림을 넣으면 깨우기를 가려내지 못한다.
    _set_desired(custom_api, user_namespace, "Stopped")
    _wait_phase(
        custom_api, user_namespace, "Stopped", timeout_s=DESIRED_STATE_TIMEOUT_S
    )
    children = _children(api_client, user_namespace)
    assert children["Deployment"].spec.replicas == 0
    assert "PersistentVolumeClaim" in children
    assert _status(custom_api, user_namespace)["observedGeneration"] == 2

    _set_desired(custom_api, user_namespace, "Running")
    _wait_phase(custom_api, user_namespace, "Running", timeout_s=RUNNING_TIMEOUT_S)
    assert _children(api_client, user_namespace)["Deployment"].spec.replicas == 1


# 3. 손으로 지운 Service와 바꾼 replicas는 다음 주기 반영에서 되돌아온다.
def test_restores_changed_resources(
    api_client: client.ApiClient,
    custom_api: client.CustomObjectsApi,
    core_api: client.CoreV1Api,
    user_namespace: str,
) -> None:
    _create(custom_api, user_namespace)
    _wait_phase(custom_api, user_namespace, "Running", timeout_s=RUNNING_TIMEOUT_S)

    # Deployment·Service 변경은 Workspace 이벤트가 아니라 깨우기가 없다. 되돌림은 주기 반영이 한다.
    core_api.delete_namespaced_service(NAME, user_namespace)
    client.AppsV1Api(api_client).patch_namespaced_deployment(
        NAME, user_namespace, {"spec": {"replicas": 0}}
    )

    def restored() -> bool:
        children = _children(api_client, user_namespace)
        return "Service" in children and children["Deployment"].spec.replicas == 1

    assert wait_until(restored, timeout_s=RESTORE_TIMEOUT_S, interval_s=0.5)


# 4. 한도를 넘는 둘째는 Failed(quota_exceeded)이고, 첫째를 지워 여유가 생기면 Running으로 회복한다.
def test_quota_exceeded_recovers(
    custom_api: client.CustomObjectsApi, user_namespace: str
) -> None:
    _create(custom_api, user_namespace, name="first")
    _wait_phase(
        custom_api,
        user_namespace,
        "Running",
        timeout_s=RUNNING_TIMEOUT_S,
        name="first",
    )
    _create(custom_api, user_namespace, name="second")
    _wait_phase(
        custom_api,
        user_namespace,
        "Failed",
        timeout_s=QUOTA_FAILED_TIMEOUT_S,
        name="second",
    )
    assert _status(custom_api, user_namespace, "second")["reason"] == "quota_exceeded"

    custom_api.delete_namespaced_custom_object(
        GROUP, VERSION, user_namespace, PLURAL, "first"
    )
    _wait_phase(
        custom_api,
        user_namespace,
        "Running",
        timeout_s=QUOTA_RECOVER_TIMEOUT_S,
        name="second",
    )
    assert "reason" not in _status(custom_api, user_namespace, "second")


# 5. API의 Foreground 삭제와 kubectl 기본(Background) 삭제 모두 하위 리소스가 지워진 뒤 CR이 사라진다.
@pytest.mark.parametrize("propagation", ["Foreground", "Background"])
def test_delete_removes_children_first(
    api_client: client.ApiClient,
    custom_api: client.CustomObjectsApi,
    tenant_name: str,
    user_namespace: str,
    propagation: str,
) -> None:
    _create(custom_api, user_namespace)
    _wait_phase(custom_api, user_namespace, "Running", timeout_s=RUNNING_TIMEOUT_S)

    if propagation == "Foreground":
        # API가 쓰는 저장소의 삭제 그대로.
        asyncio.run(WorkspaceRepository(custom_api, 5.0).delete(tenant_name, NAME))
    else:
        custom_api.delete_namespaced_custom_object(
            GROUP, VERSION, user_namespace, PLURAL, NAME
        )
    _wait_gone_after_children(custom_api, api_client, user_namespace)


# 6. 유저 네임스페이스가 아닌 곳의 CR은 tenant_not_found이고, 같은 이름의 남의 리소스는 지워도 남는다.
def test_outside_user_namespace(
    api_client: client.ApiClient,
    custom_api: client.CustomObjectsApi,
    core_api: client.CoreV1Api,
) -> None:
    namespace = f"{new_test_name()}-client"
    core_api.create_namespace({"metadata": {"name": namespace}})
    try:
        core_api.create_namespaced_service(
            namespace,
            {"metadata": {"name": NAME}, "spec": {"ports": [{"port": 80}]}},
        )
        _create(custom_api, namespace)
        _wait_phase(
            custom_api, namespace, "Failed", timeout_s=FIRST_RECONCILE_TIMEOUT_S
        )
        assert _status(custom_api, namespace) == {
            "phase": "Failed",
            "reason": "tenant_not_found",
            "observedGeneration": 1,
        }
        assert set(_children(api_client, namespace)) == {"Service"}

        custom_api.delete_namespaced_custom_object(
            GROUP, VERSION, namespace, PLURAL, NAME
        )
        assert wait_until(
            lambda: _get(custom_api, namespace) is None, timeout_s=DELETE_TIMEOUT_S
        )
        assert set(_children(api_client, namespace)) == {"Service"}
    finally:
        core_api.delete_namespace(namespace)


# 7. Tenant가 Failed(namespace_conflict)인 곳의 CR은 apply되지 않고 Pending이며, 지우면 삭제가 끝난다.
def test_tenant_not_ready(
    api_client: client.ApiClient,
    custom_api: client.CustomObjectsApi,
    core_api: client.CoreV1Api,
) -> None:
    name = new_test_name()
    namespace = f"user-{name}"
    core_api.create_namespace({"metadata": {"name": namespace}})
    try:
        custom_api.create_cluster_custom_object(
            GROUP,
            VERSION,
            "tenants",
            {
                "apiVersion": f"{GROUP}/{VERSION}",
                "kind": "Tenant",
                "metadata": {"name": name},
                "spec": {},
            },
        )
        _wait_tenant(custom_api, name, "Failed")
        tenant = custom_api.get_cluster_custom_object(GROUP, VERSION, "tenants", name)
        assert tenant["status"]["reason"] == "namespace_conflict"
        _create(custom_api, namespace)
        _wait_phase(
            custom_api, namespace, "Pending", timeout_s=FIRST_RECONCILE_TIMEOUT_S
        )
        # apply를 건너뛰었으므로 observedGeneration도 없다. URL은 계산해 쓴다.
        status = _status(custom_api, namespace)
        assert status["phase"] == "Pending"
        assert set(status) == {"phase", "url"}
        assert _children(api_client, namespace) == {}

        custom_api.delete_namespaced_custom_object(
            GROUP, VERSION, namespace, PLURAL, NAME
        )
        assert wait_until(
            lambda: _get(custom_api, namespace) is None, timeout_s=DELETE_TIMEOUT_S
        )
    finally:
        delete_tenant(custom_api, name)
        core_api.delete_namespace(namespace)
