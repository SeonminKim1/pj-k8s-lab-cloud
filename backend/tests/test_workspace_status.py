"""상태 계산: `docs/011-component-operator-workspace/spec.md` "상태 계산"·"Pod 실패 신호" 표의 행마다 확인한다."""

from dataclasses import replace
from datetime import UTC, datetime, timedelta

import pytest

from src.models.workspace_models import WorkspacePhase, WorkspaceReason
from src.services.k8s_service import PodState, ReplicaSetState
from src.services.workspace_status import (
    StatusDecision,
    WorkspaceObservation,
    compute_status,
)

NOW = datetime(2026, 12, 18, 12, 0, tzinfo=UTC)
TIMEOUT_S = 300.0

# 기본 관찰: Tenant 있음, apply 성공, replicas 1, Pod·ReplicaSet 없음(→ Pending).
BASE = WorkspaceObservation(
    tenant_found=True,
    apply_rejection=None,
    effective_replicas=1,
    pods=(),
    replica_sets=(),
)


def _pod(
    *,
    ready: bool = False,
    terminating: bool = False,
    waiting: tuple[str, ...] = (),
    unschedulable_for_s: float | None = None,
) -> PodState:
    since = (
        None
        if unschedulable_for_s is None
        else NOW - timedelta(seconds=unschedulable_for_s)
    )
    return PodState(
        terminating=terminating,
        ready=ready,
        waiting_reasons=waiting,
        unschedulable_since=since,
    )


def _rs(message: str | None, replicas: int = 1) -> ReplicaSetState:
    return ReplicaSetState(replicas=replicas, failure_message=message)


def _status(observation: WorkspaceObservation) -> StatusDecision:
    return compute_status(
        observation=observation, now=NOW, unschedulable_timeout_s=TIMEOUT_S
    )


def _failed(reason: WorkspaceReason) -> StatusDecision:
    return StatusDecision(WorkspacePhase.FAILED, reason)


RUNNING = StatusDecision(WorkspacePhase.RUNNING)
STOPPED = StatusDecision(WorkspacePhase.STOPPED)
PENDING = StatusDecision(WorkspacePhase.PENDING)


# --- 상태 표: 행마다 하나, 그리고 위 행이 아래 행보다 먼저임을 확인한다 ---


# 1행: 소유 Tenant가 없으면 다른 관찰과 상관없이 tenant_not_found.
def test_row1_tenant_not_found() -> None:
    observation = replace(
        BASE,
        tenant_found=False,
        apply_rejection=WorkspaceReason.QUOTA_EXCEEDED,
        effective_replicas=0,
        pods=(_pod(ready=True),),
    )
    assert _status(observation) == _failed(WorkspaceReason.TENANT_NOT_FOUND)


# 2행: apply 거절은 replicas 0·Ready Pod보다 먼저다.
@pytest.mark.parametrize(
    "reason", [WorkspaceReason.QUOTA_EXCEEDED, WorkspaceReason.INVALID_MANIFEST]
)
def test_row2_apply_rejected(reason: WorkspaceReason) -> None:
    observation = replace(
        BASE, apply_rejection=reason, effective_replicas=0, pods=(_pod(ready=True),)
    )
    assert _status(observation) == _failed(reason)


# 3행: 실효 replicas 0이면 Stopped. 4행(Ready Pod)·5행(실패 신호)보다 먼저다.
# replicas 0을 apply한 직후에는 아직 종료가 시작되지 않은 Ready Pod가 남을 수 있다.
def test_row3_stopped() -> None:
    observation = replace(
        BASE,
        effective_replicas=0,
        pods=(_pod(ready=True), _pod(waiting=("CrashLoopBackOff",))),
        replica_sets=(_rs("exceeded quota: user-quota"),),
    )
    assert _status(observation) == STOPPED


# 4행: 종료 중이 아닌 Ready Pod가 있으면 Running. 실패 신호보다 먼저다.
def test_row4_running() -> None:
    observation = replace(
        BASE,
        pods=(_pod(ready=True), _pod(waiting=("ImagePullBackOff",))),
        replica_sets=(_rs("exceeded quota: user-quota"),),
    )
    assert _status(observation) == RUNNING


# 4행의 경계: 종료 중인 Ready Pod는 쓸 수 없으므로 Running이 아니다.
def test_terminating_ready_pod_is_not_running() -> None:
    observation = replace(BASE, pods=(_pod(ready=True, terminating=True),))
    assert _status(observation) == PENDING


# 6행: Deployment가 없음(실효 replicas 없음), 생성 중, Ready를 잃음은 Pending.
@pytest.mark.parametrize(
    "observation",
    [
        replace(BASE, effective_replicas=None),
        replace(BASE, pods=(_pod(waiting=("ContainerCreating",)),)),
        replace(BASE, pods=(_pod(),)),
    ],
    ids=["no-deployment", "creating", "lost-ready"],
)
def test_row6_pending(observation: WorkspaceObservation) -> None:
    assert _status(observation) == PENDING


# --- 실패 신호 표(5행): 행마다 하나 ---


