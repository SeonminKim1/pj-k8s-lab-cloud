"""WorkspaceMeteringService와 시각 판단 함수(`docs/016-component-metering/spec.md` "처리 흐름")."""

from dataclasses import replace
from datetime import UTC, datetime, timedelta

import pytest

from src.core.operator_settings import OperatorSettings
from src.models.usage_segment_models import UsageEndReason
from src.models.workspace_models import (
    Workspace,
    WorkspaceDesiredState,
    WorkspacePhase,
    WorkspaceSize,
    WorkspaceSpec,
)
from src.services.k8s_service import PodState
from src.services.workspace_metering_service import (
    WorkspaceMeteringService,
    end_time,
    ready_start,
)
from tests.fakes import FakeClock, FakeUsageSegmentRepository, FakeWorkspaceRepository

_T0 = datetime(2026, 12, 20, 9, 0, 0, tzinfo=UTC)
_MINUTE = timedelta(minutes=1)
_NOW = _T0 + 10 * _MINUTE
_SETTINGS = OperatorSettings(
    quota_cpu="2",
    quota_memory="4Gi",
    quota_storage="100Gi",
    quota_pvc=10,
    ingress_namespace="kube-system",
    ingress_pod_label=("app.kubernetes.io/name", "traefik"),
    reconcile_interval_s=60.0,
    retry_s=2.0,
    request_timeout_s=5.0,
    unschedulable_timeout_s=300.0,
    workspace_host_domain="127.0.0.1.sslip.io",
    workspace_url_scheme="http",
    workspace_url_port=8080,
    usage_sweep_interval_s=300.0,
)
_OWNER = "u1"
_SPEC = WorkspaceSpec(type="notebook", size=WorkspaceSize.MEDIUM)


def _pod(
    *,
    ready: bool,
    changed: datetime | None,
    created: datetime | None = _T0,
    terminating: bool = False,
) -> PodState:
    return PodState(
        terminating=terminating,
        ready=ready,
        waiting_reasons=(),
        unschedulable_since=None,
        ready_changed_at=changed,
        created_at=created,
    )


@pytest.fixture
def workspaces() -> FakeWorkspaceRepository:
    return FakeWorkspaceRepository()


@pytest.fixture
def workspace(workspaces: FakeWorkspaceRepository) -> Workspace:
    return workspaces.put(owner_id=_OWNER, name="nb", spec=_SPEC)


@pytest.fixture
def segments() -> FakeUsageSegmentRepository:
    return FakeUsageSegmentRepository()


@pytest.fixture
def clock() -> FakeClock:
    return FakeClock(_NOW)


@pytest.fixture
def service(
    segments: FakeUsageSegmentRepository,
    workspaces: FakeWorkspaceRepository,
    clock: FakeClock,
) -> WorkspaceMeteringService:
    return WorkspaceMeteringService(
        segments=segments, workspaces=workspaces, clock=clock, settings=_SETTINGS
    )


# --- Ready 시작 ---


# 지금 Ready인 Pod들의 Ready 전환 시각 중 가장 이른 것. Ready가 아닌 Pod는 보지 않는다.
def test_ready_start_earliest_ready_pod() -> None:
    pods = [
        _pod(ready=True, changed=_T0 + 2 * _MINUTE),
        _pod(ready=True, changed=_T0 + _MINUTE),
        _pod(ready=False, changed=_T0),
    ]
    assert ready_start(pods) == _T0 + _MINUTE


# Ready Pod가 없거나, 하나라도 시각을 모르면 None(부르는 쪽이 정한다).
@pytest.mark.parametrize(
    "pods",
    [
        [],
        [_pod(ready=False, changed=_T0)],
        [_pod(ready=True, changed=_T0), _pod(ready=True, changed=None)],
    ],
)
def test_ready_start_unknown(pods: list[PodState]) -> None:
    assert ready_start(pods) is None


# --- 끝 시각 ---


def _end(
    *,
    previous: WorkspacePhase | None = WorkspacePhase.RUNNING,
    phase: WorkspacePhase = WorkspacePhase.PENDING,
    tenant_found: bool = True,
    pods: list[PodState] | None = None,
    last_seen: datetime = _T0 + 5 * _MINUTE,
) -> datetime | None:
    return end_time(
        previous_phase=previous,
        phase=phase,
        tenant_found=tenant_found,
        pods=pods or [],
        last_seen_at=last_seen,
        now=_NOW,
    )


