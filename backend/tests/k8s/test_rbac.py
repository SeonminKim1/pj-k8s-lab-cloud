"""API·operator 서비스 계정 권한. 가장(impersonation)한 클라이언트로 확인한다."""

import copy
from datetime import UTC, datetime

import pytest
from kubernetes import client
from kubernetes.client.exceptions import ApiException

from src.core.operator_settings import load_operator_settings
from src.models.tenant_models import Tenant
from src.services.tenant_manifests import (
    API_QUOTA_READER_NAME,
    API_SECRET_READER_NAME,
    OPERATOR_SECRET_MANAGER_NAME,
    build_tenant_manifests,
)
from tests.k8s.conftest import new_test_name, wait_until

GROUP, VERSION = "k8slab.io", "v1alpha1"
_SPEC = {"type": "notebook", "size": "small"}


@pytest.fixture
def sa_custom(api_sa_client: client.ApiClient) -> client.CustomObjectsApi:
    return client.CustomObjectsApi(api_sa_client)


# 권한 표의 허용 동작: workspaces 생성·조회·목록·patch·삭제.
def test_workspace_allowed(sa_custom: client.CustomObjectsApi, namespace: str) -> None:
    body = {
        "apiVersion": f"{GROUP}/{VERSION}",
        "kind": "Workspace",
        "metadata": {"name": "nb"},
        "spec": _SPEC,
    }
    sa_custom.create_namespaced_custom_object(
        GROUP, VERSION, namespace, "workspaces", body
    )
    sa_custom.get_namespaced_custom_object(
        GROUP, VERSION, namespace, "workspaces", "nb"
    )
    items = sa_custom.list_namespaced_custom_object(
        GROUP, VERSION, namespace, "workspaces"
    )
    assert [i["metadata"]["name"] for i in items["items"]] == ["nb"]
    sa_custom.patch_namespaced_custom_object(
        GROUP,
        VERSION,
        namespace,
        "workspaces",
        "nb",
        {"spec": {"desiredState": "Stopped"}},
    )
    sa_custom.delete_namespaced_custom_object(
        GROUP, VERSION, namespace, "workspaces", "nb"
    )


# 권한 표의 허용 동작: tenants 생성·조회.
def test_tenant_allowed(
    sa_custom: client.CustomObjectsApi, custom_api: client.CustomObjectsApi
) -> None:
    name = new_test_name()
    body = {
        "apiVersion": f"{GROUP}/{VERSION}",
        "kind": "Tenant",
        "metadata": {"name": name},
        "spec": {},
    }
    sa_custom.create_cluster_custom_object(GROUP, VERSION, "tenants", body)
    try:
        sa_custom.get_cluster_custom_object(GROUP, VERSION, "tenants", name)
    finally:
        # API 계정에는 Tenant 삭제 권한이 없어 관리자로 지운다.
        custom_api.delete_cluster_custom_object(GROUP, VERSION, "tenants", name)


# status는 operator만 쓴다: API 계정의 status 변경은 403.
def test_status_denied(
    sa_custom: client.CustomObjectsApi,
    custom_api: client.CustomObjectsApi,
    namespace: str,
) -> None:
    body = {
        "apiVersion": f"{GROUP}/{VERSION}",
        "kind": "Workspace",
        "metadata": {"name": "nb"},
        "spec": _SPEC,
    }
    custom_api.create_namespaced_custom_object(
        GROUP, VERSION, namespace, "workspaces", body
    )
    with pytest.raises(ApiException) as exc_info:
        sa_custom.patch_namespaced_custom_object_status(
            GROUP,
            VERSION,
            namespace,
            "workspaces",
            "nb",
            {"status": {"phase": "Running"}},
        )
    assert exc_info.value.status == 403


# 하위 리소스는 다루지 못한다. operator가 RoleBinding을 만들지 않은 네임스페이스에서는 Secret도 읽지 못한다.
def test_pod_and_secret_denied(api_sa_client: client.ApiClient, namespace: str) -> None:
    core = client.CoreV1Api(api_sa_client)
    pod = {
        "metadata": {"name": "p"},
        "spec": {"containers": [{"name": "c", "image": "busybox:1.36"}]},
    }
    for call in (
        lambda: core.create_namespaced_pod(namespace, pod),
        lambda: core.read_namespaced_secret("any", namespace),
        lambda: core.list_namespaced_secret(namespace),
    ):
        with pytest.raises(ApiException) as exc_info:
            call()
        assert exc_info.value.status == 403


