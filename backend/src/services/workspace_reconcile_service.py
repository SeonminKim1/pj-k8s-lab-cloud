"""`Workspace` 반영과 삭제 판단. operator만 쓴다(API 규칙은 `workspace_service.py`).

kopf를 import하지 않는다(가짜 객체로 단위 테스트). 흐름의 기준은
`docs/011-component-operator-workspace/spec.md` "처리 흐름"·"삭제 흐름"·"에러/재시도 처리"다.
렌더러가 만든 매니페스트만 다루고 타입 전용 분기는 두지 않는다.
"""

import logging
from enum import StrEnum
from typing import Any

from src.core.clock import Clock
from src.core.operator_settings import OperatorSettings
from src.models.tenant_models import TenantPhase
from src.models.workspace_models import (
    Workspace,
    WorkspacePhase,
    WorkspaceReason,
    WorkspaceStatus,
)
from src.repository.tenant_repository import TenantRepository
from src.repository.workspace_repository import WorkspaceRepository
from src.services.k8s_service import K8sRejectedError, K8sService
from src.services.workspace_status import WorkspaceObservation, compute_status
from src.services.workspace_templates import WORKSPACE_LABEL, build_manifests

logger = logging.getLogger(__name__)

# apply 거절 중 유저 입력·한도 문제로 `Failed`가 되는 상태 코드(그 밖의 403·404는 운영 문제라 올린다).
_INVALID_MANIFEST_STATUSES = frozenset({400, 422})


class ReconcileOutcome(StrEnum):
    """반영 한 번의 결과. handler가 다음 반영 시점을 정하는 데 쓴다."""

    SETTLED = "settled"  # Running·Stopped·Failed: 주기(OPERATOR_RECONCILE_INTERVAL_S) 뒤 다시 본다
    PENDING = "pending"  # 곧 다시 본다(OPERATOR_RETRY_S)
    GONE = "gone"  # 지워지는 중이거나 status를 쓸 때 이미 없다. 아무것도 하지 않았다


class _TenantGate(StrEnum):
    """소유 Tenant로 정하는 반영 범위(SPEC 처리 흐름 2~3단계)."""

    # Tenant가 없거나 유저 네임스페이스가 아님 → tenant_not_found
    NOT_FOUND = "not_found"
    # apply한다
    READY = "ready"
    # apply를 건너뛰고 관찰만 한다. 다음 반영은 계산한 phase로 정한다(Running·Stopped면 주기 뒤).
    # Tenant가 Ready가 되어도 Workspace 이벤트는 없으므로 밀린 spec 반영은 최대 한 주기 늦는다.
    NOT_READY = "not_ready"


