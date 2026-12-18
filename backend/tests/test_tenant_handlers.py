"""`Tenant` daemon: 결과·예외별 기다릴 시간과 로그 수준, 멈춤 신호. kopf를 띄우지 않고 함수만 부른다."""

import asyncio
import logging
from typing import Any, cast

import pytest
from kubernetes.client.exceptions import ApiException
from urllib3.exceptions import ProtocolError

from src.core.operator_settings import OperatorSettings
from src.models.tenant_models import Tenant
from src.operators.tenant_handlers import (
    MEMO_SETTINGS,
    MEMO_TENANT_SERVICE,
    reconcile_once,
    run_tenant,
)
from src.services.k8s_service import K8sTransientError
from src.services.tenant_service import ReconcileOutcome, TenantService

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
_BODY = {
    "metadata": {
        "name": "u1",
        "uid": "uid-1",
        "creationTimestamp": "2026-12-17T00:00:00Z",
    },
    "spec": {},
}
_LOGGER = logging.getLogger("test.tenant_handlers")


class FakeService:
    """`TenantService` 대역. 정해 둔 결과(또는 예외)를 차례로 돌려주고 받은 Tenant를 기록한다."""

    def __init__(self, *results: ReconcileOutcome | BaseException) -> None:
        self.results = list(results)
        self.seen: list[Tenant] = []

    async def reconcile(self, tenant: Tenant) -> ReconcileOutcome:
        self.seen.append(tenant)
        result = self.results.pop(0)
        if isinstance(result, BaseException):
            raise result
        return result


async def _once(service: FakeService) -> float:
    return await reconcile_once(
        service=cast(TenantService, service),
        body=_BODY,
        settings=_SETTINGS,
        logger=_LOGGER,
    )


# 결과별 다음 반영까지의 시간: Pending만 짧게, 나머지는 주기.
@pytest.mark.parametrize(
    ("outcome", "delay"),
    [
        (ReconcileOutcome.READY, 60.0),
        (ReconcileOutcome.FAILED, 60.0),
        (ReconcileOutcome.GONE, 60.0),
        (ReconcileOutcome.PENDING, 2.0),
    ],
)
async def test_delay_by_outcome(outcome: ReconcileOutcome, delay: float) -> None:
    service = FakeService(outcome)
    assert await _once(service) == delay
    # body를 Tenant 모델로 바꿔 넘긴다.
    assert service.seen[0].name == "u1"
    assert service.seen[0].uid == "uid-1"


# 일시적 오류: 경고 로그, 곧 다시.
async def test_transient_error_warns(caplog: pytest.LogCaptureFixture) -> None:
    with caplog.at_level(logging.WARNING, logger=_LOGGER.name):
        delay = await _once(FakeService(K8sTransientError("connection refused")))
    assert delay == 2.0
    assert [r.levelno for r in caplog.records] == [logging.WARNING]
    assert "connection refused" in caplog.records[0].getMessage()


# 저장소가 그대로 올린 원시 예외도 일시적이면 경고다(status 쓰기의 5xx·연결 실패).
@pytest.mark.parametrize(
    "error",
    [ApiException(status=503, reason="Service Unavailable"), ProtocolError("reset")],
)
async def test_raw_transient_error_warns(
    caplog: pytest.LogCaptureFixture, error: Exception
) -> None:
    with caplog.at_level(logging.WARNING, logger=_LOGGER.name):
        delay = await _once(FakeService(error))
    assert delay == 2.0
    assert [r.levelno for r in caplog.records] == [logging.WARNING]


# 예상 밖 예외(status 쓰기 실패 등): 스택을 담은 에러 로그, 곧 다시.
async def test_unexpected_error_logged_as_error(
    caplog: pytest.LogCaptureFixture,
) -> None:
    with caplog.at_level(logging.WARNING, logger=_LOGGER.name):
        delay = await _once(FakeService(RuntimeError("403 tenants/status")))
    assert delay == 2.0
    assert [r.levelno for r in caplog.records] == [logging.ERROR]
    assert caplog.records[0].exc_info is not None


# 정상 결과는 로그를 남기지 않는다(주기마다 쌓이지 않게).
async def test_success_does_not_log(caplog: pytest.LogCaptureFixture) -> None:
    with caplog.at_level(logging.DEBUG, logger=_LOGGER.name):
        await _once(FakeService(ReconcileOutcome.PENDING))
    assert caplog.records == []


# 취소는 잡지 않는다(kopf가 daemon을 멈출 때 쓴다).
async def test_cancellation_propagates() -> None:
    with pytest.raises(asyncio.CancelledError):
        await _once(FakeService(asyncio.CancelledError()))


class FakeStopped:
    """kopf `DaemonStopped` 대역. 기다린 시간을 기록하고, 정한 횟수만큼 기다리면 멈춤 상태가 된다."""

    def __init__(self, stop_after: int) -> None:
        self.waits: list[float | None] = []
        self._stop_after = stop_after

    def __bool__(self) -> bool:
        return len(self.waits) >= self._stop_after

    async def wait(self, timeout: float | None = None) -> Any:
        self.waits.append(timeout)
        return bool(self)


# daemon: 반영 → 기다림을 반복하고, 멈춤 신호가 켜지면 끝난다. 기다릴 시간은 결과대로다.
async def test_run_tenant_loops_until_stopped() -> None:
    service = FakeService(ReconcileOutcome.PENDING, ReconcileOutcome.READY)
    stopped = FakeStopped(stop_after=2)
    memo = {MEMO_TENANT_SERVICE: service, MEMO_SETTINGS: _SETTINGS}

    await run_tenant(stopped=stopped, body=_BODY, memo=memo, logger=_LOGGER)

    assert stopped.waits == [2.0, 60.0]
    assert len(service.seen) == 2


# 처음부터 멈춤 상태면 반영하지 않고 끝난다.
async def test_run_tenant_already_stopped() -> None:
    service = FakeService()
    memo = {MEMO_TENANT_SERVICE: service, MEMO_SETTINGS: _SETTINGS}
    await run_tenant(
        stopped=FakeStopped(stop_after=0), body=_BODY, memo=memo, logger=_LOGGER
    )
    assert service.seen == []
