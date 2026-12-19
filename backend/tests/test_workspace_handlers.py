"""`Workspace` handler: 기다릴 시간과 로그 수준, 깨우기 신호, event 조건, delete 반복. kopf를 띄우지 않고 함수만 부른다."""

import asyncio
import logging
from typing import Any, cast

import pytest
from kubernetes.client.exceptions import ApiException
from sqlalchemy.exc import OperationalError

from src.core.operator_settings import OperatorSettings
from src.models.workspace_models import Workspace
from src.operators.tenant_handlers import MEMO_SETTINGS
from src.operators.workspace_handlers import (
    MEMO_WORKSPACE_SERVICE,
    cleanup_workspace,
    on_workspace_event,
    reconcile_once,
    run_workspace,
)
from src.services.k8s_service import K8sRejectedError, K8sTransientError
from src.services.workspace_reconcile_service import (
    ReconcileOutcome,
    WorkspaceReconcileService,
)

_SETTINGS = OperatorSettings(
    quota_cpu="2",
    quota_memory="4Gi",
    quota_storage="100Gi",
    quota_pvc=10,
    ingress_namespace="kube-system",
    ingress_pod_label=("app.kubernetes.io/name", "traefik"),
    reconcile_interval_s=60.0,
    retry_s=0.01,
    request_timeout_s=5.0,
    unschedulable_timeout_s=300.0,
    workspace_host_domain="127.0.0.1.sslip.io",
    workspace_url_scheme="http",
    workspace_url_port=8080,
)
_LOGGER = logging.getLogger("test.workspace_handlers")


def _body(
    *, generation: int = 2, observed: int | None = 1, deleting: bool = False
) -> dict[str, Any]:
    metadata: dict[str, Any] = {
        "name": "nb",
        "namespace": "user-u1",
        "uid": "ws-uid",
        "generation": generation,
        "creationTimestamp": "2026-12-18T00:00:00Z",
    }
    if deleting:
        metadata["deletionTimestamp"] = "2026-12-18T01:00:00Z"
    status = {} if observed is None else {"observedGeneration": observed}
    return {
        "metadata": metadata,
        "spec": {"type": "notebook", "size": "small", "desiredState": "Running"},
        "status": status,
    }


class FakeService:
    """`WorkspaceReconcileService` 대역. 정해 둔 결과(또는 예외)를 차례로 돌려주고 받은 Workspace를 기록한다."""

    def __init__(
        self,
        *results: ReconcileOutcome | BaseException,
        cleanups: tuple[bool | BaseException, ...] = (),
    ) -> None:
        self.results = list(results)
        self.cleanups = list(cleanups)
        self.seen: list[Workspace] = []
        self.cleaned: list[Workspace] = []
        # 반영 중에 await할 일(반영 중 이벤트 흉내).
        self.during: Any = None

    async def reconcile(self, workspace: Workspace) -> ReconcileOutcome:
        self.seen.append(workspace)
        if self.during is not None:
            await self.during()
        result = self.results.pop(0)
        if isinstance(result, BaseException):
            raise result
        return result

    async def cleanup(self, workspace: Workspace) -> bool:
        self.cleaned.append(workspace)
        result = self.cleanups.pop(0)
        if isinstance(result, BaseException):
            raise result
        return result


async def _once(service: FakeService, body: dict[str, Any] | None = None) -> float:
    return await reconcile_once(
        service=cast(WorkspaceReconcileService, service),
        body=body if body is not None else _body(),
        settings=_SETTINGS,
        logger=_LOGGER,
    )


# --- 반영 한 번 ---


# 결과별 다음 반영까지의 시간: Pending만 짧게, 나머지는 주기.
@pytest.mark.parametrize(
    ("outcome", "delay"),
    [
        (ReconcileOutcome.SETTLED, 60.0),
        (ReconcileOutcome.GONE, 60.0),
        (ReconcileOutcome.PENDING, 0.01),
    ],
)
async def test_delay_by_outcome(outcome: ReconcileOutcome, delay: float) -> None:
    service = FakeService(outcome)
    assert await _once(service) == delay
    assert service.seen[0].name == "nb"
    assert service.seen[0].generation == 2


