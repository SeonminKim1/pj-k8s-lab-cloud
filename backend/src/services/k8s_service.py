"""하위 리소스(네임스페이스 안 리소스 등) 래퍼. CR은 저장소에서 다룬다.

- `K8sService`: 조회·apply·삭제. operator만 쓴다.
- `K8sSecretService`: 노트북 토큰 Secret 읽기만. operator(`K8sService`를 거쳐)와 API(상세)가 쓴다.
- `K8sQuotaService`: ResourceQuota 읽기만. API(쿼터 조회)가 쓴다. operator의 `K8sService.quota_counts`와 같은 요청이지만
  합치지 않는다: `K8sService`는 쓰기 메서드가 있어 API에 주지 않는다.
  에러 변환·Secret 메시지 지우기를 한 파일에 모으려고 같은 모듈에 둔다(클래스 하나 규칙의 예외).

쿠버네티스 에러를 두 가지로 바꾸는 곳은 여기뿐이다(상태 코드 분류도 여기 하나에 둔다).
- `K8sTransientError`: 연결 실패·타임아웃·401·409·429·5xx, Quota 준비 전 403. 같은 요청을 다시 하면 될 수 있다.
- `K8sRejectedError`: 그 밖의 4xx. 다시 해도 같다(권한 설정 오류, 코드 버그, 대상 없음, Quota 초과).
"""

import base64
import binascii
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from kubernetes.client import (
    AppsV1Api,
    CoreV1Api,
    NetworkingV1Api,
    RbacAuthorizationV1Api,
    V1DeleteOptions,
    V1Preconditions,
)
from kubernetes.client.exceptions import ApiException
from urllib3.exceptions import HTTPError

from src.models.k8s_names import OPERATOR_NAME
from src.models.tenant_models import TENANT_KIND
from src.models.workspace_models import CRD_GROUP
from src.repository.k8s_common import (
    QUOTA_EXCEEDED_MESSAGE,
    QUOTA_NOT_READY_MESSAGE,
    call_k8s,
    error_message,
)
from src.services.workspace_access import TOKEN_SECRET_KEY, is_token

APPLY_CONTENT_TYPE = "application/apply-patch+yaml"
# 요청 본문에 비밀이 들어 있는 kind. 이 kind의 에러는 쿠버네티스 메시지를 싣지 않고 원래 예외를 잇지 않는다
# (메시지·응답 본문에 요청 일부가 실릴 수 있다, docs/013-domain-workspace-notebook/spec.md "로그").
_SENSITIVE_KINDS = frozenset({"Secret"})
# 같은 요청을 다시 하면 될 수 있는 상태 코드. 401은 개발 kubeconfig 토큰 만료 등 연결 설정 문제다.
_TRANSIENT_STATUSES = frozenset({401, 409, 429})


def _is_transient_status(status: int, message: str) -> bool:
    """상태 코드(와 403 메시지)가 일시적 오류인지. 0은 클라이언트가 감싼 SSL·요청 생성 실패다."""
    if status in _TRANSIENT_STATUSES or status >= 500 or status < 400:
        return True
    # Quota 컨트롤러가 새 리소스를 세기 전(`domain-workspace-crd` 실측). 곧 풀린다.
    return status == 403 and QUOTA_NOT_READY_MESSAGE in message


def is_transient_error(error: BaseException) -> bool:
    """다시 하면 될 수 있는 오류인지. 저장소가 그대로 올리는 원시 예외도 같은 기준으로 가른다."""
    if isinstance(error, K8sTransientError | HTTPError):
        return True
    if isinstance(error, ApiException):
        return _is_transient_status(error.status or 0, error_message(error))
    return False


class K8sTransientError(Exception):
    """일시적 오류. 상태를 바꾸지 않고 다시 시도한다."""


class K8sRejectedError(Exception):
    """4xx 거절(일시적 오류가 아닌 것). 어느 리소스가 왜 거절됐는지 담는다."""

    def __init__(self, *, status: int, kind: str, name: str, message: str) -> None:
        super().__init__(f"{kind} {name} 거절({status}): {message}")
        self.status = status
        self.kind = kind
        self.name = name
        self.message = message

    @property
    def quota_exceeded(self) -> bool:
        """유저당 한도(ResourceQuota)를 넘어 거절됐으면 True. 403 메시지로만 가를 수 있다."""
        return self.status == 403 and QUOTA_EXCEEDED_MESSAGE in self.message


