"""WorkspaceIdleService(`docs/034-component-idle-stop/spec.md` "처리 흐름" 3~7단계)."""

import logging
from dataclasses import replace
from datetime import UTC, datetime, timedelta

import pytest

from src.core.operator_settings import OperatorSettings
from src.models.workspace_models import (
    Workspace,
    WorkspaceDesiredState,
    WorkspaceSize,
    WorkspaceSpec,
)
from src.services.workspace_idle_service import WorkspaceIdleService
from tests.fakes import FakeClock, FakeNotebookService, FakeWorkspaceRepository

_NOW = datetime(2026, 12, 24, 12, 0, 0, tzinfo=UTC)
_TIMEOUT_S = 1800.0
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
    idle_timeout_s=_TIMEOUT_S,
)
_OWNER = "u1"
_HOST = "w0123456789abcdef.127.0.0.1.sslip.io"
_TOKEN = "secret-notebook-token-value"
_SPEC = WorkspaceSpec(type="notebook", size=WorkspaceSize.SMALL)
_IDLE_SINCE = _NOW - timedelta(seconds=_TIMEOUT_S)
_IDLE_STATUS = {"kernels": 0, "last_activity": _IDLE_SINCE.isoformat()}
_ACTIVE_STATUS = {"kernels": 0, "last_activity": _NOW.isoformat()}
_KERNELS_STATUS = {"kernels": 2, "last_activity": _IDLE_SINCE.isoformat()}


@pytest.fixture
def workspaces() -> FakeWorkspaceRepository:
    return FakeWorkspaceRepository()


@pytest.fixture
def workspace(workspaces: FakeWorkspaceRepository) -> Workspace:
    return workspaces.put(
        owner_id=_OWNER, name="nb", spec=_SPEC, generation=4, resource_version="7"
    )


@pytest.fixture
def notebook() -> FakeNotebookService:
    return FakeNotebookService()


@pytest.fixture
def service(
    notebook: FakeNotebookService, workspaces: FakeWorkspaceRepository
) -> WorkspaceIdleService:
    return WorkspaceIdleService(
        notebook=notebook,
        workspaces=workspaces,
        clock=FakeClock(_NOW),
        settings=_SETTINGS,
    )


async def _check(service: WorkspaceIdleService, workspace: Workspace) -> bool:
    return await service.check(workspace, host=_HOST, token=_TOKEN)


def _paths(notebook: FakeNotebookService) -> list[str]:
    return [call[4] for call in notebook.calls]


def _current(workspaces: FakeWorkspaceRepository) -> Workspace:
    return workspaces.namespaces[_OWNER].workspaces["nb"]


# 유휴(경계: 지금 − 마지막 활동 = 유휴 시간, 커널 0)면 다시 읽은 CR의 resourceVersion으로 멈춘다.
# annotation은 다시 읽은 generation + 1(이 patch로 오를 값)이라 멈춘 뒤 `idle_stopped`다.
async def test_idle_stops(
    service: WorkspaceIdleService,
    notebook: FakeNotebookService,
    workspaces: FakeWorkspaceRepository,
    workspace: Workspace,
    caplog: pytest.LogCaptureFixture,
) -> None:
    notebook.responses["/api/status"] = _IDLE_STATUS
    caplog.set_level(logging.INFO)

    assert await _check(service, workspace) is True

    assert _paths(notebook) == ["/api/status"]
    assert notebook.calls[0][:4] == (workspace.namespace, "nb", _HOST, _TOKEN)
    assert workspaces.calls == ["get", "stop_idle"]
    current = _current(workspaces)
    assert current.spec.desired_state is WorkspaceDesiredState.STOPPED
    assert (current.generation, current.idle_stopped_generation) == (5, 5)
    assert current.idle_stopped
    assert "user-u1/nb" in caplog.text and _IDLE_SINCE.isoformat() in caplog.text
    assert _TOKEN not in caplog.text


# 활동 중이면 커널을 묻지 않고, CR을 다시 읽지 않는다.
async def test_active_does_nothing(
    service: WorkspaceIdleService,
    notebook: FakeNotebookService,
    workspaces: FakeWorkspaceRepository,
    workspace: Workspace,
) -> None:
    notebook.responses["/api/status"] = _ACTIVE_STATUS

    assert await _check(service, workspace) is False
    assert _paths(notebook) == ["/api/status"]
    assert workspaces.calls == []


