"""`Tenant` 반영: 유저 네임스페이스와 그 안 리소스를 맞추고 `status`를 계산해 쓴다. operator만 쓴다.

kopf를 import하지 않는다(가짜 객체로 단위 테스트). 흐름과 상태 표의 기준은
`docs/009-component-operator-tenant/spec.md` "처리 흐름"·"에러/재시도 처리"다.
"""

import logging
from enum import StrEnum

from src.core.operator_settings import OperatorSettings
from src.models.k8s_names import namespace_for
from src.models.tenant_models import Tenant, TenantPhase, TenantReason, TenantStatus
from src.repository.tenant_repository import TenantRepository
from src.services.k8s_service import K8sRejectedError, K8sService
from src.services.tenant_manifests import (
    WORKSPACE_COUNT_KEY,
    WORKSPACE_COUNT_QUOTA_NAME,
    TenantManifests,
    build_tenant_manifests,
)

logger = logging.getLogger(__name__)

# 네임스페이스 안 리소스 apply가 이 코드로 거절되면 네임스페이스가 사라졌거나 지워지는 중일 수 있다.
_APPLY_RECHECK_STATUSES = frozenset({403, 404})


class ReconcileOutcome(StrEnum):
    """반영 한 번의 결과. handler가 다음 실행 시점을 정하는 데 쓴다."""

    READY = "ready"
    PENDING = "pending"  # 곧 다시 본다(OPERATOR_RETRY_S)
    FAILED = "failed"
    GONE = "gone"  # Tenant가 지워지는 중이거나 이미 없다. 아무것도 하지 않았다


class TenantService:
    """`Tenant` 하나를 반영한다. 일시적 오류(`K8sTransientError`)와 status 쓰기 실패는 그대로 올린다."""

    def __init__(
        self,
        *,
        k8s: K8sService,
        tenants: TenantRepository,
        settings: OperatorSettings,
    ) -> None:
        self._k8s = k8s
        self._tenants = tenants
        self._settings = settings

    async def reconcile(self, tenant: Tenant) -> ReconcileOutcome:
        """관찰·apply 결과로 상태를 매번 다시 계산하고, 지금 값과 다를 때만 쓴다."""
        if tenant.deleting:
            return ReconcileOutcome.GONE
        namespace = namespace_for(tenant.name)
        try:
            status = await self._observe_and_apply(tenant, namespace)
        except K8sRejectedError as error:
            # 권한 설정 오류나 코드 버그. 운영자가 고쳐야 하고, 다음 주기에 다시 시도한다.
            logger.error(
                "Tenant %s 반영 거절: %s %s (%s) %s",
                tenant.name,
                error.kind,
                error.name,
                error.status,
                error.message,
            )
            status = TenantStatus(
                phase=TenantPhase.FAILED,
                namespace=namespace,
                reason=TenantReason.APPLY_REJECTED,
            )
        if status != tenant.status:
            written = await self._tenants.patch_status(tenant.name, status)
            if not written:
                return ReconcileOutcome.GONE
        return _OUTCOMES[status.phase]

    async def _observe_and_apply(self, tenant: Tenant, namespace: str) -> TenantStatus:
        """처리 흐름 1~4단계. 거절(`K8sRejectedError`)은 호출한 쪽에서 `Failed`로 바꾼다."""
        existing = await self._k8s.get_namespace(namespace)
        if existing is not None:
            # 지워지는 중을 소유 확인보다 먼저 본다: 같은 이름의 Tenant를 다시 만들면
            # 옛 네임스페이스가 옛 uid를 단 채 지워지는 중일 수 있다.
            if existing.terminating:
                return _pending(namespace)
            # 같은 이름의 옛 Tenant(다른 uid)가 주인이면, 그 Tenant는 이미 없으므로
            # GC가 곧 지운다. 지워지기 시작하기 전의 짧은 틈이라 Pending으로 기다린다.
            if (
                tenant.uid not in existing.owner_uids
                and tenant.name in existing.tenant_owner_names
            ):
                return _pending(namespace)
            if tenant.uid not in existing.owner_uids:
                logger.error(
                    "Tenant %s: 네임스페이스 %s가 이 Tenant의 것이 아니다(바꾸지 않음)",
                    tenant.name,
                    namespace,
                )
                return TenantStatus(
                    phase=TenantPhase.FAILED,
                    namespace=namespace,
                    reason=TenantReason.NAMESPACE_CONFLICT,
                )

        manifests = build_tenant_manifests(tenant, self._settings)
        # 네임스페이스 자체의 거절은 다시 조회해도 "없음"이라 Pending에 갇히므로 바로 Failed로 둔다.
        await self._k8s.apply(manifests.namespace)
        if not await self._apply_namespaced(manifests, namespace):
            return _pending(namespace)
        if not await self._quota_counts(namespace):
            return _pending(namespace)
        return TenantStatus(phase=TenantPhase.READY, namespace=namespace)

    async def _apply_namespaced(
        self, manifests: TenantManifests, namespace: str
    ) -> bool:
        """네임스페이스 안 리소스를 apply한다. 그사이 네임스페이스가 사라졌으면 False."""
        for manifest in manifests.namespaced:
            try:
                await self._k8s.apply(manifest)
            except K8sRejectedError as error:
                if (
                    error.status in _APPLY_RECHECK_STATUSES
                    and await self._namespace_gone(namespace)
                ):
                    return False
                raise
        return True

    async def _quota_counts(self, namespace: str) -> bool:
        """Quota가 workspace 개수를 세면 True. Quota가 없는데(404) 네임스페이스도 사라졌으면 False."""
        try:
            return await self._k8s.quota_counts(
                namespace=namespace,
                name=WORKSPACE_COUNT_QUOTA_NAME,
                key=WORKSPACE_COUNT_KEY,
            )
        except K8sRejectedError as error:
            if error.status == 404 and await self._namespace_gone(namespace):
                return False
            raise

    async def _namespace_gone(self, namespace: str) -> bool:
        """네임스페이스가 없거나 지워지는 중이면 True. 메시지 문구 대신 다시 조회해 가른다."""
        state = await self._k8s.get_namespace(namespace)
        return state is None or state.terminating


def _pending(namespace: str) -> TenantStatus:
    """`Pending` 상태(reason 없음)."""
    return TenantStatus(phase=TenantPhase.PENDING, namespace=namespace)


_OUTCOMES: dict[TenantPhase | None, ReconcileOutcome] = {
    TenantPhase.READY: ReconcileOutcome.READY,
    TenantPhase.PENDING: ReconcileOutcome.PENDING,
    TenantPhase.FAILED: ReconcileOutcome.FAILED,
}
