"""`TenantService.reconcile`: SPEC "처리 흐름"의 상태 표와 "에러/재시도 처리" 표의 줄마다 확인한다."""

from datetime import UTC, datetime
from typing import Any, cast

import pytest

from src.core.operator_settings import OperatorSettings
from src.models.tenant_models import Tenant, TenantPhase, TenantReason, TenantStatus
from src.repository.tenant_repository import TenantRepository
from src.services.k8s_service import (
    K8sRejectedError,
    K8sService,
    K8sTransientError,
    NamespaceState,
)
from src.services.tenant_service import ReconcileOutcome, TenantService

_NS = "user-u1"
_UID = "uid-1"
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


def _tenant(status: TenantStatus | None = None, *, deleting: bool = False) -> Tenant:
    return Tenant(
        name="u1",
        uid=_UID,
        deleting=deleting,
        created_at=datetime(2026, 12, 17, tzinfo=UTC),
        status=status or TenantStatus(),
    )


def _owned(*, terminating: bool = False) -> NamespaceState:
    return NamespaceState(
        name=_NS,
        owner_uids=(_UID,),
        tenant_owner_names=("u1",),
        terminating=terminating,
    )


def _rejected(status: int, kind: str = "ResourceQuota") -> K8sRejectedError:
    return K8sRejectedError(status=status, kind=kind, name="x", message="denied")


class FakeK8s:
    """`K8sService` 대역. 네임스페이스 조회 결과를 차례로 돌려주고, kind별 apply 에러를 정한다."""

    def __init__(self) -> None:
        # get_namespace가 차례로 돌려줄 값(또는 던질 예외). 마지막 값은 계속 쓴다.
        self.namespaces: list[NamespaceState | None | Exception] = [None]
        self.apply_errors: dict[str, Exception] = {}
        self.counts: bool | Exception = True
        self.applied: list[str] = []

    async def get_namespace(self, name: str) -> NamespaceState | None:
        assert name == _NS
        value = (
            self.namespaces.pop(0) if len(self.namespaces) > 1 else self.namespaces[0]
        )
        if isinstance(value, Exception):
            raise value
        return value

    async def apply(self, manifest: dict[str, Any]) -> None:
        kind = manifest["kind"]
        if kind in self.apply_errors:
            raise self.apply_errors[kind]
        self.applied.append(kind)

    async def quota_counts(self, *, namespace: str, name: str, key: str) -> bool:
        assert (namespace, name, key) == (
            _NS,
            "user-workspace-count",
            "count/workspaces.k8slab.io",
        )
        if isinstance(self.counts, Exception):
            raise self.counts
        return self.counts


class FakeTenants:
    """`TenantRepository` 대역. 쓴 status를 기록한다."""

    def __init__(self, *, exists: bool = True, error: Exception | None = None) -> None:
        self.written: list[TenantStatus] = []
        self._exists = exists
        self._error = error

    async def patch_status(self, user_id: str, status: TenantStatus) -> bool:
        assert user_id == "u1"
        if self._error is not None:
            raise self._error
        self.written.append(status)
        return self._exists


@pytest.fixture
def k8s() -> FakeK8s:
    return FakeK8s()


@pytest.fixture
def tenants() -> FakeTenants:
    return FakeTenants()


def _service(k8s: FakeK8s, tenants: FakeTenants) -> TenantService:
    return TenantService(
        k8s=cast(K8sService, k8s),
        tenants=cast(TenantRepository, tenants),
        settings=_SETTINGS,
    )


_READY = TenantStatus(phase=TenantPhase.READY, namespace=_NS)
_PENDING = TenantStatus(phase=TenantPhase.PENDING, namespace=_NS)
_REJECTED = TenantStatus(
    phase=TenantPhase.FAILED, namespace=_NS, reason=TenantReason.APPLY_REJECTED
)
_CONFLICT = TenantStatus(
    phase=TenantPhase.FAILED, namespace=_NS, reason=TenantReason.NAMESPACE_CONFLICT
)
_ALL_KINDS = [
    "Namespace",
    "ResourceQuota",
    "ResourceQuota",
    "LimitRange",
    "NetworkPolicy",
    "RoleBinding",
    "RoleBinding",
    "RoleBinding",
]


