"""하위 리소스(네임스페이스 안 리소스 등) 조작 래퍼. operator만 쓴다. CR은 저장소에서 다룬다.

쿠버네티스 에러를 두 가지로 바꾸는 곳은 여기뿐이다.
- `K8sTransientError`: 연결 실패·타임아웃·401·409·429·5xx. 같은 요청을 다시 하면 될 수 있다.
- `K8sRejectedError`: 그 밖의 4xx. 다시 해도 같다(권한 설정 오류, 코드 버그, 대상 없음).
"""

from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

from kubernetes.client import CoreV1Api, NetworkingV1Api, RbacAuthorizationV1Api
from kubernetes.client.exceptions import ApiException
from urllib3.exceptions import HTTPError

from src.models.k8s_names import OPERATOR_NAME
from src.models.tenant_models import TENANT_KIND
from src.models.workspace_models import CRD_GROUP
from src.repository.k8s_common import call_k8s, error_message

APPLY_CONTENT_TYPE = "application/apply-patch+yaml"
# 같은 요청을 다시 하면 될 수 있는 상태 코드. 401은 개발 kubeconfig 토큰 만료 등 연결 설정 문제다.
_TRANSIENT_STATUSES = frozenset({401, 409, 429})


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


class K8sService:
    """하위 리소스 조회와 server-side apply. 동기 클라이언트는 스레드에서 부른다."""

    def __init__(
        self,
        *,
        core: CoreV1Api,
        networking: NetworkingV1Api,
        rbac: RbacAuthorizationV1Api,
        request_timeout_s: float,
    ) -> None:
        self._core = core
        self._networking = networking
        self._rbac = rbac
        self._timeout = request_timeout_s
        # 처리하는 kind와 typed API의 patch 메서드. 새 kind는 여기에 더한다.
        # 동적 클라이언트는 만들 때마다 discovery 요청이 나가 쓰지 않는다.
        self._patchers: dict[str, Callable[..., Any]] = {
            "Namespace": core.patch_namespace,
            "ResourceQuota": core.patch_namespaced_resource_quota,
            "LimitRange": core.patch_namespaced_limit_range,
            "NetworkPolicy": networking.patch_namespaced_network_policy,
            "RoleBinding": rbac.patch_namespaced_role_binding,
        }

    async def _call(
        self, fn: Callable[..., Any], *, target: tuple[str, str], **kwargs: Any
    ) -> Any:
        """요청 하나를 보내고 에러를 내부 예외로 바꾼다. target은 (kind, 이름)으로 로그·예외에만 쓴다."""
        kind, name = target
        try:
            return await call_k8s(fn, request_timeout_s=self._timeout, **kwargs)
        except HTTPError as error:
            # urllib3의 연결 실패·타임아웃(자동 재시도는 꺼져 있다).
            raise K8sTransientError(f"{kind} {name} 요청 실패: {error}") from error
        except ApiException as error:
            status = error.status or 0
            if status in _TRANSIENT_STATUSES or status >= 500 or status < 400:
                raise K8sTransientError(
                    f"{kind} {name} 요청 실패({status}): {error_message(error)}"
                ) from error
            raise K8sRejectedError(
                status=status, kind=kind, name=name, message=error_message(error)
            ) from error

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
        """매니페스트 하나를 server-side apply한다(field manager `k8slab-operator`, 충돌 필드는 가져온다)."""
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