@dataclass(frozen=True)
class NamespaceState:
    """네임스페이스의 관찰 결과 중 operator가 판단에 쓰는 것."""

    name: str
    # ownerReferences의 uid들. 이 Tenant의 것인지 가른다.
    owner_uids: tuple[str, ...]
    # ownerReferences 중 `Tenant`의 이름들. 같은 이름의 옛 `Tenant`가 남긴 것인지 가른다.
    tenant_owner_names: tuple[str, ...]
    # 지워지는 중(`deletionTimestamp` 또는 phase `Terminating`)이면 True.
    terminating: bool


@dataclass(frozen=True)
class QuotaState:
    """ResourceQuota `status`의 관찰 결과. 키 → 수량 문자열 그대로다(해석은 호출하는 쪽)."""

    # `status.hard`. Quota 컨트롤러가 아직 반영하지 않았으면 비어 있다.
    hard: Mapping[str, str]
    # `status.used`. Quota 컨트롤러가 아직 세지 않았으면 비어 있다.
    used: Mapping[str, str]


@dataclass(frozen=True)
class OwnedState:
    """하위 리소스 하나의 uid와 ownerReferences uid들. 어느 CR의 것인지 가른다."""

    uid: str
    owner_uids: tuple[str, ...]


@dataclass(frozen=True)
class PodState:
    """Pod 관찰 결과 중 workspace 상태 계산에 쓰는 것."""

    # 지워지는 중(`deletionTimestamp` 있음)이면 True.
    terminating: bool
    # 조건 `Ready=True`.
    ready: bool
    # 컨테이너 대기 사유들(`ImagePullBackOff`, `CrashLoopBackOff` 등).
    waiting_reasons: tuple[str, ...]
    # 조건 `PodScheduled=False`, 사유 `Unschedulable`의 전환 시각. 아니면 None.
    unschedulable_since: datetime | None
    # 조건 `Ready`의 전환 시각(초 단위). Ready면 Ready가 된 시각, 아니면 Ready를 잃은(처음부터 아니었던) 시각.
    # 조건이 없으면 None. 사용 구간의 시작·끝 시각에 쓴다(component-metering).
    ready_changed_at: datetime | None = None
    # Pod 생성 시각(`creationTimestamp`). 끝 시각의 증거로 쓸 Pod를 가른다(component-metering).
    created_at: datetime | None = None


@dataclass(frozen=True)
class ReplicaSetState:
    """ReplicaSet 관찰 결과 중 workspace 상태 계산에 쓰는 것."""

    # `spec.replicas`. API 서버가 기본값(1)을 채우므로 비는 일은 없지만, 비면 0으로 본다(실패 신호에서 빠진다).
    replicas: int
    # 조건 `ReplicaFailure=True`의 메시지. 조건이 없으면 None.
    failure_message: str | None


async def call_converted(
    fn: Callable[..., Any],
    *,
    target: tuple[str, str],
    request_timeout_s: float,
    ignore_statuses: frozenset[int] = frozenset(),
    **kwargs: Any,
) -> Any:
    """요청 하나를 보내고 에러를 내부 예외로 바꾼다. target은 (kind, 이름)으로 로그·예외에만 쓴다.

    ignore_statuses의 상태 코드는 변환하기 전에 걸러 None을 돌려준다(예: 삭제의 404·409).
    비밀을 담는 kind(`_SENSITIVE_KINDS`)는 바꾼 예외에 쿠버네티스 메시지를 싣지 않고 원래 예외를 잇지 않는다.
    """
    kind, name = target
    # 비밀 kind의 바꾼 예외. except 블록 밖에서 올려 원래 예외가 `__context__`에도 남지 않게 한다.
    hidden: Exception
    try:
        return await call_k8s(fn, request_timeout_s=request_timeout_s, **kwargs)
    except HTTPError as error:
        # urllib3의 연결 실패·타임아웃(자동 재시도는 꺼져 있다). 응답 본문이 없다.
        raise K8sTransientError(f"{kind} {name} 요청 실패: {error}") from error
    except ApiException as error:
        status = error.status or 0
        if status in ignore_statuses:
            return None
        message = error_message(error)
        transient = _is_transient_status(status, message)
        if kind not in _SENSITIVE_KINDS:
            if transient:
                raise K8sTransientError(
                    f"{kind} {name} 요청 실패({status}): {message}"
                ) from error
            raise K8sRejectedError(
                status=status, kind=kind, name=name, message=message
            ) from error
        # 분류는 원래 메시지로 끝냈다. Quota 판정 문구만 남기고 나머지는 버린다.
        message = _scrubbed_message(message)
        if transient:
            hidden = K8sTransientError(f"{kind} {name} 요청 실패({status}): {message}")
        else:
            hidden = K8sRejectedError(
                status=status, kind=kind, name=name, message=message
            )
    raise hidden


