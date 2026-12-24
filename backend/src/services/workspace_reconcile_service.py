"""`Workspace` 반영과 삭제 판단. operator만 쓴다(API 규칙은 `workspace_service.py`).

kopf를 import하지 않는다(가짜 객체로 단위 테스트). 흐름의 기준은
`docs/011-component-operator-workspace/spec.md` "처리 흐름"·"삭제 흐름"·"에러/재시도 처리"와
`docs/013-domain-workspace-notebook/spec.md` "operator 동작"(접속 호스트·토큰·`status.url`)이다.
사용 구간 기록은 `WorkspaceMeteringService`에 맡기고, 여기서는 부르는 시점과 DB 오류 처리만 정한다
(`docs/016-component-metering/spec.md` "처리 흐름"·"에러/재시도 처리").
유휴 자동 중지는 `WorkspaceIdleService`에 맡기고, 여기서는 트리거 조건과 예외 처리만 정한다
(`docs/034-component-idle-stop/spec.md` "트리거 조건"·"처리 흐름" 1~2단계·"에러/재시도 처리").
렌더러가 만든 매니페스트만 다루고 타입 전용 분기는 두지 않는다.
"""

import logging
from datetime import datetime
from enum import StrEnum
from typing import Any

from src.core.clock import Clock
from src.core.db.postgres import is_transient_db_error
from src.core.operator_settings import OperatorSettings
from src.models.tenant_models import TenantPhase
from src.models.workspace_models import (
    Workspace,
    WorkspacePhase,
    WorkspaceReason,
    WorkspaceStatus,
    WorkspaceType,
)
from src.repository.tenant_repository import TenantRepository
from src.repository.workspace_repository import WorkspaceRepository
from src.services.k8s_service import (
    K8sRejectedError,
    K8sService,
    is_transient_error,
)
from src.services.workspace_access import (
    WorkspaceAccess,
    new_token,
    workspace_host,
    workspace_url,
)
from src.services.workspace_idle_service import WorkspaceIdleService
from src.services.workspace_metering_service import WorkspaceMeteringService
from src.services.workspace_status import WorkspaceObservation, compute_status
from src.services.workspace_templates import WORKSPACE_LABEL, build_manifests

logger = logging.getLogger(__name__)

