"""operator 엔트리포인트. kopf가 이 모듈을 불러온다(API와 별도 프로세스, 하나만 실행).

실행: `uv run python -m kopf run --standalone --all-namespaces -m src.operators.main`
설정이 틀리면 import 때 `RuntimeError`로 프로세스가 바로 끝난다. kopf 설정의 기준은
`docs/009-component-operator-tenant/spec.md` "kopf 설정"이다. handler는 `Tenant`·`Workspace`를 다룬다.
"""

import asyncio
import contextlib
from typing import Any

import kopf

from src.core.db.postgres import check_connection, create_db_engine
from src.core.dependencies import (
    build_daily_usage_service,
    build_notebook_session,
    build_tenant_service,
    build_workspace_metering_service,
    build_workspace_reconcile_service,
)
from src.core.k8s import build_k8s_api_client
from src.core.operator_settings import load_operator_settings
from src.models.workspace_models import CRD_GROUP
from src.operators.billing_handlers import run_daily_usage_aggregation
from src.operators.tenant_handlers import (
    MEMO_SETTINGS,
    MEMO_TENANT_SERVICE,
    register_tenant_handlers,
)
from src.operators.usage_handlers import run_usage_sweep
from src.operators.workspace_handlers import (
    MEMO_WORKSPACE_SERVICE,
    register_workspace_handlers,
)
from src.services.notebook_service import NOTEBOOK_TIMEOUT_S

MEMO_API_CLIENT = "api_client"
MEMO_ENGINE = "engine"
# 노트북 HTTP 세션(유휴 확인). 이벤트 루프 안에서 만들어야 해 import 때가 아니라 startup에서 만든다.
MEMO_NOTEBOOK_SESSION = "notebook_session"
# DB 주기 작업 태스크 목록(고아 구간 훑기, 일 집계). cleanup이 엔진을 닫기 전에 모두 취소하고 기다린다.
MEMO_BACKGROUND_TASKS = "background_tasks"

SETTINGS = load_operator_settings()


@kopf.on.startup()
async def configure(settings: kopf.OperatorSettings, memo: kopf.Memo, **_: Any) -> None:
    """kopf 설정과 서비스 조립. handler보다 먼저 한 번 돈다."""
    # operator는 하나만 돈다(peering은 별도 CRD·권한이 필요하다). 명령의 --standalone과 같다.
    settings.peering.standalone = True
    # 클러스터 스코프 객체의 이벤트는 default 네임스페이스에 쌓이고 권한이 더 필요하다.
    settings.posting.enabled = False
    # 다루는 리소스가 정해져 있어 CRD watch가 필요 없다(끄지 않으면 권한 경고가 계속 남는다).
    settings.scanning.disabled = True
    # 진행 상태는 annotations에 둔다. CRD status는 스키마에 정의한 필드만 쓴다.
    settings.persistence.progress_storage = kopf.AnnotationsProgressStorage(
        prefix=CRD_GROUP
    )
    settings.persistence.diffbase_storage = kopf.AnnotationsDiffBaseStorage(
        prefix=CRD_GROUP
    )
    # 삭제·종료 때 반영 중이던 daemon이 끝나기를 기다리는 시간. 반영 한 번은 쿠버네티스 요청 10번 안쪽과
    # 유휴 확인의 노트북 요청 2번(`/api/status`·`/api/kernels`)이다(유휴 확인의 CR 조회·patch는 10번 안에 든다).
    # 기본값(None)은 거의 기다리지 않아, 반영 중이던 daemon의 finalizer가 60초 뒤 다시 확인될 때까지 남는다.
    settings.background.instant_exit_timeout = (
        SETTINGS.request_timeout_s * 10 + NOTEBOOK_TIMEOUT_S * 2
    )
    # 사용 구간을 기록할 DB(API와 같은 `DATABASE_URL`). 시작 때 닿는지 확인한다. 반영 중 끊김과 달리
    # 설정 오류일 가능성이 커 operator를 끝낸다. 일반 예외는 kopf가 startup handler를 계속 다시 돌리므로
    # PermanentError로 바꾼다(재시작은 배포의 재시작 정책). 메시지에 접속 정보는 싣지 않는다.
    engine = create_db_engine()
    try:
        await check_connection(engine)
    except Exception as error:
        await engine.dispose()
        raise kopf.PermanentError(
            f"DB에 연결하지 못했다: {type(error).__name__}"
        ) from error
    memo[MEMO_ENGINE] = engine
    api_client = build_k8s_api_client()
    memo[MEMO_API_CLIENT] = api_client
    memo[MEMO_SETTINGS] = SETTINGS
    memo[MEMO_TENANT_SERVICE] = build_tenant_service(api_client, SETTINGS)
    metering = build_workspace_metering_service(
        engine=engine, api_client=api_client, settings=SETTINGS
    )
    notebook_session = build_notebook_session()
    memo[MEMO_NOTEBOOK_SESSION] = notebook_session
    memo[MEMO_WORKSPACE_SERVICE] = build_workspace_reconcile_service(
        api_client=api_client,
        settings=SETTINGS,
        metering=metering,
        notebook_session=notebook_session,
    )
    # 객체와 상관없는 DB 주기 작업: CR이 사라진 열린 구간 훑기, 일 집계. startup 안에서 돌리지 않고 태스크로
    # 띄운다(첫 회차는 바로 돈다): 실패가 startup 밖으로 나가면 kopf가 startup을 다시 돌린다.
    # 마지막에 띄워 앞 단계 실패 때 남지 않게 한다.
    memo[MEMO_BACKGROUND_TASKS] = [
        asyncio.create_task(
            run_usage_sweep(
                service=metering, interval_s=SETTINGS.usage_sweep_interval_s
            ),
            name="usage-sweep",
        ),
        asyncio.create_task(
            run_daily_usage_aggregation(
                service=build_daily_usage_service(engine),
                interval_s=SETTINGS.billing_interval_s,
            ),
            name="daily-usage",
        ),
    ]


@kopf.on.cleanup()
async def close(memo: kopf.Memo, **_: Any) -> None:
    """종료 때 DB 주기 작업 태스크를 멈추고 노트북 세션·쿠버네티스 클라이언트·DB 엔진을 닫는다."""
    tasks: list[asyncio.Task[None]] = memo.get(MEMO_BACKGROUND_TASKS, [])
    for task in tasks:
        task.cancel()
    for task in tasks:
        # 취소를 기다린다(엔진을 닫기 전에 쿼리가 끝나게). 취소 예외는 여기서 끝낸다.
        with contextlib.suppress(asyncio.CancelledError):
            await task
    notebook_session = memo.get(MEMO_NOTEBOOK_SESSION)
    if notebook_session is not None:
        await notebook_session.close()
    api_client = memo.get(MEMO_API_CLIENT)
    if api_client is not None:
        api_client.close()
    engine = memo.get(MEMO_ENGINE)
    if engine is not None:
        await engine.dispose()


register_tenant_handlers(SETTINGS)
register_workspace_handlers(SETTINGS)