class K8sSecretService:
    """노트북 토큰 Secret 읽기만 하는 래퍼. 쓰기 메서드가 없어 API가 가져도 하위 리소스를 바꿀 길이 없다."""

    def __init__(self, *, core: CoreV1Api, request_timeout_s: float) -> None:
        self._core = core
        self._timeout = request_timeout_s

    async def get_secret_token(
        self, *, namespace: str, name: str, owner_uid: str
    ) -> str | None:
        """토큰 Secret의 `token` 값. 쓸 수 있는 토큰이 없으면 None.

        None: Secret이 없음(404), ownerReferences에 owner_uid가 없음(남의 것), 값이 없거나 형식이 틀림.
        403·일시적 오류는 올린다. operator에서 None은 "새 토큰을 만든다"이고(여기서 삼키면 토큰이 바뀌어
        Pod가 다시 뜬다), API에서 None은 "아직 준비 안 됨"이다(실패를 숨기지 않는다).
        """
        secret = await call_converted(
            self._core.read_namespaced_secret,
            target=("Secret", name),
            request_timeout_s=self._timeout,
            ignore_statuses=frozenset({404}),
            name=name,
            namespace=namespace,
        )
        if secret is None:
            return None
        owners = secret.metadata.owner_references or []
        if owner_uid not in {ref.uid for ref in owners}:
            return None
        encoded = (secret.data or {}).get(TOKEN_SECRET_KEY)
        if not isinstance(encoded, str):
            return None
        try:
            token = base64.b64decode(encoded, validate=True).decode("ascii")
        except (binascii.Error, UnicodeDecodeError):
            return None
        return token if is_token(token) else None


class K8sQuotaService:
    """ResourceQuota 읽기만 하는 래퍼(쿼터 조회 API). 쓰기·`list` 메서드가 없다(API 권한도 `get`뿐이다)."""

    def __init__(self, *, core: CoreV1Api, request_timeout_s: float) -> None:
        self._core = core
        self._timeout = request_timeout_s

    async def get_quota(self, *, namespace: str, name: str) -> QuotaState | None:
        """Quota의 `status.hard`·`status.used`. 없으면(404) None.

        403(권한 없음)·일시적 오류는 올린다. RoleBinding이 없는 네임스페이스는 객체가 없어도 403이다
        (쿠버네티스는 존재 확인보다 권한 검사를 먼저 한다).
        """
        quota = await call_converted(
            self._core.read_namespaced_resource_quota,
            target=("ResourceQuota", name),
            request_timeout_s=self._timeout,
            ignore_statuses=frozenset({404}),
            name=name,
            namespace=namespace,
        )
        if quota is None:
            return None
        status = quota.status
        if status is None:
            return QuotaState(hard={}, used={})
        return QuotaState(hard=dict(status.hard or {}), used=dict(status.used or {}))


