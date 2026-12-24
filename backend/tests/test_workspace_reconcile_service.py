"""Workspace 반영·삭제 판단: `docs/011-component-operator-workspace/spec.md` "처리 흐름"·"삭제 흐름"·"에러/재시도 처리"."""

import asyncio
import base64
import logging
from dataclasses import replace
from datetime import UTC, datetime, timedelta
from typing import Any, cast

import pytest
from sqlalchemy.exc import OperationalError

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
from src.services import workspace_reconcile_service
from src.services.k8s_service import (
    K8sRejectedError,
    K8sService,
    K8sTransientError,
    OwnedState,
    PodState,
    ReplicaSetState,
)
from src.services.workspace_access import (
    is_token,
    token_hash,
    workspace_host,
    workspace_url,
)
from src.services.workspace_idle_service import WorkspaceIdleService
from src.services.workspace_metering_service import WorkspaceMeteringService
from src.services.workspace_reconcile_service import (
    ReconcileOutcome,
    WorkspaceReconcileService,
)
from src.services.workspace_templates import TOKEN_HASH_ANNOTATION
from tests.fakes import FakeClock, FakeIdleService, FakeTenantRepository, make_tenant

NOW = datetime(2026, 12, 18, 12, 0, tzinfo=UTC)
_NS = "user-u1"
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
)
_HOST = workspace_host(uid="ws-uid", domain="127.0.0.1.sslip.io")
_URL = workspace_url(host=_HOST, scheme="http", port=8080)
_TOKEN = "T" * 43
_ALL_KINDS = ["PersistentVolumeClaim", "Secret", "Deployment", "Service", "Ingress"]
_READY_POD = PodState(
    terminating=False, ready=True, waiting_reasons=(), unschedulable_since=None
)


def _workspace(
    *,
    namespace: str = _NS,
    desired: str = "Running",
    generation: int = 5,
    status: dict[str, Any] | None = None,
    deleting: bool = False,
) -> Workspace:
    metadata: dict[str, Any] = {
        "name": "nb",
        "namespace": namespace,
        "uid": "ws-uid",
        "generation": generation,
        "creationTimestamp": "2026-12-18T00:00:00Z",
    }
    if deleting:
        metadata["deletionTimestamp"] = "2026-12-18T01:00:00Z"
    return Workspace.from_k8s(
        {
            "metadata": metadata,
            "spec": {"type": "notebook", "size": "small", "desiredState": desired},
            "status": status,
        }
    )


class FakeK8s:
    """`K8sService` 대역. apply·삭제를 기록하고 관찰 결과를 정해 둔다."""

    def __init__(self) -> None:
        self.applied: list[str] = []
        self.apply_errors: dict[str, Exception] = {}
        self.pods: list[PodState] = []
        self.replica_sets: list[ReplicaSetState] = []
        self.deployment_replicas: int | None = None
        self.deployment_reads = 0
        self.owned: dict[str, OwnedState] = {}
        self.deleted: list[tuple[str, str, str]] = []
        self.calls = 0
        # Secret의 토큰(None이면 쓸 수 있는 토큰이 없음)과 조회 에러, 조회 횟수.
        self.secret_token: str | None = _TOKEN
        self.secret_error: Exception | None = None
        self.secret_reads = 0
        # apply한 매니페스트(kind → 마지막 것). 토큰·annotation을 확인한다.
        self.manifests: dict[str, dict[str, Any]] = {}

    async def apply(self, manifest: dict[str, Any]) -> None:
        self.calls += 1
        kind = manifest["kind"]
        assert manifest["metadata"]["namespace"] == _NS
        if kind in self.apply_errors:
            raise self.apply_errors[kind]
        self.applied.append(kind)
        self.manifests[kind] = manifest

    async def get_secret_token(
        self, *, namespace: str, name: str, owner_uid: str
    ) -> str | None:
        self.calls += 1
        self.secret_reads += 1
        assert (namespace, name, owner_uid) == (_NS, "nb", "ws-uid")
        if self.secret_error is not None:
            raise self.secret_error
        return self.secret_token

    async def list_pods(
        self, *, namespace: str, selector: dict[str, str]
    ) -> list[PodState]:
        self.calls += 1
        assert (namespace, selector) == (_NS, {"k8slab.io/workspace": "nb"})
        return self.pods

    async def list_replica_sets(
        self, *, namespace: str, selector: dict[str, str]
    ) -> list[ReplicaSetState]:
        self.calls += 1
        assert (namespace, selector) == (_NS, {"k8slab.io/workspace": "nb"})
        return self.replica_sets

    async def get_deployment_replicas(self, *, namespace: str, name: str) -> int | None:
        self.calls += 1
        self.deployment_reads += 1
        assert (namespace, name) == (_NS, "nb")
        return self.deployment_replicas

    async def get_owner_uids(
        self, *, kind: str, namespace: str, name: str
    ) -> OwnedState | None:
        assert name == "nb"
        return self.owned.get(kind)

    async def delete(self, *, kind: str, namespace: str, name: str, uid: str) -> None:
        self.deleted.append((kind, namespace, uid))