# 반영은 시작 때 복사한 body로 한다: 반영 중 body가 바뀌어도 넘긴 Workspace는 그대로다.
async def test_body_snapshot() -> None:
    body = _body()
    service = FakeService(ReconcileOutcome.SETTLED)

    async def change_body() -> None:
        body["metadata"]["generation"] = 9

    service.during = change_body
    await _once(service, body)
    assert service.seen[0].generation == 2


# 일시적 오류(래퍼 예외, 저장소의 원시 5xx): 경고 한 줄, 곧 다시.
@pytest.mark.parametrize(
    "error",
    [K8sTransientError("connection refused"), ApiException(status=500, reason="x")],
)
async def test_transient_error_warns(
    caplog: pytest.LogCaptureFixture, error: Exception
) -> None:
    with caplog.at_level(logging.WARNING, logger=_LOGGER.name):
        delay = await _once(FakeService(error))
    assert delay == 0.01
    assert [r.levelno for r in caplog.records] == [logging.WARNING]


# 운영 문제인 거절·예상 밖 예외: 스택을 담은 에러, 곧 다시.
@pytest.mark.parametrize(
    "error",
    [
        K8sRejectedError(status=403, kind="Service", name="nb", message="forbidden"),
        RuntimeError("boom"),
    ],
)
async def test_unexpected_error_logged_as_error(
    caplog: pytest.LogCaptureFixture, error: Exception
) -> None:
    with caplog.at_level(logging.WARNING, logger=_LOGGER.name):
        delay = await _once(FakeService(error))
    assert delay == 0.01
    assert [r.levelno for r in caplog.records] == [logging.ERROR]
    assert caplog.records[0].exc_info is not None


# 정상 결과는 로그를 남기지 않는다.
async def test_success_does_not_log(caplog: pytest.LogCaptureFixture) -> None:
    with caplog.at_level(logging.DEBUG, logger=_LOGGER.name):
        await _once(FakeService(ReconcileOutcome.PENDING))
    assert caplog.records == []


# 취소는 잡지 않는다(kopf가 daemon을 멈출 때 쓴다).
async def test_cancellation_propagates() -> None:
    with pytest.raises(asyncio.CancelledError):
        await _once(FakeService(asyncio.CancelledError()))


# --- daemon ---


class FakeStopped:
    """kopf `DaemonStopped` 대역. wait는 timeout까지(또는 멈출 때까지) 실제로 기다리고 기록한다."""

    def __init__(self) -> None:
        self.waits: list[float | None] = []
        self._flag = asyncio.Event()

    def stop(self) -> None:
        self._flag.set()

    def __bool__(self) -> bool:
        return self._flag.is_set()

    async def wait(self, timeout: float | None = None) -> bool:
        self.waits.append(timeout)
        try:
            await asyncio.wait_for(self._flag.wait(), timeout)
        except TimeoutError:
            pass
        return bool(self)


def _memo(service: FakeService) -> dict[str, Any]:
    return {MEMO_WORKSPACE_SERVICE: service, MEMO_SETTINGS: _SETTINGS}


async def _until(condition: Any) -> None:
    """조건이 참이 될 때까지 이벤트 루프를 돌린다(1초 상한)."""
    async with asyncio.timeout(1):
        while not condition():
            await asyncio.sleep(0)


# daemon: 반영 → 결과대로 기다림을 반복하고, 멈춤 신호가 켜지면 끝난다.
async def test_run_workspace_loops_until_stopped() -> None:
    service = FakeService(ReconcileOutcome.PENDING, ReconcileOutcome.SETTLED)
    stopped = FakeStopped()
    task = asyncio.create_task(
        run_workspace(
            stopped=stopped, body=_body(), memo=_memo(service), logger=_LOGGER
        )
    )
    await _until(lambda: stopped.waits == [0.01, 60.0])
    stopped.stop()
    async with asyncio.timeout(1):
        await task
    assert len(service.seen) == 2