# 상태 표: 다 만들었고 Quota가 셈 → Ready. 네임스페이스부터 순서대로 apply한다.
async def test_new_tenant_ready(k8s: FakeK8s, tenants: FakeTenants) -> None:
    outcome = await _service(k8s, tenants).reconcile(_tenant())

    assert outcome is ReconcileOutcome.READY
    assert k8s.applied == _ALL_KINDS
    assert tenants.written == [_READY]


# 이미 내 네임스페이스면 그대로 다시 apply한다(멱등).
async def test_owned_namespace_ready(k8s: FakeK8s, tenants: FakeTenants) -> None:
    k8s.namespaces = [_owned()]
    assert await _service(k8s, tenants).reconcile(_tenant()) is ReconcileOutcome.READY
    assert k8s.applied == _ALL_KINDS


# 상태 표: Quota가 아직 개수를 세지 않음 → Pending.
async def test_quota_not_counting_pending(k8s: FakeK8s, tenants: FakeTenants) -> None:
    k8s.counts = False
    assert await _service(k8s, tenants).reconcile(_tenant()) is ReconcileOutcome.PENDING
    assert tenants.written == [_PENDING]


# 상태 표: 네임스페이스가 지워지는 중 → Pending, 아무것도 apply하지 않는다.
# 소유 확인보다 먼저 본다(옛 uid를 단 채 지워지는 중일 수 있다).
@pytest.mark.parametrize("owner_uids", [(_UID,), ("old-uid",)])
async def test_terminating_namespace_pending(
    k8s: FakeK8s, tenants: FakeTenants, owner_uids: tuple[str, ...]
) -> None:
    k8s.namespaces = [
        NamespaceState(
            name=_NS,
            owner_uids=owner_uids,
            tenant_owner_names=("u1",),
            terminating=True,
        )
    ]
    assert await _service(k8s, tenants).reconcile(_tenant()) is ReconcileOutcome.PENDING
    assert k8s.applied == []
    assert tenants.written == [_PENDING]


# 상태 표: 같은 이름의 옛 Tenant(다른 uid)가 주인이고 아직 지워지기 시작하지 않았다
# → Pending. 옛 Tenant는 이미 없으므로 GC가 곧 지운다. 아무것도 apply하지 않는다.
async def test_previous_tenant_namespace_pending(
    k8s: FakeK8s, tenants: FakeTenants
) -> None:
    k8s.namespaces = [
        NamespaceState(
            name=_NS,
            owner_uids=("old-uid",),
            tenant_owner_names=("u1",),
            terminating=False,
        )
    ]
    assert await _service(k8s, tenants).reconcile(_tenant()) is ReconcileOutcome.PENDING
    assert k8s.applied == []
    assert tenants.written == [_PENDING]


# 상태 표: 남의 네임스페이스 → Failed(namespace_conflict), 그 네임스페이스는 바꾸지 않는다.
# 소유자 없음, Tenant가 아닌 소유자, 다른 이름의 Tenant가 소유자.
@pytest.mark.parametrize(
    ("owner_uids", "tenant_owner_names"),
    [((), ()), (("other-uid",), ()), (("other-uid",), ("u2",))],
)
async def test_foreign_namespace_conflict(
    k8s: FakeK8s,
    tenants: FakeTenants,
    owner_uids: tuple[str, ...],
    tenant_owner_names: tuple[str, ...],
) -> None:
    k8s.namespaces = [
        NamespaceState(
            name=_NS,
            owner_uids=owner_uids,
            tenant_owner_names=tenant_owner_names,
            terminating=False,
        )
    ]
    assert await _service(k8s, tenants).reconcile(_tenant()) is ReconcileOutcome.FAILED
    assert k8s.applied == []
    assert tenants.written == [_CONFLICT]


# 상태는 이전 값과 상관없이 다시 계산한다: Failed였어도 원인이 사라지면 Ready(reason도 지움).
async def test_failed_recovers(k8s: FakeK8s, tenants: FakeTenants) -> None:
    outcome = await _service(k8s, tenants).reconcile(_tenant(_CONFLICT))
    assert outcome is ReconcileOutcome.READY
    assert tenants.written == [_READY]
    assert tenants.written[0].reason is None