# `/api/status`를 얻지 못하면(경고는 노트북 클라이언트가 남긴다) 멈추지 않고 여기서는 로그를 더하지 않는다.
async def test_status_unavailable(
    service: WorkspaceIdleService,
    notebook: FakeNotebookService,
    workspaces: FakeWorkspaceRepository,
    workspace: Workspace,
    caplog: pytest.LogCaptureFixture,
) -> None:
    caplog.set_level(logging.WARNING)

    assert await _check(service, workspace) is False
    assert workspaces.calls == []
    assert caplog.text == ""


# 응답은 받았지만 형식이 틀리면 UNKNOWN: 멈추지 않고 경고를 남긴다(응답 본문은 싣지 않는다).
@pytest.mark.parametrize(
    ("status", "kernels"),
    [
        ({"kernels": "planted-value", "last_activity": _IDLE_SINCE.isoformat()}, None),
        (_KERNELS_STATUS, {"planted-value": 1}),
    ],
)
async def test_malformed_response_warns(
    service: WorkspaceIdleService,
    notebook: FakeNotebookService,
    workspaces: FakeWorkspaceRepository,
    workspace: Workspace,
    caplog: pytest.LogCaptureFixture,
    status: object,
    kernels: object,
) -> None:
    notebook.responses["/api/status"] = status
    if kernels is not None:
        notebook.responses["/api/kernels"] = kernels
    caplog.set_level(logging.WARNING)

    assert await _check(service, workspace) is False
    assert workspaces.calls == []
    assert "user-u1/nb" in caplog.text
    assert "planted-value" not in caplog.text


# 커널이 있는 유휴 후보일 때만 커널 목록을 묻는다. busy면 활동, 모두 idle이면 멈춘다.
@pytest.mark.parametrize(
    ("states", "stopped"),
    [(["idle", "busy"], False), (["idle", "dead"], True)],
)
async def test_needs_kernels(
    service: WorkspaceIdleService,
    notebook: FakeNotebookService,
    workspace: Workspace,
    states: list[str],
    stopped: bool,
) -> None:
    notebook.responses["/api/status"] = _KERNELS_STATUS
    notebook.responses["/api/kernels"] = [{"execution_state": s} for s in states]

    assert await _check(service, workspace) is stopped
    assert _paths(notebook) == ["/api/status", "/api/kernels"]


# 커널 목록을 얻지 못하면 멈추지 않는다.
async def test_kernels_unavailable(
    service: WorkspaceIdleService,
    notebook: FakeNotebookService,
    workspaces: FakeWorkspaceRepository,
    workspace: Workspace,
) -> None:
    notebook.responses["/api/status"] = _KERNELS_STATUS

    assert await _check(service, workspace) is False
    assert workspaces.calls == []


# 판정 뒤 다시 읽은 CR이 이번 반영의 것이 아니면(유저가 spec을 바꿈, 지움, 같은 이름 재생성) 쓰지 않는다.
@pytest.mark.parametrize(
    "reread",
    [
        "missing",
        "uid",
        "deleting",
        "generation",
        "stopped",
    ],
)
async def test_reread_mismatch_does_not_patch(
    service: WorkspaceIdleService,
    notebook: FakeNotebookService,
    workspaces: FakeWorkspaceRepository,
    workspace: Workspace,
    reread: str,
) -> None:
    notebook.responses["/api/status"] = _IDLE_STATUS
    changes: dict[str, Workspace | None] = {
        "missing": None,
        "uid": workspace.model_copy(update={"uid": "uid-other"}),
        "deleting": workspace.model_copy(update={"deleting": True}),
        "generation": workspace.model_copy(update={"generation": 5}),
        "stopped": workspace.model_copy(
            update={
                "spec": _SPEC.model_copy(
                    update={"desired_state": WorkspaceDesiredState.STOPPED}
                )
            }
        ),
    }
    workspaces.next_get.append(changes[reread])

    assert await _check(service, workspace) is False
    assert workspaces.calls == ["get"]