# 1행: 이번 반영이 Running을 벗어나게 했고 operator가 쓸 수 없게 함 → 지금.
# 중지(Pod가 이미 목록에서 빠져도), Ready Pod가 남은 Failed(apply 거절), Pod를 관찰하지 않음(tenant_not_found).
@pytest.mark.parametrize(
    ("phase", "tenant_found", "pods"),
    [
        (WorkspacePhase.STOPPED, True, []),
        (WorkspacePhase.FAILED, True, [_pod(ready=True, changed=_T0)]),
        (WorkspacePhase.FAILED, False, []),
    ],
)
def test_end_now_when_operator_made_unusable(
    phase: WorkspacePhase, tenant_found: bool, pods: list[PodState]
) -> None:
    assert _end(phase=phase, tenant_found=tenant_found, pods=pods) == _NOW


# 이전 phase가 이미 Running이 아니면(앞 반영의 닫기가 DB 오류로 실패함) 지금은 늦을 수 있어 1행을 쓰지 않는다.
@pytest.mark.parametrize("previous", [WorkspacePhase.FAILED, None])
def test_end_not_now_when_left_running_earlier(
    previous: WorkspacePhase | None,
) -> None:
    pods = [_pod(ready=True, changed=_T0)]
    assert _end(previous=previous, phase=WorkspacePhase.FAILED, pods=pods) is None
    assert _end(previous=previous, phase=WorkspacePhase.STOPPED) is None


# 2행: 마지막 확인 전에 있던 Pod가 그 뒤 Ready를 잃은 시각. 여럿이면 가장 이른 것.
def test_end_ready_lost_time() -> None:
    pods = [
        _pod(ready=False, changed=_T0 + 8 * _MINUTE),
        _pod(ready=False, changed=_T0 + 7 * _MINUTE),
    ]
    assert _end(pods=pods) == _T0 + 7 * _MINUTE


# 2행: Ready를 잃은 시각이 지금보다 늦으면(시계 차이) 지금.
def test_end_ready_lost_after_now() -> None:
    pods = [_pod(ready=False, changed=_NOW + _MINUTE)]
    assert _end(pods=pods) == _NOW


# 2행의 증거가 아님: 마지막 확인 뒤에 생긴 Pod(Recreate가 옛 Pod가 사라진 뒤 띄운 것), Ready를 잃은 것이
# 마지막 확인 이전(이미 청구 안 함), 시각을 모름 → 끝 모름.
@pytest.mark.parametrize(
    "pod",
    [
        _pod(ready=False, changed=_T0 + 8 * _MINUTE, created=_T0 + 6 * _MINUTE),
        _pod(ready=False, changed=_T0 + 4 * _MINUTE),
        _pod(ready=False, changed=None),
        _pod(ready=False, changed=_T0 + 8 * _MINUTE, created=None),
    ],
)
def test_end_unknown_without_evidence(pod: PodState) -> None:
    assert _end(pods=[pod]) is None


# 3행: Pod가 없으면 끝 모름(저장소가 마지막 확인으로 닫는다).
def test_end_unknown_without_pods() -> None:
    assert _end() is None


# --- 반영 끝 ---


async def _record(
    service: WorkspaceMeteringService,
    workspace: Workspace,
    *,
    phase: WorkspacePhase,
    previous: WorkspacePhase | None = WorkspacePhase.RUNNING,
    pods: list[PodState] | None = None,
    tenant_found: bool = True,
) -> None:
    await service.record(
        workspace=workspace,
        previous_phase=previous,
        phase=phase,
        tenant_found=tenant_found,
        pods=pods or [],
        now=_NOW,
    )