# 지금 status와 같으면 쓰지 않는다(쿠버네티스에서 읽은 reason 문자열과 enum도 같게 본다).
@pytest.mark.parametrize(
    ("current", "setup"),
    [
        (_READY, None),
        (_PENDING, "not_counting"),
        (
            TenantStatus(
                phase=TenantPhase.FAILED, namespace=_NS, reason="apply_rejected"
            ),
            "rejected",
        ),
    ],
)
async def test_unchanged_status_not_written(
    k8s: FakeK8s, tenants: FakeTenants, current: TenantStatus, setup: str | None
) -> None:
    if setup == "not_counting":
        k8s.counts = False
    if setup == "rejected":
        k8s.apply_errors["LimitRange"] = _rejected(422, "LimitRange")
    await _service(k8s, tenants).reconcile(_tenant(current))
    assert tenants.written == []


# 지워지는 중인 Tenant는 건너뛴다(조회·apply·쓰기 없음).
async def test_deleting_tenant_skipped(k8s: FakeK8s, tenants: FakeTenants) -> None:
    k8s.namespaces = [RuntimeError("조회하면 안 된다")]
    outcome = await _service(k8s, tenants).reconcile(_tenant(deleting=True))
    assert outcome is ReconcileOutcome.GONE
    assert tenants.written == []


# 반영 중 Tenant가 지워져 status를 쓰지 못하면(404) 아무것도 하지 않는다.
async def test_tenant_gone_while_writing(k8s: FakeK8s) -> None:
    tenants = FakeTenants(exists=False)
    assert await _service(k8s, tenants).reconcile(_tenant()) is ReconcileOutcome.GONE


# 에러 표: 네임스페이스 안 리소스 apply가 403·404이고 네임스페이스가 없거나 지워지는 중 → Pending.
@pytest.mark.parametrize("status", [403, 404])
@pytest.mark.parametrize("recheck", [None, _owned(terminating=True)])
async def test_namespaced_apply_race_pending(
    k8s: FakeK8s,
    tenants: FakeTenants,
    status: int,
    recheck: NamespaceState | None,
) -> None:
    k8s.namespaces = [_owned(), recheck]
    k8s.apply_errors["NetworkPolicy"] = _rejected(status, "NetworkPolicy")
    assert await _service(k8s, tenants).reconcile(_tenant()) is ReconcileOutcome.PENDING
    assert tenants.written == [_PENDING]


# 에러 표: 403·404인데 다시 봐도 네임스페이스가 멀쩡하면 → Failed(apply_rejected).
@pytest.mark.parametrize("status", [403, 404])
async def test_namespaced_apply_rejected_namespace_alive(
    k8s: FakeK8s, tenants: FakeTenants, status: int
) -> None:
    k8s.namespaces = [_owned()]
    k8s.apply_errors["RoleBinding"] = _rejected(status, "RoleBinding")
    assert await _service(k8s, tenants).reconcile(_tenant()) is ReconcileOutcome.FAILED
    assert tenants.written == [_REJECTED]


# 에러 표: 그 밖의 4xx(400·422)는 다시 조회하지 않고 Failed(apply_rejected).
@pytest.mark.parametrize("status", [400, 422])
async def test_namespaced_apply_other_4xx_failed(
    k8s: FakeK8s, tenants: FakeTenants, status: int
) -> None:
    # 다시 조회했다면 "없음"으로 Pending이 됐을 것이다.
    k8s.namespaces = [_owned(), None]
    k8s.apply_errors["ResourceQuota"] = _rejected(status)
    assert await _service(k8s, tenants).reconcile(_tenant()) is ReconcileOutcome.FAILED
    assert tenants.written == [_REJECTED]


# 에러 표: 네임스페이스 자체의 apply 거절은 다시 조회하지 않는다(다시 봐도 "없음"이라 Pending에 갇힌다).
@pytest.mark.parametrize("status", [403, 404])
async def test_namespace_apply_rejected_failed(
    k8s: FakeK8s, tenants: FakeTenants, status: int
) -> None:
    k8s.apply_errors["Namespace"] = _rejected(status, "Namespace")
    assert await _service(k8s, tenants).reconcile(_tenant()) is ReconcileOutcome.FAILED
    assert tenants.written == [_REJECTED]


