"""API 서비스 계정(`k8slab-api`) 권한. 가장(impersonation)한 클라이언트로 확인한다."""

import pytest
from kubernetes import client
from kubernetes.client.exceptions import ApiException

from tests.k8s.conftest import new_test_name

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


# 하위 리소스와 Secret은 다루지 못한다. Secret RoleBinding이 아직 없는 이 기능 시점 기준이다.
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
