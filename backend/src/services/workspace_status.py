"""`Workspace` 관찰 결과 → `phase`·`reason`. 입력만으로 결과가 정해지는 순수 함수 모듈이다.

기준은 `docs/011-component-operator-workspace/spec.md` "상태 계산"과 "Pod 실패 신호" 표다.
표를 바꾸면 이 모듈과 `tests/test_workspace_status.py`를 함께 고친다.
"""

from dataclasses import dataclass
from datetime import datetime, timedelta

from src.models.workspace_models import WorkspacePhase, WorkspaceReason
from src.repository.k8s_common import QUOTA_EXCEEDED_MESSAGE, QUOTA_NOT_READY_MESSAGE
from src.services.k8s_service import PodState, ReplicaSetState

# 컨테이너 대기 사유 → 실패 사유. 표에 없는 사유(`ContainerCreating` 등)는 정상 대기다.
_WAITING_REASONS: dict[str, WorkspaceReason] = {
    "ErrImagePull": WorkspaceReason.IMAGE_PULL_FAILED,
    "ImagePullBackOff": WorkspaceReason.IMAGE_PULL_FAILED,
    "InvalidImageName": WorkspaceReason.IMAGE_PULL_FAILED,
    "CrashLoopBackOff": WorkspaceReason.CRASH_LOOP,
    "CreateContainerConfigError": WorkspaceReason.INVALID_MANIFEST,
    "CreateContainerError": WorkspaceReason.INVALID_MANIFEST,
}

# 실패 신호가 여러 개일 때의 우선순위(SPEC "Pod 실패 신호" 표의 위쪽이 이긴다).
# ReplicaSet의 Quota 초과 → ReplicaSet의 그 밖의 거절 → 이미지 → 반복 종료 → 컨테이너 설정 → 배치 실패.
_SIGNAL_ORDER = (
    ("replica_set", WorkspaceReason.QUOTA_EXCEEDED),
    ("replica_set", WorkspaceReason.INVALID_MANIFEST),
    ("container", WorkspaceReason.IMAGE_PULL_FAILED),
    ("container", WorkspaceReason.CRASH_LOOP),
    ("container", WorkspaceReason.INVALID_MANIFEST),
    ("pod", WorkspaceReason.UNSCHEDULABLE),
)


@dataclass(frozen=True)
class WorkspaceObservation:
    """반영 한 번의 관찰·apply 결과. 상태 계산의 입력 전부다."""

    # 소유 Tenant가 있고 유저 네임스페이스다(아니면 `tenant_not_found`).
    tenant_found: bool
    # apply가 거절된 사유(`quota_exceeded`·`invalid_manifest`만, SPEC "apply 거절"). 거절되지 않았으면 None.
    apply_rejection: WorkspaceReason | None
    # 실효 replicas: apply가 성공했으면 렌더러 값, 건너뛰었으면 클러스터 Deployment 값, 둘 다 없으면 None.
    effective_replicas: int | None
    pods: tuple[PodState, ...]
    replica_sets: tuple[ReplicaSetState, ...]


@dataclass(frozen=True)
class StatusDecision:
    """계산 결과. reason은 `Failed`일 때만 있다."""

    phase: WorkspacePhase
    reason: WorkspaceReason | None = None


def compute_status(
    *,
    observation: WorkspaceObservation,
    now: datetime,
    unschedulable_timeout_s: float,
) -> StatusDecision:
    """SPEC "상태 계산" 표의 위에서부터 처음 맞는 행을 고른다. 이전 상태는 보지 않는다.

    now와 Pod의 `unschedulable_since`는 모두 UTC aware다(쿠버네티스 클라이언트와 `Clock`이 그렇게 준다).
    """
    if not observation.tenant_found:
        return StatusDecision(WorkspacePhase.FAILED, WorkspaceReason.TENANT_NOT_FOUND)
    if observation.apply_rejection is not None:
        return StatusDecision(WorkspacePhase.FAILED, observation.apply_rejection)
    # Stopped는 replicas 0이 반영된 시점이다. Pod가 종료 중이어도 기다리지 않는다.
    if observation.effective_replicas == 0:
        return StatusDecision(WorkspacePhase.STOPPED)
    live_pods = [pod for pod in observation.pods if not pod.terminating]
    # Ready Pod가 있으면 유저가 쓸 수 있으므로 실패 신호보다 먼저 본다.
    if any(pod.ready for pod in live_pods):
        return StatusDecision(WorkspacePhase.RUNNING)
    signal = _failure_signal(
        live_pods,
        observation.replica_sets,
        now=now,
        unschedulable_timeout_s=unschedulable_timeout_s,
    )
    if signal is not None:
        return StatusDecision(WorkspacePhase.FAILED, signal)
    # Deployment가 아직 없음, 생성·시작 중, Ready를 잃음.
    return StatusDecision(WorkspacePhase.PENDING)


def _failure_signal(
    live_pods: list[PodState],
    replica_sets: tuple[ReplicaSetState, ...],
    *,
    now: datetime,
    unschedulable_timeout_s: float,
) -> WorkspaceReason | None:
    """실패 신호 중 우선순위가 가장 높은 사유. 없으면 None."""
    found: set[tuple[str, WorkspaceReason]] = set()
    for rs in replica_sets:
        # replicas 0인 옛 ReplicaSet의 조건은 지금 상태와 무관하다.
        if rs.replicas >= 1 and rs.failure_message is not None:
            reason = _replica_failure_reason(rs.failure_message)
            if reason is not None:
                found.add(("replica_set", reason))
    timeout = timedelta(seconds=unschedulable_timeout_s)
    for pod in live_pods:
        for waiting in pod.waiting_reasons:
            if waiting in _WAITING_REASONS:
                found.add(("container", _WAITING_REASONS[waiting]))
        if (
            pod.unschedulable_since is not None
            and now - pod.unschedulable_since >= timeout
        ):
            found.add(("pod", WorkspaceReason.UNSCHEDULABLE))
    for key in _SIGNAL_ORDER:
        if key in found:
            return key[1]
    return None


def _replica_failure_reason(message: str) -> WorkspaceReason | None:
    """ReplicaSet `ReplicaFailure` 메시지 → 사유. Quota 준비 전은 곧 풀리므로 신호가 아니다."""
    if QUOTA_NOT_READY_MESSAGE in message:
        return None
    if QUOTA_EXCEEDED_MESSAGE in message:
        return WorkspaceReason.QUOTA_EXCEEDED
    # LimitRange·PSA 위반 등 클러스터가 Pod를 거절함.
    return WorkspaceReason.INVALID_MANIFEST