# 에러 표: 네임스페이스 조회 자체가 거절(예: get 권한 누락 403) → Failed(apply_rejected).
async def test_namespace_get_rejected_failed(
    k8s: FakeK8s, tenants: FakeTenants
) -> None:
    k8s.namespaces = [_rejected(403, "Namespace")]
    assert await _service(k8s, tenants).reconcile(_tenant()) is ReconcileOutcome.FAILED
    assert tenants.written == [_REJECTED]


# 에러 표: Quota 조회 404이고 네임스페이스가 사라짐 → Pending. 멀쩡하면 Failed.
@pytest.mark.parametrize(
    ("recheck", "expected"),
    [
        (None, ReconcileOutcome.PENDING),
        (_owned(terminating=True), ReconcileOutcome.PENDING),
        (_owned(), ReconcileOutcome.FAILED),
    ],
)
async def test_quota_missing(
    k8s: FakeK8s,
    tenants: FakeTenants,
    recheck: NamespaceState | None,
    expected: ReconcileOutcome,
) -> None:
    k8s.namespaces = [_owned(), recheck]
    k8s.counts = _rejected(404)
    assert await _service(k8s, tenants).reconcile(_tenant()) is expected


# Quota 조회 403(권한 누락)은 다시 조회하지 않고 Failed.
async def test_quota_forbidden_failed(k8s: FakeK8s, tenants: FakeTenants) -> None:
    k8s.namespaces = [_owned(), None]
    k8s.counts = _rejected(403)
    assert await _service(k8s, tenants).reconcile(_tenant()) is ReconcileOutcome.FAILED


# 에러 표: 일시적 오류는 status를 바꾸지 않고 그대로 올린다(handler가 재시도).
@pytest.mark.parametrize("where", ["get", "apply", "quota", "recheck"])
async def test_transient_error_propagates(
    k8s: FakeK8s, tenants: FakeTenants, where: str
) -> None:
    transient = K8sTransientError("connection refused")
    if where == "get":
        k8s.namespaces = [transient]
    elif where == "apply":
        k8s.apply_errors["LimitRange"] = transient
    elif where == "quota":
        k8s.counts = transient
    else:
        k8s.namespaces = [_owned(), transient]
        k8s.apply_errors["LimitRange"] = _rejected(403, "LimitRange")
    with pytest.raises(K8sTransientError):
        await _service(k8s, tenants).reconcile(_tenant())
    assert tenants.written == []


# 에러 표: status 쓰기 실패는 그대로 올린다(kopf가 에러 로그를 남기고 재시도).
async def test_status_write_error_propagates(k8s: FakeK8s) -> None:
    tenants = FakeTenants(error=RuntimeError("403 forbidden"))
    with pytest.raises(RuntimeError):
        await _service(k8s, tenants).reconcile(_tenant())


# 재확인 조회 자체가 거절되면(403) 그 거절로 Failed(apply_rejected).
async def test_recheck_rejected_failed(k8s: FakeK8s, tenants: FakeTenants) -> None:
    k8s.namespaces = [_owned(), _rejected(403, "Namespace")]
    k8s.apply_errors["LimitRange"] = _rejected(404, "LimitRange")
    assert await _service(k8s, tenants).reconcile(_tenant()) is ReconcileOutcome.FAILED
    assert tenants.written == [_REJECTED]


# 쿠버네티스 메시지는 status가 아니라 에러 로그에만 남는다(종류·이름·코드와 함께).
async def test_rejected_message_logged_not_stored(
    k8s: FakeK8s, tenants: FakeTenants, caplog: pytest.LogCaptureFixture
) -> None:
    k8s.apply_errors["ResourceQuota"] = K8sRejectedError(
        status=422,
        kind="ResourceQuota",
        name="user-quota",
        message="spec.hard: Invalid",
    )
    with caplog.at_level("ERROR", logger="src.services.tenant_service"):
        await _service(k8s, tenants).reconcile(_tenant())
    assert "spec.hard: Invalid" not in tenants.written[0].model_dump_json()
    record = caplog.records[-1].getMessage()
    assert "ResourceQuota user-quota (422) spec.hard: Invalid" in record