# Running이고 열린 구간이 없으면 연다. 시작은 Ready 전환 시각, 관찰 시각은 지금, 크기는 spec.
async def test_running_opens(
    service: WorkspaceMeteringService,
    segments: FakeUsageSegmentRepository,
    workspace: Workspace,
) -> None:
    pods = [_pod(ready=True, changed=_T0 + 9 * _MINUTE)]
    await _record(service, workspace, phase=WorkspacePhase.RUNNING, pods=pods)

    [opened] = segments.segments
    assert opened.is_open
    assert (opened.started_at, opened.last_seen_at) == (_T0 + 9 * _MINUTE, _NOW)
    assert opened.size is WorkspaceSize.MEDIUM
    assert (opened.owner_id, opened.workspace_name) == (_OWNER, "nb")
    assert opened.workspace_uid == workspace.uid


# Ready 시각을 모르면 지금부터 연다(모르면 늦게).
async def test_running_opens_now_when_start_unknown(
    service: WorkspaceMeteringService,
    segments: FakeUsageSegmentRepository,
    workspace: Workspace,
) -> None:
    pods = [_pod(ready=True, changed=None)]
    await _record(service, workspace, phase=WorkspacePhase.RUNNING, pods=pods)
    assert segments.segments[0].started_at == _NOW


# 열린 구간이 있고 Ready 시작이 마지막 확인 이전이면(같은 Pod가 계속 Ready) 마지막 확인만 올린다.
# Ready 시작을 모를 때도 끊김을 판정하지 않고 올린다.
@pytest.mark.parametrize("changed", [_T0, _T0 + 5 * _MINUTE, None])
async def test_running_touches(
    service: WorkspaceMeteringService,
    segments: FakeUsageSegmentRepository,
    workspace: Workspace,
    changed: datetime | None,
) -> None:
    segments.put(
        workspace_uid=workspace.uid, started_at=_T0, last_seen_at=_T0 + 5 * _MINUTE
    )
    pods = [_pod(ready=True, changed=changed)]
    await _record(service, workspace, phase=WorkspacePhase.RUNNING, pods=pods)

    assert segments.names() == ["get_open", "touch"]
    [segment] = segments.segments
    assert segment.last_seen_at == _NOW


# Ready 시작이 마지막 확인 뒤면 그 사이 Ready가 끊겼다(operator가 꺼진 동안 Pod가 바뀜).
# 옛 구간은 끝 모름(마지막 확인)으로 interrupted 닫고, 새 Pod의 Ready 시각으로 새로 연다.
async def test_running_reopens_after_gap(
    service: WorkspaceMeteringService,
    segments: FakeUsageSegmentRepository,
    workspace: Workspace,
) -> None:
    segments.put(
        workspace_uid=workspace.uid, started_at=_T0, last_seen_at=_T0 + 2 * _MINUTE
    )
    pods = [_pod(ready=True, changed=_T0 + 8 * _MINUTE)]
    await _record(service, workspace, phase=WorkspacePhase.RUNNING, pods=pods)

    old, new = segments.segments
    assert (old.end_reason, old.ended_at) == (
        UsageEndReason.INTERRUPTED,
        _T0 + 2 * _MINUTE,
    )
    assert new.is_open
    assert new.started_at == _T0 + 8 * _MINUTE


# Failed로 닫힌 뒤 회복하면, Failed 동안 살아 있던 Pod의 옛 Ready 시각이 아니라 관찰 시각부터 새로 연다
# (저장소의 열기 규칙. 서비스는 Ready 시각과 관찰 시각을 함께 넘긴다).
async def test_running_after_failed_opens_from_now(
    service: WorkspaceMeteringService,
    segments: FakeUsageSegmentRepository,
    workspace: Workspace,
) -> None:
    segments.put(
        workspace_uid=workspace.uid,
        started_at=_T0,
        ended_at=_T0 + 2 * _MINUTE,
        end_reason=UsageEndReason.FAILED,
    )
    pods = [_pod(ready=True, changed=_T0 + _MINUTE)]
    await _record(
        service,
        workspace,
        phase=WorkspacePhase.RUNNING,
        previous=WorkspacePhase.FAILED,
        pods=pods,
    )

    assert segments.segments[-1].is_open
    assert segments.segments[-1].started_at == _NOW


