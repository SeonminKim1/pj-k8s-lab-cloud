from datetime import UTC, datetime
from typing import Any, cast

import pytest
from kubernetes.client import (
    CoreV1Api,
    NetworkingV1Api,
    RbacAuthorizationV1Api,
    V1Namespace,
    V1NamespaceStatus,
    V1ObjectMeta,
    V1OwnerReference,
    V1ResourceQuota,
    V1ResourceQuotaStatus,
)
from urllib3.exceptions import MaxRetryError, ReadTimeoutError

from src.services.k8s_service import (
    K8sRejectedError,
    K8sService,
    K8sTransientError,
    NamespaceState,
)
from tests.k8s_fakes import api_error


class FakeTypedApi:
    """typed API(CoreV1Api 등)의 메서드를 이름으로 흉내 낸다. 받은 인자를 기록한다."""

    def __init__(self) -> None:
        self.calls: list[tuple[str, dict[str, Any]]] = []
        self.results: dict[str, list[Any]] = {}

    def set_result(self, method: str, *results: Any) -> None:
        self.results[method] = list(results)

    def __getattr__(self, method: str) -> Any:
        def call(**kwargs: Any) -> Any:
            self.calls.append((method, kwargs))
            result = self.results.get(method, [None]).pop(0)
            if isinstance(result, BaseException):
                raise result
            return result

        return call


@pytest.fixture
def core() -> FakeTypedApi:
    return FakeTypedApi()


@pytest.fixture
def networking() -> FakeTypedApi:
    return FakeTypedApi()


@pytest.fixture
def rbac() -> FakeTypedApi:
    return FakeTypedApi()


@pytest.fixture
def service(
    core: FakeTypedApi, networking: FakeTypedApi, rbac: FakeTypedApi
) -> K8sService:
    return K8sService(
        core=cast(CoreV1Api, core),
        networking=cast(NetworkingV1Api, networking),
        rbac=cast(RbacAuthorizationV1Api, rbac),
        request_timeout_s=3.0,
    )


def _manifest(kind: str, name: str, namespace: str | None = None) -> dict[str, Any]:
    metadata: dict[str, Any] = {"name": name}
    if namespace is not None:
        metadata["namespace"] = namespace
    return {"apiVersion": "v1", "kind": kind, "metadata": metadata}


# kind별로 맞는 typed API의 patch 메서드를 server-side apply 인자로 부른다.
@pytest.mark.parametrize(
    ("kind", "api_name", "method", "namespace"),
    [
        ("Namespace", "core", "patch_namespace", None),
        ("ResourceQuota", "core", "patch_namespaced_resource_quota", "user-u1"),
        ("LimitRange", "core", "patch_namespaced_limit_range", "user-u1"),
        (
            "NetworkPolicy",
            "networking",
            "patch_namespaced_network_policy",
            "user-u1",
        ),
        ("RoleBinding", "rbac", "patch_namespaced_role_binding", "user-u1"),
    ],
)
async def test_apply_uses_typed_api(
    request: pytest.FixtureRequest,
    service: K8sService,
    kind: str,
    api_name: str,
    method: str,
    namespace: str | None,
) -> None:
    api: FakeTypedApi = request.getfixturevalue(api_name)
    manifest = _manifest(kind, "obj", namespace)

    await service.apply(manifest)

    called, kwargs = api.calls[0]
    assert called == method
    expected: dict[str, Any] = {
        "name": "obj",
        "body": manifest,
        "field_manager": "k8slab-operator",
        "force": True,
        "_content_type": "application/apply-patch+yaml",
        "_request_timeout": 3.0,
    }
    if namespace is not None:
        expected["namespace"] = namespace
    assert kwargs == expected


# 모르는 kind는 코드 버그라 KeyError로 바로 드러난다.
async def test_apply_unknown_kind(service: K8sService) -> None:
    with pytest.raises(KeyError):
        await service.apply(_manifest("Secret", "s", "user-u1"))


# 에러 변환: 연결 실패·타임아웃·401·409·429·5xx는 일시적, 그 밖의 4xx는 거절.
@pytest.mark.parametrize(
    "error",
    [
        MaxRetryError(None, "/api", "connection refused"),  # type: ignore[arg-type]
        ReadTimeoutError(None, "/api", "read timed out"),  # type: ignore[arg-type]
        # status 0: 클라이언트가 SSL 오류·요청 생성 실패를 감싼 것.
        api_error(0),
        api_error(401),
        api_error(409),
        api_error(429),
        api_error(500),
        api_error(503),
    ],
)
async def test_transient_errors(
    core: FakeTypedApi, service: K8sService, error: Exception
) -> None:
    core.set_result("patch_namespace", error)
    with pytest.raises(K8sTransientError):
        await service.apply(_manifest("Namespace", "user-u1"))


