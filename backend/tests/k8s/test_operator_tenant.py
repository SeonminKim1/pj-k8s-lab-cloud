"""operator를 operator 서비스 계정 권한으로 띄워 `Tenant` 반영을 실제 클러스터에서 확인한다.

기준: `docs/009-component-operator-tenant/spec.md`(처리 흐름, 유저 네임스페이스 리소스, kopf 설정).
operator는 짧은 주기(`OPERATOR_TEST_ENV`)로 돈다.
"""

from typing import Any

import pytest
from kubernetes import client

from src.models.k8s_names import OPERATOR_NAME
from tests.k8s.conftest import new_test_name, wait_until

pytestmark = pytest.mark.usefixtures("operator_process")

# SPEC: operator가 돌고 있으면 Tenant를 만든 뒤 10초 안에 Ready.
READY_TIMEOUT_S = 10
# 네임스페이스 정리(finalizer)까지 기다리는 상한.
NAMESPACE_GONE_TIMEOUT_S = 90


def _tenant(custom_api: client.CustomObjectsApi, name: str) -> dict[str, Any] | None:
    try:
        return custom_api.get_cluster_custom_object(
            "k8slab.io", "v1alpha1", "tenants", name
        )
    except client.ApiException as error:
        if error.status == 404:
            return None
        raise


def _status(custom_api: client.CustomObjectsApi, name: str) -> dict[str, Any]:
    tenant = _tenant(custom_api, name)
    return (tenant or {}).get("status") or {}


def _namespace_exists(core_api: client.CoreV1Api, name: str) -> bool:
    try:
        core_api.read_namespace(name)
    except client.ApiException as error:
        if error.status == 404:
            return False
        raise
    return True


def _wait_ready(custom_api: client.CustomObjectsApi, name: str) -> None:
    assert wait_until(
        lambda: _status(custom_api, name).get("phase") == "Ready",
        timeout_s=READY_TIMEOUT_S,
    ), _status(custom_api, name)


# 만들면 10초 안에 Ready가 되고, 일곱 리소스가 SPEC 값과 라벨·소유자로 생긴다.
def test_ready_with_resources(
    api_client: client.ApiClient,
    custom_api: client.CustomObjectsApi,
    core_api: client.CoreV1Api,
    tenant_name: str,
) -> None:
    _wait_ready(custom_api, tenant_name)
    namespace = f"user-{tenant_name}"
    tenant = _tenant(custom_api, tenant_name)
    assert tenant is not None
    assert tenant["status"] == {"phase": "Ready", "namespace": namespace}
    uid = tenant["metadata"]["uid"]

    ns = core_api.read_namespace(namespace)
    quota = core_api.read_namespaced_resource_quota("user-quota", namespace)
    count_quota = core_api.read_namespaced_resource_quota(
        "user-workspace-count", namespace
    )
    limits = core_api.read_namespaced_limit_range("user-limits", namespace)
    policy = client.NetworkingV1Api(api_client).read_namespaced_network_policy(
        "allow-ingress-and-operator", namespace
    )
    rbac = client.RbacAuthorizationV1Api(api_client)
    binding = rbac.read_namespaced_role_binding("k8slab-api-secret-reader", namespace)
    # operator 자신의 Secret 권한(domain-workspace-notebook)도 이 네임스페이스에만 둔다.
    operator_binding = rbac.read_namespaced_role_binding(
        "k8slab-operator-secret-manager", namespace
    )
    assert operator_binding.role_ref.name == "k8slab-operator-secret-manager"
    assert [(s.name, s.namespace) for s in operator_binding.subjects] == [
        ("k8slab-operator", "k8slab-system")
    ]
    # 쿼터 조회용 API 권한(api-quota). operator는 bind 없이 묶는다: Ready가 됐으면 권한 상승 검사를 통과한 것이다.
    quota_binding = rbac.read_namespaced_role_binding(
        "k8slab-api-quota-reader", namespace
    )
    assert quota_binding.role_ref.name == "k8slab-api-quota-reader"
    assert [(s.name, s.namespace) for s in quota_binding.subjects] == [
        ("k8slab-api", "k8slab-system")
    ]
    for obj in (
        ns,
        quota,
        count_quota,
        limits,
        policy,
        binding,
        operator_binding,
        quota_binding,
    ):
        assert obj.metadata.labels["app.kubernetes.io/managed-by"] == "k8slab-operator"
        assert obj.metadata.labels["k8slab.io/tenant"] == tenant_name
        [owner] = obj.metadata.owner_references
        assert (owner.kind, owner.uid, owner.controller) == ("Tenant", uid, True)
    assert quota.spec.hard == {
        "requests.cpu": "2",
        "limits.cpu": "2",
        "requests.memory": "4Gi",
        "limits.memory": "4Gi",
        "requests.storage": "100Gi",
        "persistentvolumeclaims": "10",
    }
    # workspace 개수는 개수만 세는 Quota에 따로 둔다(design-notes 13.1).
    assert count_quota.spec.hard == {"count/workspaces.k8slab.io": "10"}
    assert "count/workspaces.k8slab.io" in count_quota.status.used
    assert binding.subjects[0].name == "k8slab-api"


