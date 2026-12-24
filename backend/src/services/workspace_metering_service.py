"""workspace 사용 구간 기록: 반영 결과로 구간을 열고, 마지막 확인 시각을 올리고, 닫는다. operator만 쓴다.

기준은 `docs/016-component-metering/spec.md` "처리 흐름"(반영 끝·끝 시각·삭제·고아 구간 훑기)이다.
kopf를 import하지 않는다. 시작·끝 시각 판단은 모듈 수준의 순수 함수(`ready_start`, `end_time`)에 두고,
서비스는 저장소 호출만 고른다. 저장소 시각은 UTC·밀리초로 맞춰지므로 여기서는 맞추지 않는다.
"""

import logging
from collections.abc import Sequence
from datetime import datetime, timedelta

from src.core.clock import Clock
from src.core.operator_settings import OperatorSettings
from src.models.usage_segment_models import UsageEndReason, UsageSegment
from src.models.workspace_models import Workspace, WorkspacePhase
from src.repository.usage_segment_repository import UsageSegmentRepository
from src.repository.workspace_repository import WorkspaceRepository
from src.services.k8s_service import PodState

logger = logging.getLogger(__name__)

# 열린 구간을 닫는 phase와 끝 사유(SPEC "반영 끝" 표). `Running`은 열거나 확인하고, 없는 phase는 아무것도 안 한다.
_CLOSE_REASONS: dict[WorkspacePhase, UsageEndReason] = {
    WorkspacePhase.STOPPED: UsageEndReason.STOPPED,
    WorkspacePhase.FAILED: UsageEndReason.FAILED,
    WorkspacePhase.PENDING: UsageEndReason.INTERRUPTED,
}


def ready_start(pods: Sequence[PodState]) -> datetime | None:
    """지금 Ready인 Pod들이 Ready가 된 가장 이른 시각. Ready Pod가 없거나 하나라도 시각을 모르면 None.

    pods는 지워지는 중이 아닌 것만이다. None이면 부르는 쪽이 정한다(열 때는 지금, 확인 때는 끊김 판정 안 함).
    """
    times = [pod.ready_changed_at for pod in pods if pod.ready]
    if not times or any(t is None for t in times):
        return None
    return min(t for t in times if t is not None)


def end_time(
    *,
    previous_phase: WorkspacePhase | None,
    phase: WorkspacePhase,
    tenant_found: bool,
    pods: Sequence[PodState],
    last_seen_at: datetime,
    now: datetime,
) -> datetime | None:
    """`Running`을 벗어난 구간의 끝 시각(SPEC "끝 시각" 표, 위에서부터). None은 끝 모름(마지막 확인으로 닫힌다).

    pods는 지워지는 중이 아닌 것만이다. 유저에게 불리하지 않은 쪽(이르게)으로 정한다.
    """
    # 1. 이번 반영이 Running을 벗어나게 했고, operator가 쓸 수 없게 했다: 그때까지 쓸 수 있었으므로 지금.
    #    중지(replicas 0 반영), Ready Pod가 남아 있음(apply 거절), Pod를 관찰하지 않음(tenant_not_found).
    #    이전 phase가 이미 Running이 아니면(앞 반영의 닫기가 DB 오류로 실패함) 지금은 늦을 수 있어 넘어간다.
    if previous_phase is WorkspacePhase.RUNNING and (
        phase is WorkspacePhase.STOPPED
        or not tenant_found
        or any(pod.ready for pod in pods)
    ):
        return now
    # 2. 마지막으로 Ready를 본 때 이미 있던 Pod가 그 뒤 Ready를 잃었으면 그 전환 시각. 그 뒤에 생긴 Pod의
    #    Ready=False 시각은 실제 끝보다 늦어(옛 Pod가 사라진 뒤 생겼다) 증거로 쓰지 않는다. 가장 이른 것을 쓴다.
    lost = [
        pod.ready_changed_at
        for pod in pods
        if not pod.ready
        and pod.ready_changed_at is not None
        and pod.created_at is not None
        and pod.created_at <= last_seen_at
        and pod.ready_changed_at > last_seen_at
    ]
    if lost:
        return min(min(lost), now)
    # 3. Pod가 없음, 시각을 모름, 이미 전에 Running을 벗어남.
    return None