# 삭제로 이미 닫혔으면(삭제와 겹쳐 돌던 반영) 열지 않고 오류도 내지 않는다.
async def test_running_after_deleted_does_not_open(
    service: WorkspaceMeteringService,
    segments: FakeUsageSegmentRepository,
    workspace: Workspace,
) -> None:
    segments.put(
        workspace_uid=workspace.uid,
        started_at=_T0,
        ended_at=_T0 + _MINUTE,
        end_reason=UsageEndReason.DELETED,
    )
    pods = [_pod(ready=True, changed=_T0)]
    await _record(service, workspace, phase=WorkspacePhase.RUNNING, pods=pods)
    assert len(segments.segments) == 1


# Running을 벗어나면 phase별 사유로 닫는다. 끝 시각은 끝 시각 표대로(여기서는 1행 지금, 2행 전환 시각).
@pytest.mark.parametrize(
    ("phase", "pods", "reason", "ended"),
    [
        (WorkspacePhase.STOPPED, [], UsageEndReason.STOPPED, _NOW),
        (
            WorkspacePhase.FAILED,
            [_pod(ready=True, changed=_T0)],
            UsageEndReason.FAILED,
            _NOW,
        ),
        (
            WorkspacePhase.PENDING,
            [_pod(ready=False, changed=_T0 + 7 * _MINUTE)],
            UsageEndReason.INTERRUPTED,
            _T0 + 7 * _MINUTE,
        ),
    ],
)
async def test_leaving_running_closes(
    service: WorkspaceMeteringService,
    segments: FakeUsageSegmentRepository,
    workspace: Workspace,
    phase: WorkspacePhase,
    pods: list[PodState],
    reason: UsageEndReason,
    ended: datetime,
) -> None:
    segments.put(
        workspace_uid=workspace.uid, started_at=_T0, last_seen_at=_T0 + 5 * _MINUTE
    )
    await _record(service, workspace, phase=phase, pods=pods)

    [segment] = segments.segments
    assert (segment.end_reason, segment.ended_at) == (reason, ended)


def _stopped(workspace: Workspace, *, idle_generation: int | None) -> Workspace:
    """중지된 CR. 유휴 자동 중지 annotation 값(그 patch로 오른 generation)을 정한다."""
    spec = workspace.spec.model_copy(
        update={"desired_state": WorkspaceDesiredState.STOPPED}
    )
    return workspace.model_copy(
        update={
            "spec": spec,
            "generation": 3,
            "idle_stopped_generation": idle_generation,
        }
    )


# 유휴 자동 중지(annotation = 지금 generation)로 Stopped가 되면 `idle`로 닫는다. 끝 시각 규칙은 같다.
# annotation이 어긋나면(그 뒤 유저가 시작·중지함) 또는 없으면 유저 중지 `stopped`다.
@pytest.mark.parametrize(
    ("idle_generation", "reason"),
    [
        (3, UsageEndReason.IDLE),
        (2, UsageEndReason.STOPPED),
        (None, UsageEndReason.STOPPED),
    ],
)
async def test_stopped_reason_idle(
    service: WorkspaceMeteringService,
    segments: FakeUsageSegmentRepository,
    workspace: Workspace,
    idle_generation: int | None,
    reason: UsageEndReason,
) -> None:
    segments.put(
        workspace_uid=workspace.uid, started_at=_T0, last_seen_at=_T0 + 5 * _MINUTE
    )
    stopped = _stopped(workspace, idle_generation=idle_generation)
    await _record(service, stopped, phase=WorkspacePhase.STOPPED)

    [segment] = segments.segments
    assert (segment.end_reason, segment.ended_at) == (reason, _NOW)


# 앞 반영의 닫기가 실패해 이전 phase가 이미 Stopped여도 사유는 `idle`이다(끝은 모름 → 마지막 확인).
async def test_stopped_reason_idle_when_already_stopped(
    service: WorkspaceMeteringService,
    segments: FakeUsageSegmentRepository,
    workspace: Workspace,
) -> None:
    segments.put(
        workspace_uid=workspace.uid, started_at=_T0, last_seen_at=_T0 + 5 * _MINUTE
    )
    stopped = _stopped(workspace, idle_generation=3)
    await _record(
        service, stopped, phase=WorkspacePhase.STOPPED, previous=WorkspacePhase.STOPPED
    )

    [segment] = segments.segments
    assert (segment.end_reason, segment.ended_at) == (
        UsageEndReason.IDLE,
        _T0 + 5 * _MINUTE,
    )