class FakeWorkspaces:
    """`WorkspaceRepository` 대역. 쓴 status를 기록한다."""

    def __init__(self, *, exists: bool = True) -> None:
        self.written: list[tuple[str, WorkspaceStatus]] = []
        self.exists = exists

    async def patch_status(
        self, *, namespace: str, name: str, status: WorkspaceStatus
    ) -> bool:
        assert name == "nb"
        self.written.append((namespace, status))
        return self.exists


class FakeMetering:
    """`WorkspaceMeteringService` 대역. 부른 인자를 기록하고, 정한 예외를 던진다."""

    def __init__(self) -> None:
        self.recorded: list[dict[str, Any]] = []
        self.deleted: list[Workspace] = []
        self.error: BaseException | None = None

    async def record(self, **kwargs: Any) -> None:
        self.recorded.append(kwargs)
        if self.error is not None:
            raise self.error

    async def close_deleted(self, workspace: Workspace) -> None:
        self.deleted.append(workspace)
        if self.error is not None:
            raise self.error


@pytest.fixture
def k8s() -> FakeK8s:
    return FakeK8s()


@pytest.fixture
def metering() -> FakeMetering:
    return FakeMetering()


@pytest.fixture
def idle() -> FakeIdleService:
    return FakeIdleService()


@pytest.fixture
def workspaces() -> FakeWorkspaces:
    return FakeWorkspaces()


@pytest.fixture
def tenants() -> FakeTenantRepository:
    repository = FakeTenantRepository()
    repository.tenants["u1"] = make_tenant("u1")
    return repository


@pytest.fixture
def service(
    k8s: FakeK8s,
    workspaces: FakeWorkspaces,
    tenants: FakeTenantRepository,
    metering: FakeMetering,
    idle: FakeIdleService,
) -> WorkspaceReconcileService:
    return WorkspaceReconcileService(
        k8s=cast(K8sService, k8s),
        workspaces=cast(WorkspaceRepository, workspaces),
        tenants=cast(TenantRepository, tenants),
        metering=cast(WorkspaceMeteringService, metering),
        idle=cast(WorkspaceIdleService, idle),
        clock=FakeClock(NOW),
        settings=_SETTINGS,
    )


def _status(
    phase: WorkspacePhase,
    reason: WorkspaceReason | None = None,
    generation: int | None = 5,
    url: str | None = _URL,
) -> WorkspaceStatus:
    return WorkspaceStatus(
        phase=phase, reason=reason, observed_generation=generation, url=url
    )


# --- 처리 흐름 ---


# 1단계: 지워지는 중이면 아무것도 하지 않는다.
async def test_deleting_does_nothing(
    service: WorkspaceReconcileService, k8s: FakeK8s, workspaces: FakeWorkspaces
) -> None:
    assert await service.reconcile(_workspace(deleting=True)) is ReconcileOutcome.GONE
    assert k8s.calls == 0
    assert workspaces.written == []


# 2단계: 유저 네임스페이스가 아니거나 Tenant가 없으면 tenant_not_found. 하위 리소스는 건드리지 않는다.
@pytest.mark.parametrize("namespace", ["team-a", "user-u2"])
async def test_tenant_not_found(
    service: WorkspaceReconcileService,
    k8s: FakeK8s,
    workspaces: FakeWorkspaces,
    namespace: str,
) -> None:
    outcome = await service.reconcile(_workspace(namespace=namespace))

    assert outcome is ReconcileOutcome.SETTLED
    assert k8s.calls == 0
    assert workspaces.written == [
        (
            namespace,
            _status(WorkspacePhase.FAILED, WorkspaceReason.TENANT_NOT_FOUND, url=None),
        )
    ]


# 3단계: Tenant가 Ready면 렌더러 순서(PVC → Secret → Deployment → Service → Ingress)로 apply하고, Ready Pod면 Running.
# status에는 접속 URL을 함께 쓴다.
async def test_apply_and_running(
    service: WorkspaceReconcileService, k8s: FakeK8s, workspaces: FakeWorkspaces
) -> None:
    k8s.pods = [_READY_POD]

    outcome = await service.reconcile(_workspace())

    assert outcome is ReconcileOutcome.SETTLED
    assert k8s.applied == _ALL_KINDS
    # apply가 성공했으면 실효 replicas는 렌더러 값이라 Deployment를 읽지 않는다.
    assert k8s.deployment_reads == 0
    assert workspaces.written == [(_NS, _status(WorkspacePhase.RUNNING))]


# desiredState=Stopped: 렌더러가 replicas 0을 넣었으므로 종료 전 Ready Pod가 있어도 Stopped.
async def test_stopped(
    service: WorkspaceReconcileService, k8s: FakeK8s, workspaces: FakeWorkspaces
) -> None:
    k8s.pods = [_READY_POD]
    outcome = await service.reconcile(_workspace(desired="Stopped"))
    assert outcome is ReconcileOutcome.SETTLED
    assert workspaces.written == [(_NS, _status(WorkspacePhase.STOPPED))]


# Pod가 아직 Ready가 아니면 Pending이고 곧 다시 본다.
async def test_pending(
    service: WorkspaceReconcileService, k8s: FakeK8s, workspaces: FakeWorkspaces
) -> None:
    outcome = await service.reconcile(_workspace())
    assert outcome is ReconcileOutcome.PENDING
    assert workspaces.written == [(_NS, _status(WorkspacePhase.PENDING))]