class K8sService:
    """하위 리소스 조회와 server-side apply. 동기 클라이언트는 스레드에서 부른다."""

    def __init__(
        self,
        *,
        core: CoreV1Api,
        apps: AppsV1Api,
        networking: NetworkingV1Api,
        rbac: RbacAuthorizationV1Api,
        secrets: K8sSecretService,
        request_timeout_s: float,
    ) -> None:
        self._core = core
        self._secrets = secrets
        self._apps = apps
        self._networking = networking
        self._rbac = rbac
        self._timeout = request_timeout_s
        # 처리하는 kind와 typed API의 patch 메서드. 새 kind는 여기와 `deploy/rbac/operator.yaml`에 더한다.
        # workspace 렌더러가 만드는 kind면 아래 `_readers`·`_deleters`에도 더한다(빠지면 삭제 흐름이 KeyError).
        # 동적 클라이언트는 만들 때마다 discovery 요청이 나가 쓰지 않는다.
        self._patchers: dict[str, Callable[..., Any]] = {
            "Namespace": core.patch_namespace,
            "ResourceQuota": core.patch_namespaced_resource_quota,
            "LimitRange": core.patch_namespaced_limit_range,
            "NetworkPolicy": networking.patch_namespaced_network_policy,
            "RoleBinding": rbac.patch_namespaced_role_binding,
            "PersistentVolumeClaim": core.patch_namespaced_persistent_volume_claim,
            "Deployment": apps.patch_namespaced_deployment,
            "Service": core.patch_namespaced_service,
            "Secret": core.patch_namespaced_secret,
            "Ingress": networking.patch_namespaced_ingress,
        }
        # workspace 하위 리소스(렌더러가 만드는 kind)의 조회·삭제. 삭제 흐름이 소유를 확인하고 지운다.
        self._readers: dict[str, Callable[..., Any]] = {
            "PersistentVolumeClaim": core.read_namespaced_persistent_volume_claim,
            "Deployment": apps.read_namespaced_deployment,
            "Service": core.read_namespaced_service,
            "Secret": core.read_namespaced_secret,
            "Ingress": networking.read_namespaced_ingress,
        }
        self._deleters: dict[str, Callable[..., Any]] = {
            "PersistentVolumeClaim": core.delete_namespaced_persistent_volume_claim,
            "Deployment": apps.delete_namespaced_deployment,
            "Service": core.delete_namespaced_service,
            "Secret": core.delete_namespaced_secret,
            "Ingress": networking.delete_namespaced_ingress,
        }

    async def _call(
        self,
        fn: Callable[..., Any],
        *,
        target: tuple[str, str],
        ignore_statuses: frozenset[int] = frozenset(),
        **kwargs: Any,
    ) -> Any:
        """요청 하나를 보낸다. 에러 변환은 `call_converted`."""
        return await call_converted(
            fn,
            target=target,
            request_timeout_s=self._timeout,
            ignore_statuses=ignore_statuses,
            **kwargs,
        )

    async def get_namespace(self, name: str) -> NamespaceState | None:
        """네임스페이스 상태. 없으면(404) None."""
        try:
            namespace = await self._call(
                self._core.read_namespace, target=("Namespace", name), name=name
            )
        except K8sRejectedError as error:
            if error.status == 404:
                return None
            raise
        metadata = namespace.metadata
        return NamespaceState(
            name=name,
            owner_uids=tuple(ref.uid for ref in metadata.owner_references or []),
            tenant_owner_names=tuple(
                ref.name
                for ref in metadata.owner_references or []
                if ref.kind == TENANT_KIND
                and ref.api_version.split("/")[0] == CRD_GROUP
            ),
            terminating=metadata.deletion_timestamp is not None
            or (
                namespace.status is not None and namespace.status.phase == "Terminating"
            ),
        )

    async def apply(self, manifest: dict[str, Any]) -> None:
        """매니페스트 하나를 server-side apply한다(field manager `k8slab-operator`, 충돌 필드는 가져온다).

        server-side apply는 `fieldValidation`과 상관없이 스키마에 없는 필드를 500으로 거절한다(k3s v1.35
        실측). 그래서 Strict를 따로 주지 않는다. 이 500은 일시적 오류로 분류되므로 매니페스트는 단위 테스트로 지킨다.
        """
        kind = manifest["kind"]
        metadata = manifest["metadata"]
        patch = self._patchers[kind]
        kwargs: dict[str, Any] = {"name": metadata["name"], "body": manifest}
        if "namespace" in metadata:
            kwargs["namespace"] = metadata["namespace"]
        await self._call(
            patch,
            target=(kind, metadata["name"]),
            field_manager=OPERATOR_NAME,
            force=True,
            _content_type=APPLY_CONTENT_TYPE,
            **kwargs,
        )

    async def quota_counts(self, *, namespace: str, name: str, key: str) -> bool:
        """ResourceQuota `status.used`에 key가 있으면 True. Quota 컨트롤러가 세기 시작했다는 뜻이다."""
        quota = await self._call(
            self._core.read_namespaced_resource_quota,
            target=("ResourceQuota", name),
            name=name,
            namespace=namespace,
        )
        used = quota.status.used if quota.status is not None else None
        return key in (used or {})

    async def get_owner_uids(
        self, *, kind: str, namespace: str, name: str
    ) -> OwnedState | None:
        """하위 리소스의 uid와 ownerReferences uid들. 없으면(404) None."""
        obj = await self._call(
            self._readers[kind],
            target=(kind, name),
            ignore_statuses=frozenset({404}),
            name=name,
            namespace=namespace,
        )
        if obj is None:
            return None
        return OwnedState(
            uid=obj.metadata.uid,
            owner_uids=tuple(ref.uid for ref in obj.metadata.owner_references or []),
        )

    async def delete(self, *, kind: str, namespace: str, name: str, uid: str) -> None:
        """하위 리소스를 Foreground 전파로 지운다. uid가 다르면(이름만 같은 다른 리소스) 지우지 않는다.

        없음(404)과 precondition 불일치(409)는 이미 원하는 결과라 조용히 넘어간다.
        Foreground라 Deployment는 ReplicaSet·Pod가 다 지워진 뒤에 사라진다.
        """
        await self._call(
            self._deleters[kind],
            target=(kind, name),
            ignore_statuses=frozenset({404, 409}),
            name=name,
            namespace=namespace,
            propagation_policy="Foreground",
            body=V1DeleteOptions(preconditions=V1Preconditions(uid=uid)),
        )

    async def get_secret_token(
        self, *, namespace: str, name: str, owner_uid: str
    ) -> str | None:
        """토큰 Secret의 `token` 값(`K8sSecretService.get_secret_token`). None이면 새로 만든다."""
        return await self._secrets.get_secret_token(
            namespace=namespace, name=name, owner_uid=owner_uid
        )

    async def get_deployment_replicas(self, *, namespace: str, name: str) -> int | None:
        """Deployment의 `spec.replicas`. Deployment가 없으면(404) None."""
        deployment = await self._call(
            self._apps.read_namespaced_deployment,
            target=("Deployment", name),
            ignore_statuses=frozenset({404}),
            name=name,
            namespace=namespace,
        )
        if deployment is None:
            return None
        # replicas를 생략하면 쿠버네티스 기본값은 1이다.
        replicas = deployment.spec.replicas
        return 1 if replicas is None else replicas

    async def list_pods(
        self, *, namespace: str, selector: dict[str, str]
    ) -> list[PodState]:
        """라벨이 맞는 Pod들의 관찰 결과."""
        result = await self._call(
            self._core.list_namespaced_pod,
            target=("Pod", _selector(selector)),
            namespace=namespace,
            label_selector=_selector(selector),
        )
        return [_pod_state(pod) for pod in result.items]

    async def list_replica_sets(
        self, *, namespace: str, selector: dict[str, str]
    ) -> list[ReplicaSetState]:
        """라벨이 맞는 ReplicaSet들의 관찰 결과(ReplicaSet은 Pod 템플릿 라벨을 물려받는다)."""
        result = await self._call(
            self._apps.list_namespaced_replica_set,
            target=("ReplicaSet", _selector(selector)),
            namespace=namespace,
            label_selector=_selector(selector),
        )
        return [_replica_set_state(rs) for rs in result.items]