class WorkspaceMeteringService:
    """`Workspace` 하나의 사용 구간을 반영 결과에 맞추고, CR이 사라진 구간을 닫는다.

    DB·쿠버네티스 오류는 `record`·`close_deleted`에서 그대로 올린다(부르는 쪽이 반영을 막지 않게 가른다).
    """

    def __init__(
        self,
        *,
        segments: UsageSegmentRepository,
        workspaces: WorkspaceRepository,
        clock: Clock,
        settings: OperatorSettings,
    ) -> None:
        self._segments = segments
        self._workspaces = workspaces
        self._clock = clock
        self._settings = settings

    async def record(
        self,
        *,
        workspace: Workspace,
        previous_phase: WorkspacePhase | None,
        phase: WorkspacePhase,
        tenant_found: bool,
        pods: Sequence[PodState],
        now: datetime,
    ) -> None:
        """반영 끝(SPEC "반영 끝" 표). now는 상태 계산에 쓴 관찰 시각이다. pods는 관찰한 Pod 전부다."""
        alive = [pod for pod in pods if not pod.terminating]
        segment = await self._segments.get_open(workspace.uid)
        if phase is WorkspacePhase.RUNNING:
            await self._record_running(workspace, segment, alive, now)
            return
        reason = _CLOSE_REASONS.get(phase)
        if segment is None or reason is None:
            return
        # 유휴 자동 중지(annotation = 지금 generation)면 사유만 바꾼다. 끝 시각 규칙은 유저 중지와 같다
        # (`docs/034-component-idle-stop/spec.md` "중지 사유와 metering").
        if phase is WorkspacePhase.STOPPED and workspace.idle_stopped:
            reason = UsageEndReason.IDLE
        ended_at = end_time(
            previous_phase=previous_phase,
            phase=phase,
            tenant_found=tenant_found,
            pods=alive,
            last_seen_at=segment.last_seen_at,
            now=now,
        )
        await self._close(workspace, reason=reason, ended_at=ended_at)

    async def close_deleted(self, workspace: Workspace) -> None:
        """삭제로 닫는다. 끝은 CR의 `deletionTimestamp`(정리를 다시 해도 같고, operator가 꺼져 있었어도 정확하다).

        삭제 handler만 부르므로 `deletionTimestamp`가 늘 있다. 없으면 부르는 쪽의 버그라 경고를 남기고
        끝 모름(마지막 확인)으로 닫는다(더 청구하지 않는 쪽).
        """
        if workspace.deletion_timestamp is None:
            logger.warning(
                "Workspace %s/%s deletionTimestamp 없이 삭제로 닫는다(마지막 확인 시각을 쓴다)",
                workspace.namespace,
                workspace.name,
            )
        await self._close(
            workspace,
            reason=UsageEndReason.DELETED,
            ended_at=workspace.deletion_timestamp,
        )

    async def sweep(self) -> int:
        """CR이 사라진 열린 구간을 `interrupted`, 끝 모름으로 닫는다(SPEC "고아 구간 훑기"). 닫은 수를 돌려준다.

        마지막 확인이 훑기 주기보다 오래된 구간만 본다. 반영 중인 workspace는 반영 주기마다 확인 시각이
        올라가 빠진다(설정이 훑기 주기 ≥ 반영 주기 × 2를 지킨다). 구간 목록 조회 실패는 올리고,
        구간 하나의 실패는 경고 로그를 남기고 다음 구간으로 간다(다음 주기에 다시 본다).
        """
        stale_before = self._clock.now() - timedelta(
            seconds=self._settings.usage_sweep_interval_s
        )
        closed = 0
        for segment in await self._segments.list_open():
            if segment.last_seen_at >= stale_before:
                continue
            try:
                if await self._close_if_orphan(segment):
                    closed += 1
            except Exception:
                logger.warning(
                    "사용 구간 %s(workspace uid %s) 훑기 실패, 다음 주기에 다시 본다",
                    segment.id,
                    segment.workspace_uid,
                    exc_info=True,
                )
        return closed

    async def _record_running(
        self,
        workspace: Workspace,
        segment: UsageSegment | None,
        pods: Sequence[PodState],
        now: datetime,
    ) -> None:
        """`Running`: 없으면 열고, 있으면 마지막 확인을 올린다. 그 사이 Ready가 끊겼으면 닫고 다시 연다."""
        start = ready_start(pods)
        if segment is not None:
            # 지금 Ready인 Pod가 마지막 확인 뒤에 Ready가 됐다: 그 사이 Ready가 끊겼다
            # (operator가 꺼진 동안 Pod가 바뀜). 옛 구간은 끝을 모르므로 마지막 확인으로 닫는다.
            if start is None or start <= segment.last_seen_at:
                await self._segments.touch(workspace_uid=workspace.uid, seen_at=now)
                return
            await self._close(
                workspace, reason=UsageEndReason.INTERRUPTED, ended_at=None
            )
        # 시작을 모르면 지금으로 둔다(모르면 늦게: 유저에게 불리하지 않은 쪽).
        opened = await self._segments.open(
            workspace_uid=workspace.uid,
            owner_id=workspace.owner_id,
            workspace_name=workspace.name,
            size=workspace.spec.size,
            started_at=now if start is None else start,
            observed_at=now,
        )
        if opened is None:
            # 삭제로 이미 닫혔다(삭제와 겹쳐 돌던 반영). 다시 열지 않는다.
            logger.info(
                "Workspace %s/%s 삭제로 닫힌 사용 구간이라 열지 않는다",
                workspace.namespace,
                workspace.name,
            )
            return
        logger.info(
            "Workspace %s/%s 사용 구간을 연다(시작 %s)",
            workspace.namespace,
            workspace.name,
            opened.started_at.isoformat(),
        )

    async def _close(
        self,
        workspace: Workspace,
        *,
        reason: UsageEndReason,
        ended_at: datetime | None,
    ) -> None:
        """열린 구간을 닫는다. 이미 닫혔으면 아무것도 하지 않는다(저장소가 멱등)."""
        closed = await self._segments.close(
            workspace_uid=workspace.uid, reason=reason, ended_at=ended_at
        )
        if closed is not None and closed.ended_at is not None:
            logger.info(
                "Workspace %s/%s 사용 구간을 닫는다(%s, 끝 %s)",
                workspace.namespace,
                workspace.name,
                reason,
                closed.ended_at.isoformat(),
            )

    async def _close_if_orphan(self, segment: UsageSegment) -> bool:
        """구간의 CR이 없거나 uid가 다르면(같은 이름으로 다시 만듦) 닫는다. 닫았으면 True."""
        current = await self._workspaces.get(segment.owner_id, segment.workspace_name)
        if current is not None and current.uid == segment.workspace_uid:
            # CR이 있다(정리 중 포함). 그 workspace의 반영·삭제가 맞춘다.
            return False
        closed = await self._segments.close(
            workspace_uid=segment.workspace_uid,
            reason=UsageEndReason.INTERRUPTED,
            ended_at=None,
        )
        if closed is None:
            return False
        logger.info(
            "CR이 없는 사용 구간 %s(workspace uid %s)을 닫는다(끝 %s)",
            segment.id,
            segment.workspace_uid,
            None if closed.ended_at is None else closed.ended_at.isoformat(),
        )
        return True