# 실패 신호는 주입한 시계로 잰다(배치 실패가 timeout을 넘음 → unschedulable).
async def test_unschedulable_uses_clock(
    service: WorkspaceReconcileService, k8s: FakeK8s, workspaces: FakeWorkspaces
) -> None:
    k8s.pods = [
        replace(
            _READY_POD, ready=False, unschedulable_since=NOW - timedelta(seconds=300)
        )
    ]
    await service.reconcile(_workspace())
    assert workspaces.written == [
        (_NS, _status(WorkspacePhase.FAILED, WorkspaceReason.UNSCHEDULABLE))
    ]


# Tenant가 Ready가 아니면 apply하지 않고 관찰만 한다. 실효 replicas는 클러스터 Deployment 값이고,
# observedGeneration은 이전 값을 그대로 둔다(spec을 반영하지 못했다).
@pytest.mark.parametrize("phase", [TenantPhase.PENDING, TenantPhase.FAILED, None])
@pytest.mark.parametrize(
    ("replicas", "pods", "expected"),
    [
        (1, [_READY_POD], WorkspacePhase.RUNNING),
        (0, [_READY_POD], WorkspacePhase.STOPPED),
        (None, [], WorkspacePhase.PENDING),
    ],
)
async def test_tenant_not_ready_observes_only(
    service: WorkspaceReconcileService,
    k8s: FakeK8s,
    workspaces: FakeWorkspaces,
    tenants: FakeTenantRepository,
    phase: TenantPhase | None,
    replicas: int | None,
    pods: list[PodState],
    expected: WorkspacePhase,
) -> None:
    tenants.tenants["u1"] = make_tenant("u1", phase=phase)
    k8s.deployment_replicas = replicas
    k8s.pods = pods
    workspace = _workspace(
        desired="Running",
        generation=7,
        # 세 기대값과 모두 달라 매번 쓰이게 한다.
        status={"phase": "Failed", "reason": "quota_exceeded", "observedGeneration": 4},
    )

    await service.reconcile(workspace)

    assert k8s.applied == []
    assert workspaces.written == [(_NS, _status(expected, generation=4))]


# apply 거절(Quota 초과·400·422): 뒤의 리소스는 apply하지 않고 Failed. 실효 replicas는 클러스터 값,
# observedGeneration은 올린다(apply를 시도했다).
@pytest.mark.parametrize(
    ("error", "reason"),
    [
        (
            K8sRejectedError(
                status=403,
                kind="PersistentVolumeClaim",
                name="nb",
                message="exceeded quota: user-quota",
            ),
            WorkspaceReason.QUOTA_EXCEEDED,
        ),
        (
            K8sRejectedError(
                status=422, kind="PersistentVolumeClaim", name="nb", message="invalid"
            ),
            WorkspaceReason.INVALID_MANIFEST,
        ),
        (
            K8sRejectedError(
                status=400, kind="PersistentVolumeClaim", name="nb", message="bad"
            ),
            WorkspaceReason.INVALID_MANIFEST,
        ),
    ],
)
async def test_apply_rejected(
    service: WorkspaceReconcileService,
    k8s: FakeK8s,
    workspaces: FakeWorkspaces,
    error: K8sRejectedError,
    reason: WorkspaceReason,
) -> None:
    k8s.apply_errors["PersistentVolumeClaim"] = error
    k8s.pods = [_READY_POD]

    outcome = await service.reconcile(_workspace())

    assert outcome is ReconcileOutcome.SETTLED
    assert k8s.applied == []
    assert k8s.deployment_reads == 1
    assert workspaces.written == [(_NS, _status(WorkspacePhase.FAILED, reason))]


# --- 중지 예외: replicas 0은 앞 리소스 거절·Tenant 상태와 상관없이 Deployment에 반영한다 ---


_PVC_REJECTED = K8sRejectedError(
    status=422, kind="PersistentVolumeClaim", name="nb", message="forbidden: shrink"
)


# PVC가 거절돼도 중지는 Deployment에 반영된다. 상태는 거절 사유가 남는다(표 2행이 먼저).
async def test_stop_applied_despite_rejection(
    service: WorkspaceReconcileService, k8s: FakeK8s, workspaces: FakeWorkspaces
) -> None:
    k8s.apply_errors["PersistentVolumeClaim"] = _PVC_REJECTED
    await service.reconcile(_workspace(desired="Stopped"))
    assert k8s.applied == ["Deployment"]
    # 중지 apply가 성공했으므로 실효 replicas는 렌더러 값이다(클러스터를 읽지 않는다).
    assert k8s.deployment_reads == 0
    assert workspaces.written == [
        (_NS, _status(WorkspacePhase.FAILED, WorkspaceReason.INVALID_MANIFEST))
    ]


# 실행 요청이면 예외가 없다: 거절 뒤의 리소스는 apply하지 않는다.
async def test_running_not_applied_after_rejection(
    service: WorkspaceReconcileService, k8s: FakeK8s
) -> None:
    k8s.apply_errors["PersistentVolumeClaim"] = _PVC_REJECTED
    await service.reconcile(_workspace(desired="Running"))
    assert k8s.applied == []