# kopf 설정 결과: kopf 기본 annotations가 없고, status에는 스키마 필드만, default 네임스페이스에 이벤트가 없다.
def test_kopf_settings(
    custom_api: client.CustomObjectsApi, core_api: client.CoreV1Api, tenant_name: str
) -> None:
    _wait_ready(custom_api, tenant_name)
    tenant = _tenant(custom_api, tenant_name)
    assert tenant is not None
    annotations = tenant["metadata"].get("annotations") or {}
    assert not [key for key in annotations if key.startswith("kopf.zalando.org/")]
    assert set(tenant["status"]) <= {"phase", "namespace", "reason"}
    assert tenant["metadata"]["finalizers"] == ["kopf.zalando.org/KopfFinalizerMarker"]
    events = core_api.list_namespaced_event(
        "default", field_selector=f"involvedObject.name={tenant_name}"
    )
    assert events.items == []


# 손으로 바꾸거나 지운 리소스는 다음 반영에서 operator 값으로 돌아온다.
def test_restores_changed_resources(
    custom_api: client.CustomObjectsApi, core_api: client.CoreV1Api, tenant_name: str
) -> None:
    _wait_ready(custom_api, tenant_name)
    namespace = f"user-{tenant_name}"
    core_api.patch_namespaced_resource_quota(
        "user-quota", namespace, {"spec": {"hard": {"requests.cpu": "9"}}}
    )
    core_api.delete_namespaced_limit_range("user-limits", namespace)

    def restored() -> bool:
        quota = core_api.read_namespaced_resource_quota("user-quota", namespace)
        limits = core_api.list_namespaced_limit_range(namespace).items
        return quota.spec.hard["requests.cpu"] == "2" and len(limits) == 1

    assert wait_until(restored, timeout_s=15)


# 옛 버전 operator가 실행 Quota에 넣었던 개수 키는 다음 반영에서 빠진다(같은 field manager의
# server-side apply가 더는 보내지 않는 필드를 지운다). 그동안 개수 Quota는 계속 센다.
def test_legacy_count_key_removed(
    custom_api: client.CustomObjectsApi,
    core_api: client.CoreV1Api,
    tenant_name: str,
) -> None:
    _wait_ready(custom_api, tenant_name)
    namespace = f"user-{tenant_name}"
    # 옛 operator처럼 같은 field manager로, 지금 값에 개수 키를 더한 실행 Quota 전체를 apply한다.
    # (같은 manager의 apply는 보낸 것이 전체 의도라, 일부만 보내면 나머지 키가 지워진다.)
    current = core_api.read_namespaced_resource_quota("user-quota", namespace)
    legacy_hard = dict(current.spec.hard) | {"count/workspaces.k8slab.io": "10"}
    core_api.patch_namespaced_resource_quota(
        "user-quota",
        namespace,
        {
            "apiVersion": "v1",
            "kind": "ResourceQuota",
            "metadata": {"name": "user-quota", "namespace": namespace},
            "spec": {"hard": legacy_hard},
        },
        field_manager=OPERATOR_NAME,
        force=True,
        _content_type="application/apply-patch+yaml",
    )
    hard = core_api.read_namespaced_resource_quota("user-quota", namespace).spec.hard
    assert "count/workspaces.k8slab.io" in hard

    def migrated() -> bool:
        quota = core_api.read_namespaced_resource_quota("user-quota", namespace)
        return "count/workspaces.k8slab.io" not in quota.spec.hard

    assert wait_until(migrated, timeout_s=15)
    count_quota = core_api.read_namespaced_resource_quota(
        "user-workspace-count", namespace
    )
    assert count_quota.spec.hard == {"count/workspaces.k8slab.io": "10"}


