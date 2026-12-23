import base64
from datetime import UTC, datetime
from types import SimpleNamespace
from typing import Any, cast

import pytest
from kubernetes.client import (
    AppsV1Api,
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
    K8sQuotaService,
    K8sRejectedError,
    K8sSecretService,
    K8sService,
    K8sTransientError,
    NamespaceState,
    OwnedState,
    PodState,
    QuotaState,
    ReplicaSetState,
    is_transient_error,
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
def apps() -> FakeTypedApi:
    return FakeTypedApi()


@pytest.fixture
def networking() -> FakeTypedApi:
    return FakeTypedApi()


@pytest.fixture
def rbac() -> FakeTypedApi:
    return FakeTypedApi()


@pytest.fixture
def secrets(core: FakeTypedApi) -> K8sSecretService:
    return K8sSecretService(core=cast(CoreV1Api, core), request_timeout_s=3.0)


@pytest.fixture
def service(
    core: FakeTypedApi,
    apps: FakeTypedApi,
    networking: FakeTypedApi,
    rbac: FakeTypedApi,
    secrets: K8sSecretService,
) -> K8sService:
    return K8sService(
        core=cast(CoreV1Api, core),
        apps=cast(AppsV1Api, apps),
        networking=cast(NetworkingV1Api, networking),
        rbac=cast(RbacAuthorizationV1Api, rbac),
        secrets=secrets,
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
        (
            "PersistentVolumeClaim",
            "core",
            "patch_namespaced_persistent_volume_claim",
            "user-u1",
        ),
        ("Deployment", "apps", "patch_namespaced_deployment", "user-u1"),
        ("Service", "core", "patch_namespaced_service", "user-u1"),
        ("Secret", "core", "patch_namespaced_secret", "user-u1"),
        ("Ingress", "networking", "patch_namespaced_ingress", "user-u1"),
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
        await service.apply(_manifest("ConfigMap", "c", "user-u1"))


# Quota 컨트롤러가 세기 전의 403(`status unknown for quota`)은 곧 풀리므로 일시적이다.
async def test_quota_not_ready_is_transient(
    core: FakeTypedApi, service: K8sService
) -> None:
    core.set_result(
        "patch_namespaced_persistent_volume_claim",
        api_error(
            403,
            'persistentvolumeclaims "nb" is forbidden: status unknown for quota: user-quota',
        ),
    )
    with pytest.raises(K8sTransientError):
        await service.apply(_manifest("PersistentVolumeClaim", "nb", "user-u1"))


# Quota 초과 403은 거절이고 quota_exceeded로 가려진다. 다른 403은 아니다.
@pytest.mark.parametrize(
    ("status", "message", "expected"),
    [
        (
            403,
            'persistentvolumeclaims "nb" is forbidden: exceeded quota: user-quota',
            True,
        ),
        (403, "forbidden: User cannot patch resource", False),
        (422, "exceeded quota", False),
    ],
)
async def test_quota_exceeded_flag(
    core: FakeTypedApi,
    service: K8sService,
    status: int,
    message: str,
    expected: bool,
) -> None:
    core.set_result(
        "patch_namespaced_persistent_volume_claim", api_error(status, message)
    )
    with pytest.raises(K8sRejectedError) as info:
        await service.apply(_manifest("PersistentVolumeClaim", "nb", "user-u1"))
    assert info.value.quota_exceeded is expected


# 저장소가 올리는 원시 예외도 래퍼와 같은 기준으로 가른다(handler의 로그 수준에 쓴다).
@pytest.mark.parametrize(
    ("error", "expected"),
    [
        (K8sTransientError("x"), True),
        (MaxRetryError(None, "/api", "refused"), True),  # type: ignore[arg-type]
        (api_error(0), True),
        (api_error(409), True),
        (api_error(503), True),
        (api_error(403, "status unknown for quota: q"), True),
        (api_error(403, "forbidden"), False),
        (api_error(404), False),
        (K8sRejectedError(status=400, kind="Service", name="s", message=""), False),
        (ValueError("bug"), False),
    ],
)
def test_is_transient_error(error: BaseException, expected: bool) -> None:
    assert is_transient_error(error) is expected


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


def _meta(
    uid: str = "uid-1", owners: list[str] | None = None, **kwargs: Any
) -> V1ObjectMeta:
    return V1ObjectMeta(
        name="nb",
        uid=uid,
        owner_references=[
            V1OwnerReference(
                api_version="k8slab.io/v1alpha1", kind="Workspace", name="nb", uid=u
            )
            for u in owners or []
        ]
        or None,
        **kwargs,
    )


# 하위 리소스 조회: kind별 read 메서드로 uid와 소유자 uid들을 읽는다. 없으면(404) None.
@pytest.mark.parametrize(
    ("kind", "api_name", "method"),
    [
        ("PersistentVolumeClaim", "core", "read_namespaced_persistent_volume_claim"),
        ("Deployment", "apps", "read_namespaced_deployment"),
        ("Service", "core", "read_namespaced_service"),
        ("Secret", "core", "read_namespaced_secret"),
        ("Ingress", "networking", "read_namespaced_ingress"),
    ],
)
async def test_get_owner_uids(
    request: pytest.FixtureRequest,
    service: K8sService,
    kind: str,
    api_name: str,
    method: str,
) -> None:
    api: FakeTypedApi = request.getfixturevalue(api_name)
    api.set_result(
        method, SimpleNamespace(metadata=_meta("r-1", ["ws-1"])), api_error(404)
    )

    state = await service.get_owner_uids(kind=kind, namespace="user-u1", name="nb")
    assert state == OwnedState(uid="r-1", owner_uids=("ws-1",))
    assert api.calls[0] == (
        method,
        {"name": "nb", "namespace": "user-u1", "_request_timeout": 3.0},
    )
    assert (
        await service.get_owner_uids(kind=kind, namespace="user-u1", name="nb") is None
    )


# 조회의 그 밖의 거절은 올린다.
async def test_get_owner_uids_rejected(core: FakeTypedApi, service: K8sService) -> None:
    core.set_result("read_namespaced_service", api_error(403, "denied"))
    with pytest.raises(K8sRejectedError):
        await service.get_owner_uids(kind="Service", namespace="user-u1", name="nb")


# 삭제: Foreground 전파와 uid precondition. 404·409는 조용히 넘어간다.
@pytest.mark.parametrize(
    ("kind", "api_name", "method"),
    [
        ("PersistentVolumeClaim", "core", "delete_namespaced_persistent_volume_claim"),
        ("Deployment", "apps", "delete_namespaced_deployment"),
        ("Service", "core", "delete_namespaced_service"),
        ("Secret", "core", "delete_namespaced_secret"),
        ("Ingress", "networking", "delete_namespaced_ingress"),
    ],
)
async def test_delete(
    request: pytest.FixtureRequest,
    service: K8sService,
    kind: str,
    api_name: str,
    method: str,
) -> None:
    api: FakeTypedApi = request.getfixturevalue(api_name)
    api.set_result(method, None, api_error(404), api_error(409))

    for _ in range(3):
        await service.delete(kind=kind, namespace="user-u1", name="nb", uid="r-1")

    called, kwargs = api.calls[0]
    assert called == method
    assert kwargs["name"] == "nb"
    assert kwargs["namespace"] == "user-u1"
    assert kwargs["propagation_policy"] == "Foreground"
    assert kwargs["body"].preconditions.uid == "r-1"


# 삭제의 그 밖의 오류는 평소처럼 바꾼다.
async def test_delete_errors(core: FakeTypedApi, service: K8sService) -> None:
    core.set_result(
        "delete_namespaced_service", api_error(403, "denied"), api_error(503)
    )
    with pytest.raises(K8sRejectedError):
        await service.delete(kind="Service", namespace="user-u1", name="nb", uid="r")
    with pytest.raises(K8sTransientError):
        await service.delete(kind="Service", namespace="user-u1", name="nb", uid="r")


# Deployment replicas: 값, 생략(기본 1), 없음(None).
async def test_get_deployment_replicas(apps: FakeTypedApi, service: K8sService) -> None:
    apps.set_result(
        "read_namespaced_deployment",
        SimpleNamespace(spec=SimpleNamespace(replicas=0)),
        SimpleNamespace(spec=SimpleNamespace(replicas=None)),
        api_error(404),
    )
    args = {"namespace": "user-u1", "name": "nb"}
    assert await service.get_deployment_replicas(**args) == 0
    assert await service.get_deployment_replicas(**args) == 1
    assert await service.get_deployment_replicas(**args) is None


def _condition(type_: str, status: str, **kwargs: Any) -> SimpleNamespace:
    return SimpleNamespace(
        type=type_,
        status=status,
        reason=kwargs.get("reason"),
        message=kwargs.get("message"),
        last_transition_time=kwargs.get("since"),
    )


def _container(waiting: str | None) -> SimpleNamespace:
    state = SimpleNamespace(
        waiting=SimpleNamespace(reason=waiting) if waiting else None
    )
    return SimpleNamespace(state=state)


# Pod 관찰: 라벨 selector로 조회하고 Ready·종료 중·대기 사유·배치 실패 시각, Ready 전환 시각·생성 시각을 읽는다.
async def test_list_pods(core: FakeTypedApi, service: K8sService) -> None:
    since = datetime(2026, 12, 18, tzinfo=UTC)
    ready_at = datetime(2026, 12, 18, 0, 1, tzinfo=UTC)
    created = datetime(2026, 12, 17, 23, 59, tzinfo=UTC)
    pods = [
        SimpleNamespace(
            metadata=_meta(creation_timestamp=created),
            status=SimpleNamespace(
                conditions=[_condition("Ready", "True", since=ready_at)],
                init_container_statuses=None,
                container_statuses=[_container(None)],
            ),
        ),
        SimpleNamespace(
            metadata=_meta(deletion_timestamp=since),
            status=SimpleNamespace(
                conditions=[
                    _condition("Ready", "False", since=since),
                    _condition(
                        "PodScheduled", "False", reason="Unschedulable", since=since
                    ),
                ],
                init_container_statuses=[_container("PodInitializing")],
                container_statuses=[_container("ImagePullBackOff"), _container(None)],
            ),
        ),
        # 막 만든 Pod는 status가 비어 있을 수 있다.
        SimpleNamespace(metadata=_meta(), status=None),
    ]
    core.set_result("list_namespaced_pod", SimpleNamespace(items=pods))

    states = await service.list_pods(
        namespace="user-u1", selector={"k8slab.io/workspace": "nb"}
    )

    assert core.calls[0][1]["label_selector"] == "k8slab.io/workspace=nb"
    assert states == [
        PodState(
            terminating=False,
            ready=True,
            waiting_reasons=(),
            unschedulable_since=None,
            ready_changed_at=ready_at,
            created_at=created,
        ),
        PodState(
            terminating=True,
            ready=False,
            waiting_reasons=("PodInitializing", "ImagePullBackOff"),
            unschedulable_since=since,
            ready_changed_at=since,
        ),
        PodState(
            terminating=False, ready=False, waiting_reasons=(), unschedulable_since=None
        ),
    ]


# PodScheduled=False라도 사유가 Unschedulable이 아니면 배치 실패 시각이 없다.
async def test_list_pods_scheduling_gated(
    core: FakeTypedApi, service: K8sService
) -> None:
    pod = SimpleNamespace(
        metadata=_meta(),
        status=SimpleNamespace(
            conditions=[_condition("PodScheduled", "False", reason="SchedulingGated")],
            init_container_statuses=None,
            container_statuses=None,
        ),
    )
    core.set_result("list_namespaced_pod", SimpleNamespace(items=[pod]))
    [state] = await service.list_pods(namespace="user-u1", selector={"a": "b"})
    assert state.unschedulable_since is None


# ReplicaSet 관찰: replicas와 ReplicaFailure=True 메시지.
async def test_list_replica_sets(apps: FakeTypedApi, service: K8sService) -> None:
    items = [
        SimpleNamespace(
            spec=SimpleNamespace(replicas=1),
            status=SimpleNamespace(
                conditions=[
                    _condition(
                        "ReplicaFailure", "True", message="exceeded quota: user-quota"
                    )
                ]
            ),
        ),
        SimpleNamespace(
            spec=SimpleNamespace(replicas=0),
            status=SimpleNamespace(
                conditions=[_condition("ReplicaFailure", "False", message="x")]
            ),
        ),
        SimpleNamespace(spec=SimpleNamespace(replicas=None), status=None),
    ]
    apps.set_result("list_namespaced_replica_set", SimpleNamespace(items=items))

    states = await service.list_replica_sets(
        namespace="user-u1", selector={"k8slab.io/workspace": "nb"}
    )

    assert apps.calls[0][1]["label_selector"] == "k8slab.io/workspace=nb"
    assert states == [
        ReplicaSetState(replicas=1, failure_message="exceeded quota: user-quota"),
        ReplicaSetState(replicas=0, failure_message=None),
        ReplicaSetState(replicas=0, failure_message=None),
    ]


# --- 토큰 Secret (domain-workspace-notebook) ---

_TOKEN = "A" * 42 + "_"
_LEAK = "LEAKED-SECRET-BODY"


def _secret(
    token: str | None = _TOKEN, owners: list[str] | None = None, raw: Any = None
) -> SimpleNamespace:
    """read_namespaced_secret 결과. raw를 주면 data 값을 그대로 쓴다."""
    data: dict[str, Any] | None
    if raw is not None:
        data = {"token": raw}
    elif token is None:
        data = None
    else:
        data = {"token": base64.b64encode(token.encode()).decode()}
    return SimpleNamespace(metadata=_meta("s-1", owners or ["ws-1"]), data=data)


# 이 CR이 소유하고 형식에 맞는 토큰이면 그 값을 돌려준다.
async def test_get_secret_token(core: FakeTypedApi, secrets: K8sSecretService) -> None:
    core.set_result("read_namespaced_secret", _secret())
    token = await secrets.get_secret_token(
        namespace="user-u1", name="nb", owner_uid="ws-1"
    )
    assert token == _TOKEN
    assert core.calls[0] == (
        "read_namespaced_secret",
        {"name": "nb", "namespace": "user-u1", "_request_timeout": 3.0},
    )


# 새 토큰을 만들어야 하는 경우: 없음(404)·남의 것·값 없음·형식 틀림·base64가 아님.
@pytest.mark.parametrize(
    "result",
    [
        api_error(404),
        _secret(owners=["other"]),
        _secret(token=None),
        _secret(token="short"),
        _secret(token="A" * 43 + "\n"),
        _secret(raw="!!not-base64!!"),
        _secret(raw=base64.b64encode(b"\xff" * 32).decode()),
    ],
)
async def test_get_secret_token_none(
    core: FakeTypedApi, secrets: K8sSecretService, result: Any
) -> None:
    core.set_result("read_namespaced_secret", result)
    assert (
        await secrets.get_secret_token(namespace="user-u1", name="nb", owner_uid="ws-1")
        is None
    )


# 403·일시적 오류는 올린다(None으로 바꾸면 토큰이 바뀐다).
@pytest.mark.parametrize(
    ("error", "expected"),
    [(api_error(403, "denied"), K8sRejectedError), (api_error(503), K8sTransientError)],
)
async def test_get_secret_token_errors(
    core: FakeTypedApi,
    secrets: K8sSecretService,
    error: Exception,
    expected: type[Exception],
) -> None:
    core.set_result("read_namespaced_secret", error)
    with pytest.raises(expected):
        await secrets.get_secret_token(namespace="user-u1", name="nb", owner_uid="ws-1")


# 토큰 읽기 실패도 쿠버네티스 메시지를 싣지 않고 원래 예외를 잇지 않는다(API 500 로그에 본문이 남지 않게).
@pytest.mark.parametrize(
    ("error", "expected"),
    [
        (api_error(403, _LEAK), K8sRejectedError),
        (api_error(500, _LEAK), K8sTransientError),
    ],
)
async def test_get_secret_token_errors_hide_message(
    core: FakeTypedApi,
    secrets: K8sSecretService,
    error: Exception,
    expected: type[Exception],
) -> None:
    core.set_result("read_namespaced_secret", error)
    with pytest.raises(expected) as info:
        await secrets.get_secret_token(namespace="user-u1", name="nb", owner_uid="ws-1")
    assert _LEAK not in str(info.value)
    assert info.value.__cause__ is None
    assert info.value.__context__ is None


# operator의 K8sService는 토큰 읽기를 주입받은 K8sSecretService에 넘긴다.
async def test_k8s_service_delegates_secret_token(
    core: FakeTypedApi, service: K8sService
) -> None:
    core.set_result("read_namespaced_secret", _secret())
    token = await service.get_secret_token(
        namespace="user-u1", name="nb", owner_uid="ws-1"
    )
    assert token == _TOKEN


# Secret 요청의 에러는 쿠버네티스 메시지를 싣지 않고 원래 예외(응답 본문)를 잇지 않는다.
@pytest.mark.parametrize(
    ("error", "expected"),
    [
        (api_error(422, _LEAK), K8sRejectedError),
        (api_error(500, _LEAK), K8sTransientError),
    ],
)
async def test_secret_errors_hide_message(
    core: FakeTypedApi,
    service: K8sService,
    error: Exception,
    expected: type[Exception],
) -> None:
    core.set_result("patch_namespaced_secret", error)
    with pytest.raises(expected) as info:
        await service.apply(_manifest("Secret", "nb", "user-u1"))
    assert _LEAK not in str(info.value)
    # 원래 예외(응답 본문)가 cause에도 context에도 없다.
    assert info.value.__cause__ is None
    assert info.value.__context__ is None


# 감춰도 Quota 판정은 같다: 초과는 quota_exceeded, 준비 전은 일시적.
async def test_secret_quota_classification(
    core: FakeTypedApi, service: K8sService
) -> None:
    core.set_result(
        "patch_namespaced_secret",
        api_error(403, f'secrets "nb" is forbidden: exceeded quota: q, {_LEAK}'),
        api_error(403, f"status unknown for quota: q {_LEAK}"),
    )
    with pytest.raises(K8sRejectedError) as info:
        await service.apply(_manifest("Secret", "nb", "user-u1"))
    assert info.value.quota_exceeded is True
    assert _LEAK not in info.value.message
    with pytest.raises(K8sTransientError) as transient:
        await service.apply(_manifest("Secret", "nb", "user-u1"))
    assert _LEAK not in str(transient.value)


@pytest.fixture
def quotas(core: FakeTypedApi) -> K8sQuotaService:
    return K8sQuotaService(core=cast(CoreV1Api, core), request_timeout_s=3.0)


# Quota 읽기: 이름·네임스페이스로 `get`하고 `status.hard`·`status.used`를 수량 문자열 그대로 옮긴다.
async def test_get_quota(core: FakeTypedApi, quotas: K8sQuotaService) -> None:
    core.set_result(
        "read_namespaced_resource_quota",
        V1ResourceQuota(
            status=V1ResourceQuotaStatus(
                hard={"requests.cpu": "2", "requests.memory": "4Gi"},
                used={"requests.cpu": "500m", "requests.memory": "1Gi"},
            )
        ),
    )
    state = await quotas.get_quota(namespace="user-u1", name="user-quota")
    assert state == QuotaState(
        hard={"requests.cpu": "2", "requests.memory": "4Gi"},
        used={"requests.cpu": "500m", "requests.memory": "1Gi"},
    )
    assert core.calls == [
        (
            "read_namespaced_resource_quota",
            {"name": "user-quota", "namespace": "user-u1", "_request_timeout": 3.0},
        )
    ]


# Quota 컨트롤러가 아직 반영하지 않으면 status가 없거나 비어 있다. 빈 값으로 옮긴다(판단은 서비스).
@pytest.mark.parametrize("status", [None, V1ResourceQuotaStatus()])
async def test_get_quota_without_status(
    core: FakeTypedApi, quotas: K8sQuotaService, status: V1ResourceQuotaStatus | None
) -> None:
    core.set_result("read_namespaced_resource_quota", V1ResourceQuota(status=status))
    assert await quotas.get_quota(namespace="user-u1", name="user-quota") == QuotaState(
        hard={}, used={}
    )


async def test_get_quota_missing(core: FakeTypedApi, quotas: K8sQuotaService) -> None:
    core.set_result("read_namespaced_resource_quota", api_error(404))
    assert await quotas.get_quota(namespace="user-u1", name="user-quota") is None


# 403(RoleBinding 없음 등)은 거절, 5xx는 일시적 오류로 올린다(API에서 500, 숨기지 않는다).
@pytest.mark.parametrize(
    ("error", "expected"),
    [
        (api_error(403, "forbidden"), K8sRejectedError),
        (api_error(503), K8sTransientError),
    ],
)
async def test_get_quota_errors(
    core: FakeTypedApi,
    quotas: K8sQuotaService,
    error: Exception,
    expected: type[Exception],
) -> None:
    core.set_result("read_namespaced_resource_quota", error)
    with pytest.raises(expected):
        await quotas.get_quota(namespace="user-u1", name="user-quota")