def _scrubbed_message(message: str) -> str:
    """비밀 kind의 에러 메시지에서 Quota 판정 문구만 남긴다(`quota_exceeded`·일시적 분류가 같게 나온다)."""
    if QUOTA_EXCEEDED_MESSAGE in message:
        return QUOTA_EXCEEDED_MESSAGE
    if QUOTA_NOT_READY_MESSAGE in message:
        return QUOTA_NOT_READY_MESSAGE
    return ""


def _selector(labels: dict[str, str]) -> str:
    """라벨 dict를 label selector 문자열(`k=v,k2=v2`)로 바꾼다."""
    return ",".join(f"{key}={value}" for key, value in labels.items())


def _pod_state(pod: Any) -> PodState:
    """V1Pod → PodState. status가 아직 비어 있을 수 있다(막 만든 Pod)."""
    status = pod.status
    conditions = (status.conditions if status is not None else None) or []
    ready = any(c.type == "Ready" and c.status == "True" for c in conditions)
    unschedulable_since = next(
        (
            c.last_transition_time
            for c in conditions
            if c.type == "PodScheduled"
            and c.status == "False"
            and c.reason == "Unschedulable"
        ),
        None,
    )
    # init 컨테이너도 본다(init 단계의 이미지 받기 실패 등). 정상 대기 사유(`ContainerCreating` 등)도
    # 담기므로 실패 사유는 상태 계산이 고른다.
    containers = [
        *((status.init_container_statuses if status is not None else None) or []),
        *((status.container_statuses if status is not None else None) or []),
    ]
    waiting_reasons = tuple(
        c.state.waiting.reason
        for c in containers
        if c.state is not None
        and c.state.waiting is not None
        and c.state.waiting.reason is not None
    )
    ready_changed_at = next(
        (c.last_transition_time for c in conditions if c.type == "Ready"), None
    )
    return PodState(
        terminating=pod.metadata.deletion_timestamp is not None,
        ready=ready,
        waiting_reasons=waiting_reasons,
        unschedulable_since=unschedulable_since,
        ready_changed_at=ready_changed_at,
        created_at=pod.metadata.creation_timestamp,
    )


def _replica_set_state(rs: Any) -> ReplicaSetState:
    """V1ReplicaSet → ReplicaSetState."""
    conditions = (rs.status.conditions if rs.status is not None else None) or []
    failure_message = next(
        (
            c.message or ""
            for c in conditions
            if c.type == "ReplicaFailure" and c.status == "True"
        ),
        None,
    )
    return ReplicaSetState(
        replicas=rs.spec.replicas or 0, failure_message=failure_message
    )