# 깨우기 신호(event handler)는 주기 기다림을 끊고 바로 다시 반영하게 한다.
async def test_wake_interrupts_wait() -> None:
    service = FakeService(ReconcileOutcome.SETTLED, ReconcileOutcome.SETTLED)
    stopped = FakeStopped()
    memo = _memo(service)
    task = asyncio.create_task(
        run_workspace(stopped=stopped, body=_body(), memo=memo, logger=_LOGGER)
    )
    await _until(lambda: stopped.waits == [60.0])
    await on_workspace_event(body=_body(generation=3, observed=2), memo=memo)
    await _until(lambda: len(service.seen) == 2)
    stopped.stop()
    async with asyncio.timeout(1):
        await task


# 반영 중에 들어온 깨우기 신호는 남아서, 반영이 끝나자마자 다시 반영한다.
async def test_wake_during_reconcile_is_kept() -> None:
    service = FakeService(ReconcileOutcome.SETTLED, ReconcileOutcome.SETTLED)
    stopped = FakeStopped()
    memo = _memo(service)

    # 반영 도중에 event handler가 끝까지 돌아 신호를 켠다(지우는 시점이 반영 뒤면 이 신호를 잃는다).
    async def wake_once() -> None:
        service.during = None
        await on_workspace_event(body=_body(generation=3, observed=2), memo=memo)

    service.during = wake_once
    task = asyncio.create_task(
        run_workspace(stopped=stopped, body=_body(), memo=memo, logger=_LOGGER)
    )
    await _until(lambda: len(service.seen) == 2)
    stopped.stop()
    async with asyncio.timeout(1):
        await task


# 처음부터 멈춤 상태면 반영하지 않고 끝난다.
async def test_run_workspace_already_stopped() -> None:
    service = FakeService()
    stopped = FakeStopped()
    stopped.stop()
    await run_workspace(
        stopped=stopped, body=_body(), memo=_memo(service), logger=_LOGGER
    )
    assert service.seen == []


# --- event handler ---


# spec이 바뀌었을 때(generation ≠ observedGeneration)만 깨운다. 지워지는 중이면 깨우지 않는다.
@pytest.mark.parametrize(
    ("body", "woken"),
    [
        (_body(generation=2, observed=1), True),
        (_body(generation=1, observed=None), True),
        (_body(generation=2, observed=2), False),
        (_body(generation=2, observed=1, deleting=True), False),
    ],
    ids=["changed", "never-observed", "same", "deleting"],
)
async def test_event_wakes_on_spec_change(body: dict[str, Any], woken: bool) -> None:
    memo: dict[str, Any] = {}
    await on_workspace_event(body=body, memo=memo)
    assert ("workspace_wake" in memo and memo["workspace_wake"].is_set()) is woken


# --- delete handler ---


# 지울 것이 남아 있으면 retry_s씩 쉬며 다시 하고, 없으면 끝난다. 예외 뒤에도 다시 한다.
async def test_cleanup_repeats_until_done(caplog: pytest.LogCaptureFixture) -> None:
    service = FakeService(
        cleanups=(
            False,
            K8sTransientError("503"),
            # 사용 구간 닫기의 DB 연결 실패도 일시적 오류라 경고다(DB 장애 동안 재시도마다 스택을 남기지 않는다).
            OperationalError("UPDATE", {}, Exception("connection refused")),
            RuntimeError("boom"),
            True,
        )
    )
    with caplog.at_level(logging.WARNING, logger=_LOGGER.name):
        async with asyncio.timeout(1):
            await cleanup_workspace(
                body=_body(deleting=True), memo=_memo(service), logger=_LOGGER
            )
    assert len(service.cleaned) == 5
    assert service.cleaned[0].uid == "ws-uid"
    assert [r.levelno for r in caplog.records] == [
        logging.WARNING,
        logging.WARNING,
        logging.ERROR,
    ]