# Tenant가 Ready가 아니어도 이미 Pod를 돌리는 Deployment는 멈춘다. observedGeneration은 그대로다.
async def test_stop_applied_when_tenant_not_ready(
    service: WorkspaceReconcileService,
    k8s: FakeK8s,
    workspaces: FakeWorkspaces,
    tenants: FakeTenantRepository,
) -> None:
    tenants.tenants["u1"] = make_tenant("u1", phase=TenantPhase.FAILED)
    k8s.deployment_replicas = 1
    workspace = _workspace(
        desired="Stopped",
        generation=7,
        status={"phase": "Running", "observedGeneration": 4},
    )
    await service.reconcile(workspace)
    assert k8s.applied == ["Deployment"]
    assert workspaces.written == [(_NS, _status(WorkspacePhase.STOPPED, generation=4))]


# Tenant가 Ready가 아니고 Deployment가 없거나 이미 0이면 아무것도 만들지 않는다.
@pytest.mark.parametrize("replicas", [None, 0])
async def test_stop_skipped_when_nothing_runs(
    service: WorkspaceReconcileService,
    k8s: FakeK8s,
    tenants: FakeTenantRepository,
    replicas: int | None,
) -> None:
    tenants.tenants["u1"] = make_tenant("u1", phase=TenantPhase.PENDING)
    k8s.deployment_replicas = replicas
    await service.reconcile(_workspace(desired="Stopped"))
    assert k8s.applied == []


# 중지 apply도 거절되면 경고만 남기고 상태는 클러스터 값으로 계산한다. 운영 문제 거절은 올린다.
async def test_stop_rejection(
    service: WorkspaceReconcileService,
    k8s: FakeK8s,
    workspaces: FakeWorkspaces,
    tenants: FakeTenantRepository,
) -> None:
    tenants.tenants["u1"] = make_tenant("u1", phase=TenantPhase.PENDING)
    k8s.deployment_replicas = 1
    k8s.pods = [_READY_POD]
    k8s.apply_errors["Deployment"] = K8sRejectedError(
        status=422, kind="Deployment", name="nb", message="invalid"
    )
    await service.reconcile(_workspace(desired="Stopped"))
    assert workspaces.written[-1][1].phase is WorkspacePhase.RUNNING

    k8s.apply_errors["Deployment"] = K8sRejectedError(
        status=403, kind="Deployment", name="nb", message="forbidden"
    )
    with pytest.raises(K8sRejectedError):
        await service.reconcile(_workspace(desired="Stopped"))


# 중간 리소스가 거절되면 앞의 것은 apply됐고 뒤의 것은 하지 않는다.
async def test_apply_stops_at_rejection(
    service: WorkspaceReconcileService, k8s: FakeK8s, workspaces: FakeWorkspaces
) -> None:
    k8s.apply_errors["Deployment"] = K8sRejectedError(
        status=422, kind="Deployment", name="nb", message="invalid"
    )
    await service.reconcile(_workspace())
    assert k8s.applied == ["PersistentVolumeClaim", "Secret"]
    assert workspaces.written == [
        (_NS, _status(WorkspacePhase.FAILED, WorkspaceReason.INVALID_MANIFEST))
    ]


# 운영 문제인 거절(그 밖의 403·404)과 일시적 오류는 status를 바꾸지 않고 올린다(handler가 로그·재시도).
@pytest.mark.parametrize(
    "error",
    [
        K8sRejectedError(status=403, kind="Service", name="nb", message="forbidden"),
        K8sRejectedError(
            status=404, kind="Service", name="nb", message="namespace not found"
        ),
        K8sTransientError("Service nb 요청 실패(503)"),
    ],
)
async def test_operational_errors_propagate(
    service: WorkspaceReconcileService,
    k8s: FakeK8s,
    workspaces: FakeWorkspaces,
    error: Exception,
) -> None:
    k8s.apply_errors["Service"] = error
    with pytest.raises(type(error)):
        await service.reconcile(_workspace())
    assert workspaces.written == []


# Tenant 조회 실패도 그대로 올린다.
async def test_tenant_lookup_error_propagates(
    service: WorkspaceReconcileService,
    tenants: FakeTenantRepository,
    workspaces: FakeWorkspaces,
) -> None:
    tenants.get_error = RuntimeError("boom")
    with pytest.raises(RuntimeError):
        await service.reconcile(_workspace())
    assert workspaces.written == []


# 6단계: 지금 status와 같으면 쓰지 않는다.
async def test_same_status_not_written(
    service: WorkspaceReconcileService, k8s: FakeK8s, workspaces: FakeWorkspaces
) -> None:
    k8s.pods = [_READY_POD]
    workspace = _workspace(
        status={"phase": "Running", "observedGeneration": 5, "url": _URL}
    )
    assert await service.reconcile(workspace) is ReconcileOutcome.SETTLED
    assert workspaces.written == []


# Failed에서 원인이 사라지면 reason을 지운다(이전 값과 상관없이 다시 계산).
async def test_failed_recovers(
    service: WorkspaceReconcileService, k8s: FakeK8s, workspaces: FakeWorkspaces
) -> None:
    k8s.pods = [_READY_POD]
    workspace = _workspace(
        status={"phase": "Failed", "reason": "quota_exceeded", "observedGeneration": 5}
    )
    await service.reconcile(workspace)
    assert workspaces.written == [(_NS, _status(WorkspacePhase.RUNNING))]


