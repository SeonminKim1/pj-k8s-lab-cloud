"""`Workspace` kopf handler. 판단은 `WorkspaceReconcileService`에 두고, 여기서는 반복·기다림·깨우기·로그 수준만 정한다.

handler는 셋이다(`docs/011-component-operator-workspace/spec.md` "실행 방식").
- daemon: 반영 한 번 → 기다림을 반복한다. 객체마다 하나라 같은 객체의 반영이 겹치지 않는다.
- event: spec이 바뀌었으면 기다리던 daemon을 깨운다(진행 상태를 쓰지 않는 가벼운 handler).
- delete: 하위 리소스를 지우고 모두 사라질 때까지 기다린다. 끝나면 kopf가 finalizer를 뗀다.
kopf 없이 단위 테스트할 수 있게 함수는 모듈 수준에 두고, 등록은 `register_workspace_handlers`가 한다.
"""

import asyncio
import copy
import logging
from collections.abc import Mapping, MutableMapping
from typing import Any, Protocol

import kopf

from src.core.db.postgres import is_transient_db_error
from src.core.operator_settings import OperatorSettings
from src.models.workspace_models import (
    CRD_GROUP,
    CRD_VERSION,
    WORKSPACE_PLURAL,
    Workspace,
)
from src.operators.tenant_handlers import MEMO_SETTINGS
from src.services.k8s_service import is_transient_error
from src.services.workspace_reconcile_service import (
    ReconcileOutcome,
    WorkspaceReconcileService,
)

# memo에 두는 값의 이름. 서비스는 main.py의 startup handler가 채운다.
MEMO_WORKSPACE_SERVICE = "workspace_service"
# 객체별 memo에 두는 깨우기 신호. daemon과 event handler가 `_wake_event`로만 얻는다.
_MEMO_WAKE = "workspace_wake"

_Logger = logging.Logger | logging.LoggerAdapter[Any]


class _Stopped(Protocol):
    """kopf `DaemonStopped`에서 쓰는 부분: 멈춤 여부와, 멈추거나 시간이 지날 때까지 기다리기."""

    def __bool__(self) -> bool: ...

    def wait(self, timeout: float | None = None) -> Any: ...


def _wake_event(memo: MutableMapping[str, Any]) -> asyncio.Event:
    """객체별 memo의 깨우기 신호. 없으면 만들어 둔다.

    daemon과 event handler는 같은 이벤트 루프에서 돌고 이 함수에 `await`가 없어, 둘이 따로 만드는 경합이 없다.
    """
    event = memo.get(_MEMO_WAKE)
    if event is None:
        event = asyncio.Event()
        memo[_MEMO_WAKE] = event
    return event


async def reconcile_once(
    *,
    service: WorkspaceReconcileService,
    body: Mapping[str, Any],
    settings: OperatorSettings,
    logger: _Logger,
) -> float:
    """반영 한 번. 다음 반영까지 기다릴 초를 돌려준다. 예외는 모두 여기서 로그로 바꾼다(취소는 제외)."""
    try:
        # kopf는 daemon의 body를 이벤트마다 바꾸므로 시작 때 복사한 것 하나로 반영한다(SPEC 처리 흐름 0단계).
        workspace = Workspace.from_k8s(copy.deepcopy(dict(body)))
        outcome = await service.reconcile(workspace)
    except Exception as error:
        # 일시적 오류(래퍼의 K8sTransientError, 저장소가 그대로 올린 연결 실패·5xx)는 경고 한 줄,
        # 그 밖(거절, status 쓰기 실패 등)은 설정 오류나 버그일 수 있어 스택을 담은 에러다.
        if is_transient_error(error):
            logger.warning("일시적 오류, %s초 뒤 재시도: %s", settings.retry_s, error)
        else:
            logger.exception("예상 밖 오류, %s초 뒤 재시도", settings.retry_s)
        return settings.retry_s
    if outcome is ReconcileOutcome.PENDING:
        return settings.retry_s
    return settings.reconcile_interval_s