# 실제 호출이 번거로운 동작은 SelfSubjectAccessReview로 허용 여부만 본다.
@pytest.mark.parametrize(
    ("verb", "group", "resource", "subresource"),
    [
        ("watch", GROUP, "workspaces", ""),
        ("update", GROUP, "workspaces", ""),
        ("delete", GROUP, "tenants", ""),
        ("patch", GROUP, "tenants", "status"),
        ("create", "apps", "deployments", ""),
        ("create", "", "services", ""),
        ("create", "", "persistentvolumeclaims", ""),
    ],
)
def test_access_review_denied(
    api_sa_client: client.ApiClient,
    namespace: str,
    verb: str,
    group: str,
    resource: str,
    subresource: str,
) -> None:
    review = client.AuthorizationV1Api(api_sa_client).create_self_subject_access_review(
        {
            "spec": {
                "resourceAttributes": {
                    "namespace": namespace,
                    "verb": verb,
                    "group": group,
                    "resource": resource,
                    "subresource": subresource,
                }
            }
        }
    )
    assert review.status.allowed is False


def _role_binding(user_id: str, name: str) -> dict:
    """operator가 만드는 RoleBinding(`build_tenant_manifests`) 중 이름이 name인 것. 소유 Tenant가 없어
    ownerReferences는 뺀다(남겨 두면 가비지 컬렉터가 없는 소유자를 보고 지운다)."""
    tenant = Tenant(name=user_id, uid="unused", created_at=datetime.now(UTC))
    manifests = build_tenant_manifests(tenant, load_operator_settings())
    [binding] = [
        m
        for m in manifests.namespaced
        if m["kind"] == "RoleBinding" and m["metadata"]["name"] == name
    ]
    binding = copy.deepcopy(binding)
    del binding["metadata"]["ownerReferences"]
    return binding


def _api_secret_reader(user_id: str) -> dict:
    """API 계정에 Secret `get`을 주는 RoleBinding."""
    return _role_binding(user_id, API_SECRET_READER_NAME)


# operator가 만든 RoleBinding이 있는 네임스페이스에서만 API 계정이 Secret을 `get`한다(`list`는 안 된다).
def test_secret_get_with_rolebinding(
    api_client: client.ApiClient,
    api_sa_client: client.ApiClient,
    core_api: client.CoreV1Api,
    user_id: str,
    namespace: str,
) -> None:
    binding = _api_secret_reader(user_id)
    client.RbacAuthorizationV1Api(api_client).create_namespaced_role_binding(
        namespace, binding
    )
    core_api.create_namespaced_secret(
        namespace, {"metadata": {"name": "token"}, "stringData": {"token": "x"}}
    )
    sa_core = client.CoreV1Api(api_sa_client)

    def can_get() -> bool:
        try:
            sa_core.read_namespaced_secret("token", namespace)
        except ApiException as error:
            if error.status == 403:
                return False
            raise
        return True

    # RBAC 반영은 보통 즉시지만 캐시 지연을 짧게 허용한다.
    assert wait_until(can_get, timeout_s=5)
    with pytest.raises(ApiException) as exc_info:
        sa_core.list_namespaced_secret(namespace)
    assert exc_info.value.status == 403
    # RoleBinding이 없는 다른 네임스페이스는 그대로 거절된다.
    with pytest.raises(ApiException) as exc_info:
        sa_core.read_namespaced_secret("token", "kube-system")
    assert exc_info.value.status == 403


# operator 계정은 쓰는 것만 갖는다: Pod·Workspace를 만들거나 Secret을 읽지 못한다.
def test_operator_pod_secret_workspace_denied(
    operator_sa_client: client.ApiClient, namespace: str
) -> None:
    core = client.CoreV1Api(operator_sa_client)
    custom = client.CustomObjectsApi(operator_sa_client)
    pod = {
        "metadata": {"name": "p"},
        "spec": {"containers": [{"name": "c", "image": "busybox:1.36"}]},
    }
    workspace = {
        "apiVersion": f"{GROUP}/{VERSION}",
        "kind": "Workspace",
        "metadata": {"name": "nb"},
        "spec": _SPEC,
    }
    for call in (
        lambda: core.create_namespaced_pod(namespace, pod),
        lambda: core.read_namespaced_secret("any", namespace),
        lambda: custom.create_namespaced_custom_object(
            GROUP, VERSION, namespace, "workspaces", workspace
        ),
    ):
        with pytest.raises(ApiException) as exc_info:
            call()
        assert exc_info.value.status == 403