# 유휴 자동 중지 뒤라도 이번 phase가 Failed면 사유는 `failed`다(사유를 바꾸는 것은 Stopped뿐).
async def test_idle_stopped_but_failed(
    service: WorkspaceMeteringService,
    segments: FakeUsageSegmentRepository,
    workspace: Workspace,
) -> None:
    segments.put(workspace_uid=workspace.uid, started_at=_T0)
    stopped = _stopped(workspace, idle_generation=3)
    await _record(service, stopped, phase=WorkspacePhase.FAILED, tenant_found=False)
    assert segments.segments[0].end_reason is UsageEndReason.FAILED


# tenant_not_found(Pod를 관찰하지 않음)로 Failed가 되면 지금으로 닫는다.
async def test_tenant_not_found_closes_now(
    service: WorkspaceMeteringService,
    segments: FakeUsageSegmentRepository,
    workspace: Workspace,
) -> None:
    segments.put(workspace_uid=workspace.uid, started_at=_T0)
    await _record(service, workspace, phase=WorkspacePhase.FAILED, tenant_found=False)
    assert segments.segments[0].ended_at == _NOW


# 지워지는 중인 Pod는 보지 않는다: 종료 중인 Ready Pod가 있어도 "Ready Pod가 남음"(1행)이 아니다.
async def test_terminating_pods_ignored(
    service: WorkspaceMeteringService,
    segments: FakeUsageSegmentRepository,
    workspace: Workspace,
) -> None:
    segments.put(
        workspace_uid=workspace.uid, started_at=_T0, last_seen_at=_T0 + 5 * _MINUTE
    )
    pods = [_pod(ready=True, changed=_T0, terminating=True)]
    await _record(service, workspace, phase=WorkspacePhase.PENDING, pods=pods)

    # 끝 모름 → 마지막 확인으로 닫힌다.
    assert segments.segments[0].ended_at == _T0 + 5 * _MINUTE


# 열린 구간이 없으면 Running이 아닐 때 아무것도 하지 않는다(조회만).
@pytest.mark.parametrize(
    "phase", [WorkspacePhase.STOPPED, WorkspacePhase.FAILED, WorkspacePhase.PENDING]
)
async def test_not_running_without_open_segment(
    service: WorkspaceMeteringService,
    segments: FakeUsageSegmentRepository,
    workspace: Workspace,
    phase: WorkspacePhase,
) -> None:
    await _record(service, workspace, phase=phase)
    assert segments.names() == ["get_open"]


# DB 오류는 그대로 올린다(부르는 쪽이 반영을 막지 않게 가른다).
async def test_record_raises_db_error(
    service: WorkspaceMeteringService,
    segments: FakeUsageSegmentRepository,
    workspace: Workspace,
) -> None:
    segments.error = RuntimeError("db down")
    with pytest.raises(RuntimeError):
        await _record(service, workspace, phase=WorkspacePhase.RUNNING)


# --- 삭제 ---


# 삭제는 CR의 deletionTimestamp로 deleted 닫는다. 열린 구간이 없으면 아무것도 하지 않는다(멱등).
async def test_close_deleted(
    service: WorkspaceMeteringService,
    segments: FakeUsageSegmentRepository,
    workspace: Workspace,
) -> None:
    deleting = workspace.model_copy(
        update={"deleting": True, "deletion_timestamp": _T0 + 3 * _MINUTE}
    )
    segments.put(workspace_uid=workspace.uid, started_at=_T0)

    await service.close_deleted(deleting)
    await service.close_deleted(deleting)

    [segment] = segments.segments
    assert (segment.end_reason, segment.ended_at) == (
        UsageEndReason.DELETED,
        _T0 + 3 * _MINUTE,
    )


# 삭제 닫기의 DB 오류는 올린다(finalizer가 남는다).
async def test_close_deleted_raises(
    service: WorkspaceMeteringService,
    segments: FakeUsageSegmentRepository,
    workspace: Workspace,
) -> None:
    segments.error = RuntimeError("db down")
    with pytest.raises(RuntimeError):
        await service.close_deleted(workspace)


# --- 고아 구간 훑기 ---