# status를 쓸 때 CR이 이미 없으면(반영 중 지워짐) GONE.
async def test_gone_while_writing(
    service: WorkspaceReconcileService, workspaces: FakeWorkspaces
) -> None:
    workspaces.exists = False
    assert await service.reconcile(_workspace()) is ReconcileOutcome.GONE


# --- 삭제 흐름 ---


def _owned(uid: str, owner: str = "ws-uid") -> OwnedState:
    return OwnedState(uid=uid, owner_uids=(owner,))


# 이 CR의 것이면 만든 순서의 반대로 리소스 uid를 걸어 지우고, 남아 있었으므로 False.
async def test_cleanup_deletes_owned(
    service: WorkspaceReconcileService, k8s: FakeK8s
) -> None:
    k8s.owned = {
        "PersistentVolumeClaim": _owned("pvc-uid"),
        "Deployment": _owned("deploy-uid"),
        "Service": _owned("svc-uid"),
        "Secret": _owned("secret-uid"),
        "Ingress": _owned("ing-uid"),
    }

    assert await service.cleanup(_workspace(deleting=True)) is False
    assert k8s.deleted == [
        ("Ingress", _NS, "ing-uid"),
        ("Service", _NS, "svc-uid"),
        ("Deployment", _NS, "deploy-uid"),
        ("Secret", _NS, "secret-uid"),
        ("PersistentVolumeClaim", _NS, "pvc-uid"),
    ]
    # 삭제 흐름은 토큰을 정하지 않는다(Secret을 읽지 않는다).
    assert k8s.secret_reads == 0


# 하나도 없으면 True(지울 것이 없다).
async def test_cleanup_done(service: WorkspaceReconcileService, k8s: FakeK8s) -> None:
    assert await service.cleanup(_workspace(deleting=True)) is True
    assert k8s.deleted == []


# 이름만 같은 남의 리소스는 지우지도 기다리지도 않는다(유저 네임스페이스가 아닌 CR도 같다).
async def test_cleanup_skips_others(
    service: WorkspaceReconcileService, k8s: FakeK8s
) -> None:
    k8s.owned = {
        "Service": OwnedState(uid="svc-uid", owner_uids=()),
        "Deployment": _owned("deploy-uid", owner="other-uid"),
    }
    assert await service.cleanup(_workspace(deleting=True)) is True
    assert k8s.deleted == []


# 일부만 남았으면 그것만 지우고 False.
async def test_cleanup_partial(
    service: WorkspaceReconcileService, k8s: FakeK8s
) -> None:
    k8s.owned = {"PersistentVolumeClaim": _owned("pvc-uid")}
    assert await service.cleanup(_workspace(deleting=True)) is False
    assert k8s.deleted == [("PersistentVolumeClaim", _NS, "pvc-uid")]


# --- 접속 토큰·URL (docs/013-domain-workspace-notebook/spec.md "operator 동작") ---


# Secret에 이 CR의 토큰이 있으면 그대로 apply한다(중지·시작에도 바뀌지 않는다). annotation은 그 해시다.
async def test_existing_token_reused(
    service: WorkspaceReconcileService, k8s: FakeK8s
) -> None:
    await service.reconcile(_workspace())
    secret = k8s.manifests["Secret"]
    assert base64.b64decode(secret["data"]["token"]).decode() == _TOKEN
    template = k8s.manifests["Deployment"]["spec"]["template"]
    assert template["metadata"]["annotations"] == {
        TOKEN_HASH_ANNOTATION: token_hash(_TOKEN)
    }
    assert k8s.manifests["Ingress"]["spec"]["rules"][0]["host"] == _HOST


# 쓸 수 있는 토큰이 없으면(404·남의 것·형식 틀림) 새로 만들고 Secret과 annotation을 함께 맞춘다.
async def test_new_token_when_missing(
    service: WorkspaceReconcileService, k8s: FakeK8s
) -> None:
    k8s.secret_token = None
    await service.reconcile(_workspace())
    token = base64.b64decode(k8s.manifests["Secret"]["data"]["token"]).decode()
    assert is_token(token)
    assert token != _TOKEN
    annotations = k8s.manifests["Deployment"]["spec"]["template"]["metadata"][
        "annotations"
    ]
    assert annotations[TOKEN_HASH_ANNOTATION] == token_hash(token)


# Secret 조회의 403·일시적 오류는 새 토큰을 만들지 않고 올린다. apply도 status 쓰기도 없다.
@pytest.mark.parametrize(
    "error",
    [
        K8sRejectedError(status=403, kind="Secret", name="nb", message=""),
        K8sTransientError("Secret nb 요청 실패(503): "),
    ],
)
async def test_secret_read_error_propagates(
    service: WorkspaceReconcileService,
    k8s: FakeK8s,
    workspaces: FakeWorkspaces,
    error: Exception,
) -> None:
    k8s.secret_error = error
    with pytest.raises(type(error)):
        await service.reconcile(_workspace())
    assert k8s.applied == []
    assert workspaces.written == []