# 다시 읽은 CR의 resourceVersion을 쓴다(이번 반영이 읽은 값이 아니라). status만 바뀐 것은 spec 변경이 아니다.
async def test_uses_reread_resource_version(
    service: WorkspaceIdleService,
    notebook: FakeNotebookService,
    workspaces: FakeWorkspaceRepository,
    workspace: Workspace,
) -> None:
    notebook.responses["/api/status"] = _IDLE_STATUS
    # 반영이 status를 써서 resourceVersion만 올랐다.
    workspaces.put(
        owner_id=_OWNER, name="nb", spec=_SPEC, generation=4, resource_version="8"
    )

    assert await _check(service, workspace) is True
    assert _current(workspaces).idle_stopped_generation == 5


# 조건부 patch가 거절되면(그 사이 바뀜·사라짐) False다. 다음 반영에서 처음부터 다시 판정한다.
async def test_conditional_patch_rejected(
    service: WorkspaceIdleService,
    notebook: FakeNotebookService,
    workspaces: FakeWorkspaceRepository,
    workspace: Workspace,
    caplog: pytest.LogCaptureFixture,
) -> None:
    notebook.responses["/api/status"] = _IDLE_STATUS
    stale = _with_resource_version(workspace, "6")
    # 다시 읽은 값이 낡았다(그 뒤 유저가 바꿨다): 실제 CR의 resourceVersion과 다르다.
    workspaces.next_get.append(stale)

    caplog.set_level(logging.INFO)

    assert await _check(service, workspace) is False
    assert workspaces.calls == ["get", "stop_idle"]
    assert _current(workspaces).spec.desired_state is WorkspaceDesiredState.RUNNING
    assert "유휴 자동 중지" not in caplog.text


# 판정하는 동안 유저가 중지 → 시작했다: desiredState는 다시 Running이지만 generation이 올라 쓰지 않는다.
async def test_user_stop_and_start_during_check(
    service: WorkspaceIdleService,
    notebook: FakeNotebookService,
    workspaces: FakeWorkspaceRepository,
    workspace: Workspace,
) -> None:
    notebook.responses["/api/status"] = _IDLE_STATUS
    for state in (WorkspaceDesiredState.STOPPED, WorkspaceDesiredState.RUNNING):
        await workspaces.set_desired_state(
            owner_id=_OWNER, name="nb", desired_state=state
        )
    workspaces.calls.clear()

    assert await _check(service, workspace) is False
    assert workspaces.calls == ["get"]
    assert _current(workspaces).idle_stopped_generation is None


def _with_resource_version(workspace: Workspace, resource_version: str) -> Workspace:
    """resourceVersion만 바꾼 CR."""
    return workspace.model_copy(update={"resource_version": resource_version})


# 쿠버네티스 예외는 올린다(부르는 쪽이 로그 수준을 정한다).
@pytest.mark.parametrize("step", ["get", "stop_idle"])
async def test_k8s_errors_raise(
    service: WorkspaceIdleService,
    notebook: FakeNotebookService,
    workspaces: FakeWorkspaceRepository,
    workspace: Workspace,
    monkeypatch: pytest.MonkeyPatch,
    step: str,
) -> None:
    notebook.responses["/api/status"] = _IDLE_STATUS

    async def boom(*args: object, **kwargs: object) -> None:
        raise RuntimeError("k8s down")

    monkeypatch.setattr(workspaces, step, boom)

    with pytest.raises(RuntimeError, match="k8s down"):
        await _check(service, workspace)


# 유휴 시간은 설정에서 읽는다.
async def test_uses_idle_timeout_setting(
    notebook: FakeNotebookService,
    workspaces: FakeWorkspaceRepository,
    workspace: Workspace,
) -> None:
    longer = WorkspaceIdleService(
        notebook=notebook,
        workspaces=workspaces,
        clock=FakeClock(_NOW),
        settings=replace(_SETTINGS, idle_timeout_s=_TIMEOUT_S + 1),
    )
    notebook.responses["/api/status"] = _IDLE_STATUS

    assert await longer.check(workspace, host=_HOST, token=_TOKEN) is False