# apply 거절 중 유저 입력·한도 문제로 `Failed`가 되는 상태 코드(그 밖의 403·404는 운영 문제라 올린다).
_INVALID_MANIFEST_STATUSES = frozenset({400, 422})
# operator 권한이 유저 네임스페이스 RoleBinding으로만 있는 kind(docs/013 spec "권한").
_SECRET_KINDS = frozenset({"Secret"})
# 활동을 잴 수 있는 타입(JupyterLab API가 있다). 새 타입은 활동을 재는 방법이 생길 때 더한다.
IDLE_CHECK_TYPES = frozenset({WorkspaceType.NOTEBOOK})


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
        metering: WorkspaceMeteringService,
        idle: WorkspaceIdleService,
        clock: Clock,
        settings: OperatorSettings,
    ) -> None:
        self._k8s = k8s
        self._workspaces = workspaces
        self._tenants = tenants
        self._metering = metering
        self._idle = idle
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
            outcome, _ = await self._record(
                workspace, observation, reflected=True, url=None
            )
            return outcome

        host = self._host(workspace)
        # 토큰 없이 렌더링한 것: kind·replicas만 본다. 토큰은 apply할 때만 정한다(Secret 조회가 필요하다).
        skeleton = build_manifests(workspace, access=WorkspaceAccess(host=host))
        desired_replicas = _rendered_replicas(skeleton)

        # 3. apply: Tenant가 Ready일 때만(Quota 없는 네임스페이스에 Pod를 만들지 않는다).
        manifests: list[dict[str, Any]] | None = None
        token: str | None = None
        rejection: WorkspaceReason | None = None
        applied_kinds: set[str] = set()
        if gate is _TenantGate.READY:
            manifests, token = await self._render(workspace, host)
            rejection = await self._apply(workspace, manifests, applied_kinds)
        # 3-1. 중지는 자원을 풀기만 하므로, 앞 리소스 거절이나 Tenant 상태와 상관없이 Deployment에 반영한다.
        # 중지에는 토큰이 필요 없다(Pod가 뜨지 않는다). 늘 토큰 없는 것을 쓴다:
        # Secret 권한이 없는 네임스페이스(Tenant 미준비·충돌)에서도 멈출 수 있어야 하고, 앞 리소스가 거절돼
        # Secret이 없을 때 반영마다 새 토큰의 해시가 annotation에 들어가 ReplicaSet이 쌓이지 않게 한다.
        if desired_replicas == 0 and "Deployment" not in applied_kinds:
            await self._apply_stop(workspace, skeleton, gate, applied_kinds)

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
            effective_replicas = desired_replicas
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
        outcome, phase = await self._record(
            workspace, observation, reflected=reflected, url=self._url(host)
        )
        # 7. 유휴 확인: 실제로 쓸 수 있는 notebook을 이번 반영이 spec대로 맞췄을 때만(SPEC "트리거 조건").
        # token은 Tenant가 Ready일 때만 있다. apply 거절이 있으면 phase가 늘 Failed다(상태 표 2행).
        # Running인데 PENDING이면 구간 기록이 일시적 DB 오류로 실패해 곧(재시도 주기) 다시 반영한다.
        # 그때마다 노트북에 묻지 않고 원래 주기의 반영에서만 확인한다.
        # 멈추면 그 patch의 watch 이벤트가 다음 반영을 깨운다.
        if (
            outcome is ReconcileOutcome.SETTLED
            and phase is WorkspacePhase.RUNNING
            and token is not None
            and workspace.spec.type in IDLE_CHECK_TYPES
        ):
            await self._check_idle(workspace, host=host, token=token)
        return outcome

    async def cleanup(self, workspace: Workspace) -> bool:
        """SPEC "삭제 흐름" 1~2단계를 한 번 한다. 이 CR의 것이 하나도 남아 있지 않았으면 True.

        렌더러 목록의 리소스 중 ownerReferences에 이 CR의 uid가 있는 것만 지운다(이름만 같은 남의
        리소스는 지우지도 기다리지도 않는다). 만든 순서의 반대로 지운다.
        """
        remaining = False
        # kind·이름만 쓰므로 토큰은 빈 값이다(렌더러 계약).
        access = WorkspaceAccess(host=self._host(workspace))
        for manifest in reversed(build_manifests(workspace, access=access)):
            kind = manifest["kind"]
            name = manifest["metadata"]["name"]
            try:
                owned = await self._k8s.get_owner_uids(
                    kind=kind, namespace=workspace.namespace, name=name
                )
            except K8sRejectedError as error:
                # operator의 Secret 권한은 Tenant가 만든 RoleBinding이 있는 유저 네임스페이스에만 있다.
                # 없는 곳(유저 네임스페이스가 아님·충돌·정리 중)에는 operator가 Secret을 만들 수 없었다.
                # 남아 있더라도 CR이 사라진 뒤 GC가 ownerReferences로 지운다. 기다리지 않는다.
                if kind in _SECRET_KINDS and error.status == 403:
                    logger.info(
                        "Workspace %s/%s %s 권한이 없는 네임스페이스라 확인을 건너뛴다",
                        workspace.namespace,
                        workspace.name,
                        kind,
                    )
                    continue
                raise
            if owned is None or workspace.uid not in owned.owner_uids:
                continue
            remaining = True
            await self._k8s.delete(
                kind=kind, namespace=workspace.namespace, name=name, uid=owned.uid
            )
        if remaining:
            return False
        # 하위 리소스가 모두 사라진 것을 확인한 뒤 사용 구간을 닫는다. 삭제와 겹쳐 돌던 반영이 그 전에 연
        # 구간도 여기서 닫힌다. 실패는 올린다: handler가 재시도하고 finalizer는 남는다(닫고 나서 뗀다).
        await self._metering.close_deleted(workspace)
        return True

    def _host(self, workspace: Workspace) -> str:
        """접속 호스트(CR uid와 설정의 도메인)."""
        return workspace_host(
            uid=workspace.uid, domain=self._settings.workspace_host_domain
        )

    def _url(self, host: str) -> str:
        """`status.url`에 쓰는 접속 URL."""
        return workspace_url(
            host=host,
            scheme=self._settings.workspace_url_scheme,
            port=self._settings.workspace_url_port,
        )

    async def _render(
        self, workspace: Workspace, host: str
    ) -> tuple[list[dict[str, Any]], str]:
        """토큰을 정해 apply할 매니페스트와 그 토큰을 돌려준다(토큰은 유휴 확인이 노트북에 묻는 데 쓴다).

        Secret에 이 CR의 토큰이 있으면 그대로 쓰고, 없으면(404·남의 것·형식 틀림) 새로 만든다.
        403·일시적 오류는 올린다(새로 만들면 토큰이 바뀌고 Pod가 다시 뜬다). 토큰은 로그에 남기지 않는다.
        """
        token = await self._k8s.get_secret_token(
            namespace=workspace.namespace, name=workspace.name, owner_uid=workspace.uid
        )
        if token is None:
            token = new_token()
            logger.info(
                "Workspace %s/%s 새 노트북 토큰을 만든다",
                workspace.namespace,
                workspace.name,
            )
        manifests = build_manifests(
            workspace, access=WorkspaceAccess(host=host, token=token)
        )
        return manifests, token

    async def _check_idle(self, workspace: Workspace, *, host: str, token: str) -> None:
        """유휴 확인 한 번. 실패는 로그만 남긴다(반영 결과·status·사용 구간을 바꾸지 않는다). 취소는 잡지 않는다.

        쿠버네티스 일시적 오류는 경고, 그 밖은 버그·권한 문제일 수 있어 스택을 담은 에러다.
        예외 메시지에 토큰은 실리지 않는다(노트북 클라이언트는 예외를 밖으로 내지 않는다).
        """
        try:
            await self._idle.check(workspace, host=host, token=token)
        except Exception as error:
            if is_transient_error(error):
                logger.warning(
                    "Workspace %s/%s 유휴 확인 실패(일시적), 다음 반영에 다시 본다: %s",
                    workspace.namespace,
                    workspace.name,
                    error,
                )
                return
            logger.exception(
                "Workspace %s/%s 유휴 확인 실패, 다음 반영에 다시 본다",
                workspace.namespace,
                workspace.name,
            )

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
        url: str | None,
    ) -> tuple[ReconcileOutcome, WorkspacePhase]:
        """5~6단계: 상태를 계산하고 지금 status와 다를 때만 쓴다. url은 소유 Tenant가 없으면 None.

        결과와 함께 계산한 phase를 돌려준다(유휴 확인 트리거가 쓴다).

        status를 쓴 뒤(CR이 남아 있으면) 사용 구간을 맞춘다. 구간 기록 실패는 반영을 막지 않는다.
        """
        # 상태 계산과 구간 기록이 같은 관찰 시각을 쓴다.
        now = self._clock.now()
        decision = compute_status(
            observation=observation,
            now=now,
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
            url=url,
        )
        if status != workspace.status:
            written = await self._workspaces.patch_status(
                namespace=workspace.namespace, name=workspace.name, status=status
            )
            if not written:
                return ReconcileOutcome.GONE, decision.phase
        if await self._record_usage_needs_retry(
            workspace, observation, phase=decision.phase, now=now
        ):
            # 일시적 DB 오류만 곧 다시 맞춘다. 그 밖의 실패는 다시 해도 같으니 원래 주기를 지킨다.
            return ReconcileOutcome.PENDING, decision.phase
        return _OUTCOMES[decision.phase], decision.phase

    async def _record_usage_needs_retry(
        self,
        workspace: Workspace,
        observation: WorkspaceObservation,
        *,
        phase: WorkspacePhase,
        now: datetime,
    ) -> bool:
        """사용 구간을 맞춘다. 일시적 DB 오류로 실패했으면 True(곧 다시 반영해 맞춘다).

        하위 리소스 반영과 status 쓰기는 이미 끝났다(PRD "과금 기록 실패가 클러스터 반영을 막지 않는다").
        일시적 DB 오류는 경고 한 줄이다. 그 밖은 버그일 수 있어 스택을 담은 에러이고, 짧은 주기로 다시 하면
        반영과 에러 로그만 늘어나므로 False(원래 주기)다. 취소는 잡지 않는다.
        """
        try:
            await self._metering.record(
                workspace=workspace,
                # 반영 시작 때 복사한 CR의 phase. 방금 쓴 status가 아니다.
                previous_phase=workspace.status.phase,
                phase=phase,
                tenant_found=observation.tenant_found,
                pods=observation.pods,
                now=now,
            )
        except Exception as error:
            if is_transient_db_error(error):
                logger.warning(
                    "Workspace %s/%s 사용 구간 기록 실패(일시적), %s초 뒤 재시도: %s",
                    workspace.namespace,
                    workspace.name,
                    self._settings.retry_s,
                    error,
                )
                return True
            logger.exception(
                "Workspace %s/%s 사용 구간 기록 실패, 다음 반영 주기에 다시 맞춘다",
                workspace.namespace,
                workspace.name,
            )
        return False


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