# 마지막 확인이 훑기 주기(300초)보다 오래된 구간만 본다. CR이 없거나 uid가 다르면 끝 모름으로
# interrupted 닫고, CR이 있으면(정리 중 포함) 건드리지 않는다. 닫은 수를 돌려준다.
async def test_sweep(
    service: WorkspaceMeteringService,
    segments: FakeUsageSegmentRepository,
    workspaces: FakeWorkspaceRepository,
    workspace: Workspace,
) -> None:
    stale = _NOW - 6 * _MINUTE
    recent = _NOW - 4 * _MINUTE
    workspaces.put(owner_id=_OWNER, name="renamed", spec=_SPEC)
    gone = segments.put(
        workspace_uid="uid-gone",
        workspace_name="gone",
        started_at=_T0,
        last_seen_at=stale,
    )
    recreated = segments.put(
        workspace_uid="uid-old",
        workspace_name="renamed",
        started_at=_T0,
        last_seen_at=stale,
    )
    alive = segments.put(
        workspace_uid=workspace.uid,
        workspace_name="nb",
        started_at=_T0,
        last_seen_at=stale,
    )
    fresh = segments.put(
        workspace_uid="uid-fresh",
        workspace_name="fresh",
        started_at=_T0,
        last_seen_at=recent,
    )

    assert await service.sweep() == 2

    by_uid = {s.workspace_uid: s for s in segments.segments}
    assert by_uid[gone.workspace_uid].end_reason is UsageEndReason.INTERRUPTED
    assert by_uid[gone.workspace_uid].ended_at == stale
    assert by_uid[recreated.workspace_uid].end_reason is UsageEndReason.INTERRUPTED
    assert by_uid[alive.workspace_uid].is_open
    # 오래되지 않은 구간은 CR을 조회하지도 않는다.
    assert by_uid[fresh.workspace_uid].is_open
    assert workspaces.calls.count("get") == 3


# 구간 하나가 실패해도 나머지를 계속한다.
async def test_sweep_continues_after_failure(
    service: WorkspaceMeteringService,
    segments: FakeUsageSegmentRepository,
) -> None:
    stale = _NOW - 6 * _MINUTE
    segments.put(
        workspace_uid="uid-a", workspace_name="a", started_at=_T0, last_seen_at=stale
    )
    segments.put(
        workspace_uid="uid-b", workspace_name="b", started_at=_T0, last_seen_at=stale
    )
    segments.close_errors["uid-a"] = RuntimeError("db down")

    assert await service.sweep() == 1
    assert [s.is_open for s in segments.segments] == [True, False]


# 구간 목록을 읽지 못하면 올린다(훑기 반복이 경고를 남기고 다음 주기에 다시 한다).
async def test_sweep_raises_when_listing_fails(
    service: WorkspaceMeteringService, segments: FakeUsageSegmentRepository
) -> None:
    segments.error = RuntimeError("db down")
    with pytest.raises(RuntimeError):
        await service.sweep()


# 훑기 기준은 설정의 주기를 따른다.
async def test_sweep_uses_interval(
    segments: FakeUsageSegmentRepository,
    workspaces: FakeWorkspaceRepository,
    clock: FakeClock,
) -> None:
    service = WorkspaceMeteringService(
        segments=segments,
        workspaces=workspaces,
        clock=clock,
        settings=replace(_SETTINGS, usage_sweep_interval_s=120.0),
    )
    segments.put(
        workspace_uid="uid-a",
        workspace_name="a",
        started_at=_T0,
        last_seen_at=_NOW - 3 * _MINUTE,
    )
    assert await service.sweep() == 1


# deletionTimestamp가 없으면(부르는 쪽의 버그) 경고를 남기고 마지막 확인으로 닫는다(더 청구하지 않는다).
async def test_close_deleted_without_timestamp(
    service: WorkspaceMeteringService,
    segments: FakeUsageSegmentRepository,
    workspace: Workspace,
    caplog: pytest.LogCaptureFixture,
) -> None:
    segments.put(
        workspace_uid=workspace.uid, started_at=_T0, last_seen_at=_T0 + 4 * _MINUTE
    )
    await service.close_deleted(workspace)

    assert segments.segments[0].ended_at == _T0 + 4 * _MINUTE
    assert "deletionTimestamp" in caplog.text