# operator 계정: 권한 표에 없는 것은 허용되지 않는다. 네임스페이스·CR 지우기, 다른 ClusterRole bind, Tenant 만들기,
# Pod 직접 쓰기, 하위 리소스의 update(server-side apply는 patch만 쓴다).
# Deployment·PVC·Service의 create·patch·delete는 component-operator-workspace가 더했다.
@pytest.mark.parametrize(
    ("verb", "group", "resource", "name"),
    [
        ("delete", "", "namespaces", ""),
        ("delete", GROUP, "tenants", ""),
        ("create", GROUP, "tenants", ""),
        ("update", GROUP, "tenants", ""),
        ("bind", "rbac.authorization.k8s.io", "clusterroles", "cluster-admin"),
        ("create", "rbac.authorization.k8s.io", "clusterrolebindings", ""),
        ("delete", GROUP, "workspaces", ""),
        ("update", GROUP, "workspaces", ""),
        ("delete", "", "pods", ""),
        ("update", "apps", "deployments", ""),
        ("delete", "apps", "replicasets", ""),
        ("list", "", "secrets", ""),
    ],
)
def test_operator_access_review_denied(
    operator_sa_client: client.ApiClient,
    namespace: str,
    verb: str,
    group: str,
    resource: str,
    name: str,
) -> None:
    review = client.AuthorizationV1Api(
        operator_sa_client
    ).create_self_subject_access_review(
        {
            "spec": {
                "resourceAttributes": {
                    "namespace": namespace,
                    "verb": verb,
                    "group": group,
                    "resource": resource,
                    "name": name,
                }
            }
        }
    )
    assert review.status.allowed is False


def _allowed(
    api_client: client.ApiClient,
    *,
    namespace: str,
    verb: str,
    group: str,
    resource: str,
    name: str = "",
) -> bool:
    """가장한 계정에게 이 동작이 허용되는지(SelfSubjectAccessReview)."""
    review = client.AuthorizationV1Api(api_client).create_self_subject_access_review(
        {
            "spec": {
                "resourceAttributes": {
                    "namespace": namespace,
                    "verb": verb,
                    "group": group,
                    "resource": resource,
                    "name": name,
                }
            }
        }
    )
    return review.status.allowed


# RoleBinding이 있어도 API 계정은 Secret `get`만 갖는다(누가 ClusterRole에 동사를 더하면 잡는다).
def test_api_secret_only_get(
    api_client: client.ApiClient,
    api_sa_client: client.ApiClient,
    user_id: str,
    namespace: str,
) -> None:
    client.RbacAuthorizationV1Api(api_client).create_namespaced_role_binding(
        namespace, _api_secret_reader(user_id)
    )
    assert wait_until(
        lambda: _allowed(
            api_sa_client,
            namespace=namespace,
            verb="get",
            group="",
            resource="secrets",
        ),
        timeout_s=5,
    )
    for verb in ("list", "watch", "create", "update", "patch", "delete"):
        assert not _allowed(
            api_sa_client, namespace=namespace, verb=verb, group="", resource="secrets"
        ), verb