@pytest.mark.parametrize(
    ("observation", "reason"),
    [
        (
            replace(
                BASE,
                replica_sets=(
                    _rs('pods "nb-x" is forbidden: exceeded quota: user-quota'),
                ),
            ),
            WorkspaceReason.QUOTA_EXCEEDED,
        ),
        (
            replace(
                BASE,
                replica_sets=(
                    _rs(
                        'pods "nb-x" is forbidden: violates PodSecurity "restricted:latest"'
                    ),
                ),
            ),
            WorkspaceReason.INVALID_MANIFEST,
        ),
        (
            replace(BASE, pods=(_pod(waiting=("ErrImagePull",)),)),
            WorkspaceReason.IMAGE_PULL_FAILED,
        ),
        (
            replace(BASE, pods=(_pod(waiting=("ImagePullBackOff",)),)),
            WorkspaceReason.IMAGE_PULL_FAILED,
        ),
        (
            replace(BASE, pods=(_pod(waiting=("InvalidImageName",)),)),
            WorkspaceReason.IMAGE_PULL_FAILED,
        ),
        (
            replace(BASE, pods=(_pod(waiting=("CrashLoopBackOff",)),)),
            WorkspaceReason.CRASH_LOOP,
        ),
        (
            replace(BASE, pods=(_pod(waiting=("CreateContainerConfigError",)),)),
            WorkspaceReason.INVALID_MANIFEST,
        ),
        (
            replace(BASE, pods=(_pod(waiting=("CreateContainerError",)),)),
            WorkspaceReason.INVALID_MANIFEST,
        ),
        (
            replace(BASE, pods=(_pod(unschedulable_for_s=TIMEOUT_S),)),
            WorkspaceReason.UNSCHEDULABLE,
        ),
    ],
    ids=[
        "rs-quota",
        "rs-other",
        "err-image-pull",
        "image-pull-backoff",
        "invalid-image",
        "crash-loop",
        "config-error",
        "create-error",
        "unschedulable",
    ],
)
def test_failure_signals(
    observation: WorkspaceObservation, reason: WorkspaceReason
) -> None:
    assert _status(observation) == _failed(reason)


# 여러 신호가 겹치면 표의 위쪽이 이긴다.
@pytest.mark.parametrize(
    ("pods", "replica_sets", "reason"),
    [
        (
            (_pod(waiting=("ImagePullBackOff",)),),
            (_rs("violates PodSecurity"), _rs("exceeded quota: q")),
            WorkspaceReason.QUOTA_EXCEEDED,
        ),
        (
            (_pod(waiting=("ImagePullBackOff",)),),
            (_rs("violates PodSecurity"),),
            WorkspaceReason.INVALID_MANIFEST,
        ),
        (
            (_pod(waiting=("CrashLoopBackOff", "ErrImagePull")),),
            (),
            WorkspaceReason.IMAGE_PULL_FAILED,
        ),
        (
            (
                _pod(waiting=("CreateContainerError",)),
                _pod(waiting=("CrashLoopBackOff",)),
            ),
            (),
            WorkspaceReason.CRASH_LOOP,
        ),
        (
            (
                _pod(
                    waiting=("CreateContainerError",), unschedulable_for_s=TIMEOUT_S * 2
                ),
            ),
            (),
            WorkspaceReason.INVALID_MANIFEST,
        ),
    ],
)
def test_signal_priority(
    pods: tuple[PodState, ...],
    replica_sets: tuple[ReplicaSetState, ...],
    reason: WorkspaceReason,
) -> None:
    observation = replace(BASE, pods=pods, replica_sets=replica_sets)
    assert _status(observation) == _failed(reason)


# --- 경계 ---


# 배치 실패는 시간이 차기 전에는 신호가 아니다(경계값: 같으면 신호).
def test_unschedulable_before_timeout() -> None:
    observation = replace(BASE, pods=(_pod(unschedulable_for_s=TIMEOUT_S - 1),))
    assert _status(observation) == PENDING


# Quota 준비 전 메시지는 일시적이라 신호가 아니다.
def test_quota_not_ready_is_not_a_signal() -> None:
    observation = replace(
        BASE, replica_sets=(_rs("status unknown for quota: user-quota"),)
    )
    assert _status(observation) == PENDING


# replicas 0인 옛 ReplicaSet의 조건과 종료 중인 Pod의 대기 사유는 보지 않는다.
def test_ignores_scaled_down_replica_sets_and_terminating_pods() -> None:
    observation = replace(
        BASE,
        pods=(
            _pod(
                terminating=True,
                waiting=("CrashLoopBackOff",),
                unschedulable_for_s=TIMEOUT_S * 2,
            ),
        ),
        replica_sets=(_rs("exceeded quota: q", replicas=0),),
    )
    assert _status(observation) == PENDING


# ReplicaFailure 조건이 없는 ReplicaSet은 신호가 아니다.
def test_replica_set_without_failure() -> None:
    observation = replace(BASE, replica_sets=(_rs(None),))
    assert _status(observation) == PENDING