class WorkspaceReconcileService:
    """`Workspace` 하나를 반영하거나 정리한다.

    일시적 오류(`K8sTransientError`, 저장소의 원시 예외)와 운영 문제인 거절(403·404)은 그대로 올린다.
    handler가 로그 수준과 재시도를 정한다.
    """

    def __init__(
        self,
        *,
        k8s: K8sService,
        workspaces: WorkspaceRepository,
        tenants: TenantRepository,
        clock: Clock,
        settings: OperatorSettings,
    ) -> None:
        self._k8s = k8s
        self._workspaces = workspaces
        self._tenants = tenants
        self._clock = clock
        self._settings = settings

    async def reconcile(self, workspace: Workspace) -> ReconcileOutcome:
        """SPEC "처리 흐름" 1~6단계. workspace는 반영 시작 때 복사한 body에서 만든 것이다(0단계)."""
        # 1. 삭제는 delete handler가 한다.
        if workspace.deleting:
            return ReconcileOutcome.GONE
        # 2. 소유 Tenant 확인. 없으면 렌더링하지 않는다.
        gate = await self._tenant_gate(workspace)
        if gate is _TenantGate.NOT_FOUND:
            observation = WorkspaceObservation(
                tenant_found=False,
                apply_rejection=None,
                effective_replicas=None,
                pods=(),
                replica_sets=(),
            )
            return await self._record(workspace, observation, reflected=True)

        # 3. apply: Tenant가 Ready일 때만(Quota 없는 네임스페이스에 Pod를 만들지 않는다).
        manifests = build_manifests(workspace)
        rejection: WorkspaceReason | None = None
        applied_kinds: set[str] = set()
        if gate is _TenantGate.READY:
            rejection = await self._apply(workspace, manifests, applied_kinds)
        # 3-1. 중지는 자원을 풀기만 하므로, 앞 리소스 거절이나 Tenant 상태와 상관없이 Deployment에 반영한다.
        if _rendered_replicas(manifests) == 0 and "Deployment" not in applied_kinds:
            await self._apply_stop(workspace, manifests, gate, applied_kinds)

        # 4. 관찰.
        selector = {WORKSPACE_LABEL: workspace.name}
        pods = await self._k8s.list_pods(
            namespace=workspace.namespace, selector=selector
        )
        replica_sets = await self._k8s.list_replica_sets(
            namespace=workspace.namespace, selector=selector
        )
        if "Deployment" in applied_kinds:
            # 실효 replicas: Deployment apply가 성공했으면 렌더러가 넣은 값이다.
            effective_replicas = _rendered_replicas(manifests)
        else:
            # 건너뛰었거나 거절됐으면 클러스터의 값이다(Deployment가 없으면 None).
            effective_replicas = await self._k8s.get_deployment_replicas(
                namespace=workspace.namespace, name=workspace.name
            )
        observation = WorkspaceObservation(
            tenant_found=True,
            apply_rejection=rejection,
            effective_replicas=effective_replicas,
            pods=tuple(pods),
            replica_sets=tuple(replica_sets),
        )
        # observedGeneration은 apply를 시도한 반영(성공이든 거절이든)에서만 올린다.
        reflected = gate is _TenantGate.READY
        return await self._record(workspace, observation, reflected=reflected)

    async def cleanup(self, workspace: Workspace) -> bool:
        """SPEC "삭제 흐름" 1~2단계를 한 번 한다. 이 CR의 것이 하나도 남아 있지 않았으면 True.

        렌더러 목록의 리소스 중 ownerReferences에 이 CR의 uid가 있는 것만 지운다(이름만 같은 남의
        리소스는 지우지도 기다리지도 않는다). 만든 순서의 반대로 지운다.
        """
        remaining = False
        for manifest in reversed(build_manifests(workspace)):
            kind = manifest["kind"]
            name = manifest["metadata"]["name"]
            owned = await self._k8s.get_owner_uids(
                kind=kind, namespace=workspace.namespace, name=name
            )
            if owned is None or workspace.uid not in owned.owner_uids:
                continue
            remaining = True
            await self._k8s.delete(
                kind=kind, namespace=workspace.namespace, name=name, uid=owned.uid
            )
        return not remaining

    async def _tenant_gate(self, workspace: Workspace) -> _TenantGate:
        """소유 Tenant를 보고 반영 범위를 정한다. Tenant 조회 실패는 그대로 올린다."""
        try:
            owner_id = workspace.owner_id
        except ValueError:
            # 유저 네임스페이스(`user-*`)가 아니다.
            return _TenantGate.NOT_FOUND
        tenant = await self._tenants.get(owner_id)
        if tenant is None:
            return _TenantGate.NOT_FOUND
        if tenant.status.phase is TenantPhase.READY:
            return _TenantGate.READY
        return _TenantGate.NOT_READY

    async def _apply_stop(
        self,
        workspace: Workspace,
        manifests: list[dict[str, Any]],
        gate: _TenantGate,
        applied_kinds: set[str],
    ) -> None:
        """replicas 0인 Deployment만 apply한다(SPEC 처리 흐름 3단계의 중지 예외).

        Tenant가 Ready가 아니면 이미 있는 Deployment가 Pod를 돌리고 있을 때만 한다(새로 만들지 않는다).
        거절은 status에 싣지 않는다(앞 단계의 사유가 있으면 그것이 남는다). 운영 문제인 거절은 올린다.
        """
        if gate is _TenantGate.NOT_READY:
            replicas = await self._k8s.get_deployment_replicas(
                namespace=workspace.namespace, name=workspace.name
            )
            if not replicas:
                return
        deployment = next(m for m in manifests if m["kind"] == "Deployment")
        try:
            await self._k8s.apply(deployment)
        except K8sRejectedError as error:
            if _rejection_reason(error) is None:
                raise
            logger.warning(
                "Workspace %s/%s 중지 apply 거절: %s",
                workspace.namespace,
                workspace.name,
                error,
            )
            return
        applied_kinds.add("Deployment")

    async def _apply(
        self,
        workspace: Workspace,
        manifests: list[dict[str, Any]],
        applied_kinds: set[str],
    ) -> WorkspaceReason | None:
        """매니페스트를 순서대로 apply한다. 거절되면 뒤의 것은 하지 않고 사유를 돌려준다.

        성공한 kind는 applied_kinds에 담는다(중지 예외와 실효 replicas가 쓴다).
        """
        for manifest in manifests:
            try:
                await self._k8s.apply(manifest)
                applied_kinds.add(manifest["kind"])
            except K8sRejectedError as error:
                reason = _rejection_reason(error)
                if reason is None:
                    # 권한 설정 오류·네임스페이스가 사라지는 경합. 유저 탓이 아니라 status를 바꾸지 않는다.
                    raise
                # 유저 입력·한도 문제라 에러가 아닌 경고다. 쿠버네티스 메시지는 로그에만 남긴다.
                logger.warning(
                    "Workspace %s/%s apply 거절(%s): %s %s (%s) %s",
                    workspace.namespace,
                    workspace.name,
                    reason,
                    error.kind,
                    error.name,
                    error.status,
                    error.message,
                )
                return reason
        return None

    async def _record(
        self,
        workspace: Workspace,
        observation: WorkspaceObservation,
        *,
        reflected: bool,
    ) -> ReconcileOutcome:
        """5~6단계: 상태를 계산하고 지금 status와 다를 때만 쓴다."""
        decision = compute_status(
            observation=observation,
            now=self._clock.now(),
            unschedulable_timeout_s=self._settings.unschedulable_timeout_s,
        )
        status = WorkspaceStatus(
            phase=decision.phase,
            reason=decision.reason,
            # spec을 반영하지 못한 반영(Tenant가 Ready가 아님)은 이전 값을 그대로 둔다.
            observed_generation=(
                workspace.generation
                if reflected
                else workspace.status.observed_generation
            ),
        )
        if status != workspace.status:
            written = await self._workspaces.patch_status(
                namespace=workspace.namespace, name=workspace.name, status=status
            )
            if not written:
                return ReconcileOutcome.GONE
        return _OUTCOMES[decision.phase]


def _rejection_reason(error: K8sRejectedError) -> WorkspaceReason | None:
    """apply 거절 → 사유(SPEC "apply 거절"). 운영 문제(그 밖의 403·404)면 None."""
    if error.quota_exceeded:
        return WorkspaceReason.QUOTA_EXCEEDED
    if error.status in _INVALID_MANIFEST_STATUSES:
        return WorkspaceReason.INVALID_MANIFEST
    return None


def _rendered_replicas(manifests: list[dict[str, Any]]) -> int | None:
    """렌더러가 Deployment에 넣은 replicas. Deployment가 없는 타입이면 None."""
    for manifest in manifests:
        if manifest["kind"] == "Deployment":
            return manifest["spec"]["replicas"]
    return None


_OUTCOMES: dict[WorkspacePhase, ReconcileOutcome] = {
    WorkspacePhase.PENDING: ReconcileOutcome.PENDING,
    WorkspacePhase.RUNNING: ReconcileOutcome.SETTLED,
    WorkspacePhase.STOPPED: ReconcileOutcome.SETTLED,
    WorkspacePhase.FAILED: ReconcileOutcome.SETTLED,
}
