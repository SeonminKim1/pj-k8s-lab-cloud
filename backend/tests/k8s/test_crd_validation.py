"""CRD 스키마를 API 서버가 실제로 지키는지. 저장소를 거치지 않고 원시 요청으로 확인한다."""

from typing import Any

import pytest
from kubernetes import client
from kubernetes.client.exceptions import ApiException

from tests.k8s.conftest import new_test_name

GROUP, VERSION = "k8slab.io", "v1alpha1"


def _body(name: str, spec: Any) -> dict[str, Any]:
    body: dict[str, Any] = {
        "apiVersion": f"{GROUP}/{VERSION}",
        "kind": "Workspace",
        "metadata": {"name": name},
    }
    if spec is not None:
        body["spec"] = spec
    return body


def _create(
    api: client.CustomObjectsApi, namespace: str, body: dict[str, Any]
) -> dict[str, Any]:
    return api.create_namespaced_custom_object(
        GROUP, VERSION, namespace, "workspaces", body, field_validation="Strict"
    )


# 올바른 spec은 만들어지고, desiredState가 없으면 Running이다.
def test_valid_with_default(
    custom_api: client.CustomObjectsApi, namespace: str
) -> None:
    obj = _create(
        custom_api, namespace, _body("nb", {"type": "notebook", "size": "small"})
    )
    assert obj["spec"]["desiredState"] == "Running"


# 잘못된 spec·이름은 API 서버가 거절한다(422, 모르는 필드는 Strict 400).
@pytest.mark.parametrize(
    ("name", "spec", "status"),
    [
        ("nb", None, 422),  # spec 없음
        ("nb", {"size": "small"}, 422),  # type 없음
        ("nb", {"type": "notebook"}, 422),  # size 없음
        ("nb", {"type": "web", "size": "small"}, 422),
        ("nb", {"type": "notebook", "size": "xlarge"}, 422),
        ("nb", {"type": "notebook", "size": "small", "desiredState": "running"}, 422),
        ("a" * 31, {"type": "notebook", "size": "small"}, 422),
        ("Nb", {"type": "notebook", "size": "small"}, 422),
        ("1nb", {"type": "notebook", "size": "small"}, 422),
        ("nb", {"type": "notebook", "size": "small", "bogus": 1}, 400),
    ],
)
def test_rejects_invalid(
    custom_api: client.CustomObjectsApi,
    namespace: str,
    name: str,
    spec: Any,
    status: int,
) -> None:
    with pytest.raises(ApiException) as exc_info:
        _create(custom_api, namespace, _body(name, spec))
    assert exc_info.value.status == status


# size는 만든 뒤 바꿀 수 없다. type은 값이 하나뿐이라 클러스터에서 바꿔 볼 수 없고,
# 같은 규칙(`self == oldSelf`)이 붙어 있는 것을 `tests/test_crd_schema.py`가 확인한다.
def test_size_immutable(custom_api: client.CustomObjectsApi, namespace: str) -> None:
    _create(custom_api, namespace, _body("nb", {"type": "notebook", "size": "small"}))
    with pytest.raises(ApiException) as exc_info:
        custom_api.patch_namespaced_custom_object(
            GROUP, VERSION, namespace, "workspaces", "nb", {"spec": {"size": "large"}}
        )
    assert exc_info.value.status == 422


# status는 서브리소스라 바꿔도 generation이 오르지 않는다(spec 변경은 오른다).
def test_status_does_not_bump_generation(
    custom_api: client.CustomObjectsApi, namespace: str
) -> None:
    created = _create(
        custom_api, namespace, _body("nb", {"type": "notebook", "size": "small"})
    )

    updated = custom_api.patch_namespaced_custom_object_status(
        GROUP, VERSION, namespace, "workspaces", "nb", {"status": {"phase": "Pending"}}
    )
    assert updated["status"]["phase"] == "Pending"
    assert updated["metadata"]["generation"] == created["metadata"]["generation"]

    changed = custom_api.patch_namespaced_custom_object(
        GROUP,
        VERSION,
        namespace,
        "workspaces",
        "nb",
        {"spec": {"desiredState": "Stopped"}},
    )
    assert changed["metadata"]["generation"] == created["metadata"]["generation"] + 1


# Tenant 이름은 유저 ID 형식이어야 한다(쿠버네티스 이름 규칙은 통과하는 값으로 확인).
@pytest.mark.parametrize("name", ["a.b", "t" * 59])
def test_tenant_rejects_invalid_name(
    custom_api: client.CustomObjectsApi, name: str
) -> None:
    body = {
        "apiVersion": f"{GROUP}/{VERSION}",
        "kind": "Tenant",
        "metadata": {"name": name},
        "spec": {},
    }
    with pytest.raises(ApiException) as exc_info:
        custom_api.create_cluster_custom_object(GROUP, VERSION, "tenants", body)
    assert exc_info.value.status == 422


# 유저 ID 형식의 Tenant는 만들어진다.
def test_tenant_valid(custom_api: client.CustomObjectsApi) -> None:
    name = new_test_name()
    body = {
        "apiVersion": f"{GROUP}/{VERSION}",
        "kind": "Tenant",
        "metadata": {"name": name},
        "spec": {},
    }
    custom_api.create_cluster_custom_object(GROUP, VERSION, "tenants", body)
    custom_api.delete_cluster_custom_object(GROUP, VERSION, "tenants", name)