async def _wait(stopped: _Stopped, wake: asyncio.Event, delay: float) -> None:
    """멈춤 신호, 깨우기 신호, delay초 중 먼저 오는 것까지 기다린다."""

    async def sleep() -> None:
        await stopped.wait(delay)

    waiters = [asyncio.create_task(sleep()), asyncio.create_task(wake.wait())]
    try:
        await asyncio.wait(waiters, return_when=asyncio.FIRST_COMPLETED)
    finally:
        # 남은 쪽을 정리한다(daemon이 취소될 때도).
        for waiter in waiters:
            waiter.cancel()
        await asyncio.gather(*waiters, return_exceptions=True)


async def run_workspace(
    stopped: _Stopped,
    body: Mapping[str, Any],
    memo: MutableMapping[str, Any],
    logger: _Logger,
    **_: Any,
) -> None:
    """`Workspace` daemon: 멈추라고 할 때까지 반영하고 기다리기를 반복한다.

    깨우기 신호는 반영 전에 지운다. 반영 중에 들어온 신호는 남아 있어, 반영이 끝나자마자 다시 반영한다.
    반환값은 없다(kopf가 status에 쓰려 하므로).
    """
    service: WorkspaceReconcileService = memo[MEMO_WORKSPACE_SERVICE]
    settings: OperatorSettings = memo[MEMO_SETTINGS]
    wake = _wake_event(memo)
    while not stopped:
        wake.clear()
        delay = await reconcile_once(
            service=service, body=body, settings=settings, logger=logger
        )
        await _wait(stopped, wake, delay)


async def on_workspace_event(
    body: Mapping[str, Any], memo: MutableMapping[str, Any], **_: Any
) -> None:
    """Watch 이벤트마다: 지워지는 중이 아니고 spec이 바뀌었으면(generation ≠ observedGeneration) daemon을 깨운다."""
    metadata = body.get("metadata") or {}
    if metadata.get("deletionTimestamp") is not None:
        return
    status = body.get("status") or {}
    if metadata.get("generation") != status.get("observedGeneration"):
        _wake_event(memo).set()


async def cleanup_workspace(
    body: Mapping[str, Any],
    memo: Mapping[str, Any],
    logger: _Logger,
    **_: Any,
) -> None:
    """delete handler: 이 CR이 소유한 하위 리소스가 모두 사라질 때까지 지우고 기다린다(SPEC "삭제 흐름").

    kopf `TemporaryError`는 쓰지 않는다(정상 기다림도 에러 로그로 남는다). 재시도에 상한은 없다.
    """
    service: WorkspaceReconcileService = memo[MEMO_WORKSPACE_SERVICE]
    settings: OperatorSettings = memo[MEMO_SETTINGS]
    while True:
        try:
            workspace = Workspace.from_k8s(copy.deepcopy(dict(body)))
            if await service.cleanup(workspace):
                return
        except Exception as error:
            # 일시적 오류(래퍼의 K8sTransientError, 저장소가 그대로 올린 연결 실패·5xx, 사용 구간 닫기의
            # DB 연결 실패·타임아웃)는 경고 한 줄, 그 밖(거절 등)은 설정 오류나 버그일 수 있어 스택을 담은 에러다.
            if is_transient_error(error) or is_transient_db_error(error):
                logger.warning(
                    "일시적 오류, %s초 뒤 재시도: %s", settings.retry_s, error
                )
            else:
                logger.exception("예상 밖 오류, %s초 뒤 재시도", settings.retry_s)
        await asyncio.sleep(settings.retry_s)


def register_workspace_handlers(settings: OperatorSettings) -> None:
    """`Workspace` handler 셋을 kopf에 등록한다. 예외는 모두 잡으므로 backoff는 안전망이다."""
    kopf.daemon(CRD_GROUP, CRD_VERSION, WORKSPACE_PLURAL, backoff=settings.retry_s)(
        run_workspace
    )
    kopf.on.event(CRD_GROUP, CRD_VERSION, WORKSPACE_PLURAL)(on_workspace_event)
    kopf.on.delete(CRD_GROUP, CRD_VERSION, WORKSPACE_PLURAL)(cleanup_workspace)