@pytest.mark.parametrize("status", [400, 403, 404, 422])
async def test_rejected_errors(
    core: FakeTypedApi, service: K8sService, status: int
) -> None:
    core.set_result(
        "patch_namespaced_resource_quota", api_error(status, "denied by policy")
    )
    with pytest.raises(K8sRejectedError) as info:
        await service.apply(_manifest("ResourceQuota", "user-quota", "user-u1"))
    assert info.value.status == status
    assert info.value.kind == "ResourceQuota"
    assert info.value.name == "user-quota"
    assert info.value.message == "denied by policy"


# 네임스페이스 조회: 소유자 uid와 지워지는 중인지를 돌려준다.
async def test_get_namespace(core: FakeTypedApi, service: K8sService) -> None:
    core.set_result(
        "read_namespace",
        V1Namespace(
            metadata=V1ObjectMeta(
                name="user-u1",
                owner_references=[
                    V1OwnerReference(
                        api_version="k8slab.io/v1alpha1",
                        kind="Tenant",
                        name="u1",
                        uid="uid-1",
                    ),
                    # 다른 그룹의 같은 kind 이름, Tenant가 아닌 소유자는 이름 목록에 넣지 않는다.
                    V1OwnerReference(
                        api_version="other.io/v1", kind="Tenant", name="x", uid="uid-2"
                    ),
                    V1OwnerReference(
                        api_version="v1", kind="ConfigMap", name="y", uid="uid-3"
                    ),
                ],
            ),
            status=V1NamespaceStatus(phase="Active"),
        ),
    )

    state = await service.get_namespace("user-u1")

    assert state == NamespaceState(
        name="user-u1",
        owner_uids=("uid-1", "uid-2", "uid-3"),
        tenant_owner_names=("u1",),
        terminating=False,
    )
    assert core.calls[0] == (
        "read_namespace",
        {"name": "user-u1", "_request_timeout": 3.0},
    )


# 소유자가 없으면 빈 tuple. 삭제 시각이나 phase `Terminating`이면 지워지는 중이다.
@pytest.mark.parametrize(
    ("metadata", "phase", "terminating"),
    [
        (V1ObjectMeta(name="user-u1"), "Active", False),
        (
            V1ObjectMeta(
                name="user-u1", deletion_timestamp=datetime(2026, 12, 17, tzinfo=UTC)
            ),
            "Active",
            True,
        ),
        (V1ObjectMeta(name="user-u1"), "Terminating", True),
    ],
)
async def test_get_namespace_terminating(
    core: FakeTypedApi,
    service: K8sService,
    metadata: V1ObjectMeta,
    phase: str,
    terminating: bool,
) -> None:
    core.set_result(
        "read_namespace",
        V1Namespace(metadata=metadata, status=V1NamespaceStatus(phase=phase)),
    )
    state = await service.get_namespace("user-u1")
    assert state is not None
    assert state.owner_uids == ()
    assert state.tenant_owner_names == ()
    assert state.terminating is terminating


# 없으면 None, 그 밖의 거절은 올린다.
async def test_get_namespace_missing_and_rejected(
    core: FakeTypedApi, service: K8sService
) -> None:
    core.set_result("read_namespace", api_error(404), api_error(403))
    assert (await service.get_namespace("user-u1")) is None
    with pytest.raises(K8sRejectedError):
        await service.get_namespace("user-u1")


# Quota가 키를 세기 시작했는지: `status.used`에 키가 있어야 True.
@pytest.mark.parametrize(
    ("status", "expected"),
    [
        (None, False),
        (V1ResourceQuotaStatus(), False),
        (V1ResourceQuotaStatus(used={"requests.cpu": "0"}), False),
        (V1ResourceQuotaStatus(used={"count/workspaces.k8slab.io": "0"}), True),
    ],
)
async def test_quota_counts(
    core: FakeTypedApi,
    service: K8sService,
    status: V1ResourceQuotaStatus | None,
    expected: bool,
) -> None:
    core.set_result("read_namespaced_resource_quota", V1ResourceQuota(status=status))
    counts = await service.quota_counts(
        namespace="user-u1", name="user-quota", key="count/workspaces.k8slab.io"
    )
    assert counts is expected
    assert core.calls[0][1]["namespace"] == "user-u1"
    assert core.calls[0][1]["name"] == "user-quota"


# Quota가 없으면(404) 거절로 올린다(판단은 호출하는 쪽).
async def test_quota_counts_missing(core: FakeTypedApi, service: K8sService) -> None:
    core.set_result("read_namespaced_resource_quota", api_error(404))
    with pytest.raises(K8sRejectedError):
        await service.quota_counts(
            namespace="user-u1", name="user-quota", key="count/workspaces.k8slab.io"
        )