# Tenant가 Ready가 아니면 apply하지 않으므로 Secret도 읽지 않는다. URL은 그대로 쓴다.
async def test_tenant_not_ready_skips_token(
    service: WorkspaceReconcileService,
    k8s: FakeK8s,
    workspaces: FakeWorkspaces,
    tenants: FakeTenantRepository,
) -> None:
    tenants.tenants["u1"] = make_tenant("u1", phase=TenantPhase.PENDING)
    k8s.secret_error = K8sRejectedError(
        status=403, kind="Secret", name="nb", message=""
    )
    await service.reconcile(_workspace())
    assert k8s.secret_reads == 0
    assert workspaces.written[-1][1].url == _URL


# Tenant가 Ready가 아니어도 돌고 있는 Deployment는 멈춘다. 토큰은 정하지 않는다(Secret 권한이 없어도 멈춘다).
async def test_stop_when_tenant_not_ready_skips_token(
    service: WorkspaceReconcileService, k8s: FakeK8s, tenants: FakeTenantRepository
) -> None:
    tenants.tenants["u1"] = make_tenant("u1", phase=TenantPhase.FAILED)
    k8s.deployment_replicas = 1
    k8s.secret_error = K8sRejectedError(
        status=403, kind="Secret", name="nb", message=""
    )
    await service.reconcile(_workspace(desired="Stopped"))
    assert k8s.secret_reads == 0
    assert k8s.applied == ["Deployment"]
    assert k8s.manifests["Deployment"]["spec"]["replicas"] == 0


# 삭제 흐름: Secret 조회가 403이면(operator 권한이 없는 네임스페이스) 기다리지 않고 나머지를 본다.
# 다른 kind의 403은 그대로 올린다.
async def test_cleanup_secret_forbidden_skipped(
    service: WorkspaceReconcileService, k8s: FakeK8s
) -> None:
    async def get_owner_uids(
        *, kind: str, namespace: str, name: str
    ) -> OwnedState | None:
        if kind == "Secret":
            raise K8sRejectedError(status=403, kind="Secret", name="nb", message="")
        return None

    k8s.get_owner_uids = get_owner_uids  # type: ignore[method-assign]
    assert await service.cleanup(_workspace(deleting=True)) is True

    async def forbidden(*, kind: str, namespace: str, name: str) -> OwnedState | None:
        raise K8sRejectedError(status=403, kind=kind, name="nb", message="")

    k8s.get_owner_uids = forbidden  # type: ignore[method-assign]
    with pytest.raises(K8sRejectedError):
        await service.cleanup(_workspace(deleting=True))


# URL은 설정으로 계산한다(포트가 없으면 scheme 기본 포트).
async def test_url_from_settings(
    k8s: FakeK8s, workspaces: FakeWorkspaces, tenants: FakeTenantRepository
) -> None:
    settings = replace(
        _SETTINGS,
        workspace_host_domain="lab.example.com",
        workspace_url_scheme="https",
        workspace_url_port=None,
    )
    service = WorkspaceReconcileService(
        k8s=cast(K8sService, k8s),
        workspaces=cast(WorkspaceRepository, workspaces),
        tenants=cast(TenantRepository, tenants),
        metering=cast(WorkspaceMeteringService, FakeMetering()),
        idle=cast(WorkspaceIdleService, FakeIdleService()),
        clock=FakeClock(NOW),
        settings=settings,
    )
    await service.reconcile(_workspace())
    host = workspace_host(uid="ws-uid", domain="lab.example.com")
    assert workspaces.written[-1][1].url == f"https://{host}/"
    assert k8s.manifests["Ingress"]["spec"]["rules"][0]["host"] == host


# Ready인데 앞 리소스가 거절되고 Stopped이면 중지 예외는 토큰 없는 Deployment를 쓴다.
# 반영마다 새 토큰 해시가 들어가 annotation이 바뀌면 replicas 0 ReplicaSet이 쌓인다.
async def test_stop_after_rejection_uses_fixed_annotation(
    service: WorkspaceReconcileService, k8s: FakeK8s
) -> None:
    k8s.secret_token = None
    k8s.apply_errors["PersistentVolumeClaim"] = _PVC_REJECTED
    hashes = set()
    for _ in range(2):
        await service.reconcile(_workspace(desired="Stopped"))
        template = k8s.manifests["Deployment"]["spec"]["template"]
        hashes.add(template["metadata"]["annotations"][TOKEN_HASH_ANNOTATION])
    assert hashes == {""}


# --- 사용 구간 기록(docs/016-component-metering) ---


# status를 쓴 뒤 사용 구간을 맞춘다. 이전 phase는 반영 시작 때의 CR 값, 관찰 시각은 상태 계산과 같은 값,
# Pod는 관찰한 것 전부(지워지는 중인 것은 metering이 거른다)다.
async def test_records_usage_after_status(
    service: WorkspaceReconcileService, k8s: FakeK8s, metering: FakeMetering
) -> None:
    k8s.pods = [_READY_POD]
    workspace = _workspace(status={"phase": "Pending"})

    assert await service.reconcile(workspace) is ReconcileOutcome.SETTLED

    assert metering.recorded == [
        {
            "workspace": workspace,
            "previous_phase": WorkspacePhase.PENDING,
            "phase": WorkspacePhase.RUNNING,
            "tenant_found": True,
            "pods": (_READY_POD,),
            "now": NOW,
        }
    ]


