"""`Tenant` kopf handler. 판단은 `TenantService`에 두고, 여기서는 반복·기다림·로그 수준만 정한다.

daemon 하나가 객체 하나를 맡는다(타이머 대신 daemon인 이유: `docs/009-component-operator-tenant/spec.md`
"트리거 조건"). kopf 없이 단위 테스트할 수 있게 함수는 모듈 수준에 두고, 등록은 `register_tenant_handlers`가 한다.
"""

import logging
from collections.abc import Mapping
from typing import Any, Protocol

import kopf

from src.core.operator_settings import OperatorSettings
from src.models.tenant_models import TENANT_PLURAL, Tenant
from src.models.workspace_models import CRD_GROUP, CRD_VERSION
from src.services.k8s_service import is_transient_error
from src.services.tenant_service import ReconcileOutcome, TenantService

# memo에 두는 값의 이름. main.py의 startup handler가 채운다.
MEMO_TENANT_SERVICE = "tenant_service"
MEMO_SETTINGS = "settings"


class _Stopped(Protocol):
    """kopf `DaemonStopped`에서 쓰는 부분: 멈춤 여부와, 멈추거나 시간이 지날 때까지 기다리기."""

    def __bool__(self) -> bool: ...

    async def wait(self, timeout: float | None = None) -> Any: ...


async def reconcile_once(
    *,
    service: TenantService,
    body: Mapping[str, Any],
    settings: OperatorSettings,
    logger: logging.Logger | logging.LoggerAdapter[Any],
) -> float:
    """반영 한 번. 다음 반영까지 기다릴 초를 돌려준다. 예외는 모두 여기서 로그로 바꾼다(취소는 제외)."""
    try:
        outcome = await service.reconcile(Tenant.from_k8s(dict(body)))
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


async def run_tenant(
    stopped: _Stopped,
    body: Mapping[str, Any],
    memo: Mapping[str, Any],
    logger: logging.Logger | logging.LoggerAdapter[Any],
    **_: Any,
) -> None:
    """`Tenant` daemon: 멈추라고 할 때까지 반영하고 기다리기를 반복한다.

    body는 kopf가 이벤트마다 갱신하는 최신 객체다. `Tenant`가 지워지기 시작하면 kopf가 stopped를 켜고,
    기다리던 중이면 바로 깨어나 끝난다. 반환값은 없다(kopf가 status에 쓰려 하므로).
    """
    service: TenantService = memo[MEMO_TENANT_SERVICE]
    settings: OperatorSettings = memo[MEMO_SETTINGS]
    while not stopped:
        delay = await reconcile_once(
            service=service, body=body, settings=settings, logger=logger
        )
        await stopped.wait(delay)


def register_tenant_handlers(settings: OperatorSettings) -> None:
    """`Tenant` daemon을 kopf에 등록한다. 예외는 모두 잡으므로 backoff는 안전망이다."""
    kopf.daemon(CRD_GROUP, CRD_VERSION, TENANT_PLURAL, backoff=settings.retry_s)(
        run_tenant
    )