# 네임스페이스를 지우면 그동안 Pending이고, 지워진 뒤 다시 만들어 Ready가 된다.
def test_namespace_deleted_recovers(
    custom_api: client.CustomObjectsApi, core_api: client.CoreV1Api, tenant_name: str
) -> None:
    _wait_ready(custom_api, tenant_name)
    namespace = f"user-{tenant_name}"
    old_uid = core_api.read_namespace(namespace).metadata.uid
    core_api.delete_namespace(namespace)

    assert wait_until(
        lambda: _status(custom_api, tenant_name).get("phase") == "Pending", timeout_s=10
    )

    def recreated_ready() -> bool:
        if _status(custom_api, tenant_name).get("phase") != "Ready":
            return False
        try:
            return core_api.read_namespace(namespace).metadata.uid != old_uid
        except client.ApiException:
            return False

    assert wait_until(
        recreated_ready, timeout_s=NAMESPACE_GONE_TIMEOUT_S, interval_s=0.5
    )


# 같은 이름의 남의 네임스페이스가 있으면 Failed(namespace_conflict)이고, 그 네임스페이스는 바꾸지 않는다.
def test_namespace_conflict(
    custom_api: client.CustomObjectsApi, core_api: client.CoreV1Api
) -> None:
    name = new_test_name()
    namespace = f"user-{name}"
    core_api.create_namespace({"metadata": {"name": namespace}})
    try:
        custom_api.create_cluster_custom_object(
            "k8slab.io",
            "v1alpha1",
            "tenants",
            {
                "apiVersion": "k8slab.io/v1alpha1",
                "kind": "Tenant",
                "metadata": {"name": name},
                "spec": {},
            },
        )
        assert wait_until(
            lambda: _status(custom_api, name).get("phase") == "Failed",
            timeout_s=READY_TIMEOUT_S,
        )
        assert _status(custom_api, name) == {
            "phase": "Failed",
            "namespace": namespace,
            "reason": "namespace_conflict",
        }
        ns = core_api.read_namespace(namespace)
        assert "app.kubernetes.io/managed-by" not in (ns.metadata.labels or {})
        assert not ns.metadata.owner_references
        assert core_api.list_namespaced_resource_quota(namespace).items == []
    finally:
        try:
            custom_api.delete_cluster_custom_object(
                "k8slab.io", "v1alpha1", "tenants", name
            )
        except client.ApiException as error:
            if error.status != 404:
                raise
        core_api.delete_namespace(namespace)


# operator가 돌 때 Tenant 삭제는 바로 끝나고(finalizer 해제), 네임스페이스도 함께 지워진다.
def test_delete_tenant(
    custom_api: client.CustomObjectsApi, core_api: client.CoreV1Api, tenant_name: str
) -> None:
    _wait_ready(custom_api, tenant_name)
    custom_api.delete_cluster_custom_object(
        "k8slab.io", "v1alpha1", "tenants", tenant_name
    )
    assert wait_until(lambda: _tenant(custom_api, tenant_name) is None, timeout_s=10)
    assert wait_until(
        lambda: not _namespace_exists(core_api, f"user-{tenant_name}"),
        timeout_s=NAMESPACE_GONE_TIMEOUT_S,
        interval_s=0.5,
    )