# Tenant가 없으면 Pod를 관찰하지 않았다는 것을 넘긴다(끝 시각을 "지금"으로 정하는 근거).
async def test_records_usage_tenant_not_found(
    service: WorkspaceReconcileService,
    tenants: FakeTenantRepository,
    metering: FakeMetering,
) -> None:
    tenants.tenants.clear()
    await service.reconcile(_workspace())
    [call] = metering.recorded
    assert (call["phase"], call["tenant_found"], call["pods"]) == (
        WorkspacePhase.FAILED,
        False,
        (),
    )


# 지워지는 중이거나 status를 쓸 때 CR이 이미 없으면(GONE) 구간을 건드리지 않는다.
async def test_no_usage_when_gone(
    service: WorkspaceReconcileService, metering: FakeMetering, idle: FakeIdleService
) -> None:
    gone = WorkspaceReconcileService(
        k8s=cast(K8sService, FakeK8s()),
        workspaces=cast(WorkspaceRepository, FakeWorkspaces(exists=False)),
        tenants=service._tenants,
        metering=cast(WorkspaceMeteringService, metering),
        idle=cast(WorkspaceIdleService, idle),
        clock=FakeClock(NOW),
        settings=_SETTINGS,
    )
    assert await gone.reconcile(_workspace()) is ReconcileOutcome.GONE
    assert await service.reconcile(_workspace(deleting=True)) is ReconcileOutcome.GONE
    assert metering.recorded == []


# 구간 기록이 실패해도 하위 리소스 반영과 status 쓰기는 끝나 있다. 일시적 DB 오류는 경고 한 줄이고
# PENDING(곧 다시 맞춘다), 그 밖은 스택을 담은 에러 로그이고 원래 주기(다시 해도 같은 실패를 2초마다 되풀이하지 않게).
@pytest.mark.parametrize(
    ("error", "level", "outcome"),
    [
        (
            OperationalError("SELECT", {}, Exception("connection refused")),
            "WARNING",
            ReconcileOutcome.PENDING,
        ),
        (RuntimeError("bug"), "ERROR", ReconcileOutcome.SETTLED),
    ],
)
async def test_usage_failure_does_not_block(
    service: WorkspaceReconcileService,
    k8s: FakeK8s,
    workspaces: FakeWorkspaces,
    metering: FakeMetering,
    caplog: pytest.LogCaptureFixture,
    error: BaseException,
    level: str,
    outcome: ReconcileOutcome,
) -> None:
    k8s.pods = [_READY_POD]
    metering.error = error

    assert await service.reconcile(_workspace()) is outcome

    assert k8s.applied == _ALL_KINDS
    assert workspaces.written == [(_NS, _status(WorkspacePhase.RUNNING))]
    [record] = [r for r in caplog.records if "사용 구간" in r.getMessage()]
    assert record.levelname == level
    assert (record.exc_info is not None) is (level == "ERROR")


# 취소는 잡지 않는다(daemon 종료가 막히지 않게).
async def test_usage_cancellation_propagates(
    service: WorkspaceReconcileService, metering: FakeMetering
) -> None:
    metering.error = asyncio.CancelledError()
    with pytest.raises(asyncio.CancelledError):
        await service.reconcile(_workspace())


# 삭제: 하위 리소스가 하나도 남지 않은 것을 확인한 반영에서만 구간을 닫는다(deletionTimestamp는 metering이 쓴다).
async def test_cleanup_closes_usage_when_done(
    service: WorkspaceReconcileService, k8s: FakeK8s, metering: FakeMetering
) -> None:
    workspace = _workspace(deleting=True)
    k8s.owned = {"Deployment": _owned("deploy-uid")}
    assert await service.cleanup(workspace) is False
    assert metering.deleted == []

    k8s.owned = {}
    assert await service.cleanup(workspace) is True
    assert metering.deleted == [workspace]


# 삭제 닫기가 실패하면 올린다(handler가 재시도하고 finalizer가 남는다).
async def test_cleanup_raises_when_usage_close_fails(
    service: WorkspaceReconcileService, metering: FakeMetering
) -> None:
    metering.error = OperationalError("UPDATE", {}, Exception("connection refused"))
    with pytest.raises(OperationalError):
        await service.cleanup(_workspace(deleting=True))


# --- 유휴 확인 연결(`docs/034-component-idle-stop/spec.md` "트리거 조건"·"에러/재시도 처리") ---


# Running·Tenant Ready·거절 없음·notebook이면 status와 구간을 맞춘 뒤 유휴를 확인한다.
# 이번 반영이 Secret에서 읽어 apply한 토큰과 접속 호스트를 넘긴다(Secret을 다시 읽지 않는다).
async def test_idle_checked_when_running(
    service: WorkspaceReconcileService,
    k8s: FakeK8s,
    metering: FakeMetering,
    idle: FakeIdleService,
) -> None:
    k8s.pods = [_READY_POD]
    workspace = _workspace()

    assert await service.reconcile(workspace) is ReconcileOutcome.SETTLED

    assert idle.calls == [(workspace, _HOST, _TOKEN)]
    assert k8s.secret_reads == 1
    assert len(metering.recorded) == 1


# Secret이 없어 새 토큰을 만든 반영은 그 새 토큰을 넘긴다(apply한 Secret의 값과 같다).
async def test_idle_gets_new_token(
    service: WorkspaceReconcileService, k8s: FakeK8s, idle: FakeIdleService
) -> None:
    k8s.pods = [_READY_POD]
    k8s.secret_token = None

    await service.reconcile(_workspace())

    [(_, _, token)] = idle.calls
    assert is_token(token)
    applied = k8s.manifests["Secret"]["data"]
    assert [base64.b64decode(v).decode() for v in applied.values()] == [token]