# 쿼터 조회(api-quota): operator가 만든 RoleBinding이 있는 유저 네임스페이스에서만 API 계정이 Quota를 `get`한다.
# `list`·`watch`·쓰기는 그 네임스페이스에서도 거절되고, RoleBinding이 없는 다른 유저·시스템 네임스페이스는 `get`도
# 거절된다. RoleBinding 전에는 객체가 없어도 404가 아니라 403이다(SPEC "Tenant를 먼저 읽는 이유").
def test_api_quota_only_get_with_rolebinding(
    api_client: client.ApiClient,
    api_sa_client: client.ApiClient,
    core_api: client.CoreV1Api,
    user_id: str,
    namespace: str,
) -> None:
    sa_core = client.CoreV1Api(api_sa_client)
    with pytest.raises(ApiException) as exc_info:
        sa_core.read_namespaced_resource_quota("user-quota", namespace)
    assert exc_info.value.status == 403

    core_api.create_namespaced_resource_quota(
        namespace, {"metadata": {"name": "user-quota"}, "spec": {"hard": {"pods": "1"}}}
    )
    client.RbacAuthorizationV1Api(api_client).create_namespaced_role_binding(
        namespace, _role_binding(user_id, API_QUOTA_READER_NAME)
    )

    def can_get() -> bool:
        try:
            sa_core.read_namespaced_resource_quota("user-quota", namespace)
        except ApiException as error:
            if error.status == 403:
                return False
            raise
        return True

    # RBAC 반영은 보통 즉시지만 캐시 지연을 짧게 허용한다.
    assert wait_until(can_get, timeout_s=5)
    for verb in ("list", "watch", "create", "update", "patch", "delete"):
        assert not _allowed(
            api_sa_client,
            namespace=namespace,
            verb=verb,
            group="",
            resource="resourcequotas",
        ), verb
    for other in (f"user-{new_test_name()}", "kube-system"):
        assert not _allowed(
            api_sa_client,
            namespace=other,
            verb="get",
            group="",
            resource="resourcequotas",
        ), other


# operator 계정의 Secret 권한은 operator가 만든 RoleBinding이 있는 유저 네임스페이스에서만이다
# (domain-workspace-notebook). 토큰 Secret을 만들고 읽고 고치고 지울 수 있고, 목록·watch는 없다.
# 시스템 네임스페이스(kube-system)는 그대로 거절된다.
def test_operator_secret_manager(
    api_client: client.ApiClient,
    operator_sa_client: client.ApiClient,
    user_id: str,
    namespace: str,
) -> None:
    client.RbacAuthorizationV1Api(api_client).create_namespaced_role_binding(
        namespace, _role_binding(user_id, OPERATOR_SECRET_MANAGER_NAME)
    )
    assert wait_until(
        lambda: _allowed(
            operator_sa_client,
            namespace=namespace,
            verb="get",
            group="",
            resource="secrets",
        ),
        timeout_s=5,
    )
    core = client.CoreV1Api(operator_sa_client)
    core.create_namespaced_secret(
        namespace, {"metadata": {"name": "nb"}, "stringData": {"token": "x"}}
    )
    core.read_namespaced_secret("nb", namespace)
    core.patch_namespaced_secret("nb", namespace, {"stringData": {"token": "y"}})
    core.delete_namespaced_secret("nb", namespace)
    for verb in ("list", "watch"):
        assert not _allowed(
            operator_sa_client,
            namespace=namespace,
            verb=verb,
            group="",
            resource="secrets",
        ), verb
    for verb in ("get", "create", "patch", "delete"):
        assert not _allowed(
            operator_sa_client,
            namespace="kube-system",
            verb=verb,
            group="",
            resource="secrets",
        ), verb


# operator 계정은 접속 Ingress를 다룬다(클러스터 전체, 다른 하위 리소스와 같다).
@pytest.mark.parametrize("verb", ["get", "create", "patch", "delete"])
def test_operator_ingress_allowed(
    operator_sa_client: client.ApiClient, namespace: str, verb: str
) -> None:
    assert _allowed(
        operator_sa_client,
        namespace=namespace,
        verb=verb,
        group="networking.k8s.io",
        resource="ingresses",
    )


# 대조군: operator 계정은 Secret용 ClusterRole 둘만 bind할 수 있다(cluster-admin bind 거절과 짝).
# 가장이나 ClusterRoleBinding이 잘못되면 거절 테스트만으로는 드러나지 않아 허용 쪽도 본다.
@pytest.mark.parametrize("name", [API_SECRET_READER_NAME, OPERATOR_SECRET_MANAGER_NAME])
def test_operator_can_bind_only_secret_roles(
    operator_sa_client: client.ApiClient, namespace: str, name: str
) -> None:
    assert _allowed(
        operator_sa_client,
        namespace=namespace,
        verb="bind",
        group="rbac.authorization.k8s.io",
        resource="clusterroles",
        name=name,
    )