# 트리거 조건이 아니면 묻지 않는다: Pending·Stopped·Failed(apply 거절), Tenant 없음·미준비.
@pytest.mark.parametrize(
    "case", ["pending", "stopped", "rejected", "tenant_not_found", "tenant_not_ready"]
)
async def test_idle_not_checked(
    service: WorkspaceReconcileService,
    k8s: FakeK8s,
    tenants: FakeTenantRepository,
    idle: FakeIdleService,
    case: str,
) -> None:
    k8s.pods = [] if case == "pending" else [_READY_POD]
    desired = "Stopped" if case == "stopped" else "Running"
    if case == "rejected":
        k8s.apply_errors["PersistentVolumeClaim"] = _PVC_REJECTED
    if case == "tenant_not_found":
        del tenants.tenants["u1"]
    if case == "tenant_not_ready":
        # 관찰만 해도 Ready Pod가 있으면 Running이다. 토큰 Secret 권한이 없을 수 있어 묻지 않는다.
        tenants.tenants["u1"] = make_tenant("u1", phase=TenantPhase.PENDING)
        k8s.deployment_replicas = 1

    await service.reconcile(_workspace(desired=desired))

    assert idle.calls == []


# status를 쓸 때 CR이 이미 없으면(GONE) 묻지 않는다.
async def test_idle_not_checked_when_gone(
    k8s: FakeK8s, tenants: FakeTenantRepository, idle: FakeIdleService
) -> None:
    k8s.pods = [_READY_POD]
    gone = WorkspaceReconcileService(
        k8s=cast(K8sService, k8s),
        workspaces=cast(WorkspaceRepository, FakeWorkspaces(exists=False)),
        tenants=cast(TenantRepository, tenants),
        metering=cast(WorkspaceMeteringService, FakeMetering()),
        idle=cast(WorkspaceIdleService, idle),
        clock=FakeClock(NOW),
        settings=_SETTINGS,
    )

    assert await gone.reconcile(_workspace()) is ReconcileOutcome.GONE
    assert idle.calls == []


# 활동을 잴 수 없는 타입은 묻지 않는다(목록 상수 하나로 정한다).
async def test_idle_not_checked_for_unsupported_type(
    service: WorkspaceReconcileService,
    k8s: FakeK8s,
    idle: FakeIdleService,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    k8s.pods = [_READY_POD]
    monkeypatch.setattr(
        workspace_reconcile_service, "IDLE_CHECK_TYPES", frozenset[WorkspaceType]()
    )

    await service.reconcile(_workspace())

    assert idle.calls == []


# 유휴 확인이 실패해도 반영 결과·status·사용 구간은 그대로다. 쿠버네티스 일시적 오류는 경고 한 줄,
# 그 밖은 스택을 담은 에러 로그다.
@pytest.mark.parametrize(
    ("error", "level", "has_stack"),
    [
        (K8sTransientError("connection reset"), logging.WARNING, False),
        (RuntimeError("bug"), logging.ERROR, True),
    ],
)
async def test_idle_failure_does_not_change_reconcile(
    service: WorkspaceReconcileService,
    k8s: FakeK8s,
    workspaces: FakeWorkspaces,
    metering: FakeMetering,
    idle: FakeIdleService,
    caplog: pytest.LogCaptureFixture,
    error: Exception,
    level: int,
    has_stack: bool,
) -> None:
    k8s.pods = [_READY_POD]
    idle.error = error
    caplog.set_level(logging.WARNING)

    assert await service.reconcile(_workspace()) is ReconcileOutcome.SETTLED

    assert workspaces.written == [(_NS, _status(WorkspacePhase.RUNNING))]
    assert len(metering.recorded) == 1
    [record] = [r for r in caplog.records if "유휴 확인" in r.getMessage()]
    assert record.levelno == level
    assert (record.exc_info is not None) is has_stack
    assert _TOKEN not in caplog.text


# 취소는 잡지 않는다(operator 종료·daemon 정지가 막히지 않게).
async def test_idle_cancel_propagates(
    service: WorkspaceReconcileService, k8s: FakeK8s, idle: FakeIdleService
) -> None:
    k8s.pods = [_READY_POD]
    idle.error = asyncio.CancelledError()

    with pytest.raises(asyncio.CancelledError):
        await service.reconcile(_workspace())


# 구간 기록이 일시적 DB 오류로 실패해 곧 다시 반영하면(PENDING) 노트북에 묻지 않는다.
# DB가 끊긴 동안 재시도 주기(2초)마다 노트북·CR 요청이 나가지 않게, 원래 주기의 반영에서만 확인한다.
async def test_idle_not_checked_when_usage_retry(
    service: WorkspaceReconcileService,
    k8s: FakeK8s,
    metering: FakeMetering,
    idle: FakeIdleService,
) -> None:
    k8s.pods = [_READY_POD]
    metering.error = OperationalError("UPDATE", {}, Exception("connection refused"))

    assert await service.reconcile(_workspace()) is ReconcileOutcome.PENDING
    assert idle.calls == []
