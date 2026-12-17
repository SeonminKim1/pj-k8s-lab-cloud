"""operator 엔트리포인트. kopf가 이 모듈을 불러온다(API와 별도 프로세스, 하나만 실행).

실행: `uv run python -m kopf run --standalone --all-namespaces -m src.operators.main`
설정이 틀리면 import 때 `RuntimeError`로 프로세스가 바로 끝난다. kopf 설정의 기준은
`docs/009-component-operator-tenant/spec.md` "kopf 설정"이다. handler는 `Tenant`·`Workspace`를 다룬다.
"""

from typing import Any

import kopf

from src.core.dependencies import (
    build_tenant_service,
    build_workspace_reconcile_service,
)
from src.core.k8s import build_k8s_api_client
from src.core.operator_settings import load_operator_settings
from src.models.workspace_models import CRD_GROUP
from src.operators.tenant_handlers import (
    MEMO_SETTINGS,
    MEMO_TENANT_SERVICE,
    register_tenant_handlers,
)
from src.operators.workspace_handlers import (
    MEMO_WORKSPACE_SERVICE,
    register_workspace_handlers,
)

MEMO_API_CLIENT = "api_client"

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
    # 삭제·종료 때 반영 중이던 daemon이 끝나기를 기다리는 시간. 반영 한 번은 요청 10번 안쪽이다.
    # 기본값(None)은 거의 기다리지 않아, 반영 중이던 daemon의 finalizer가 60초 뒤 다시 확인될 때까지 남는다.
    settings.background.instant_exit_timeout = SETTINGS.request_timeout_s * 10
    api_client = build_k8s_api_client()
    memo[MEMO_API_CLIENT] = api_client
    memo[MEMO_SETTINGS] = SETTINGS
    memo[MEMO_TENANT_SERVICE] = build_tenant_service(api_client, SETTINGS)
    memo[MEMO_WORKSPACE_SERVICE] = build_workspace_reconcile_service(
        api_client, SETTINGS
    )


@kopf.on.cleanup()
async def close(memo: kopf.Memo, **_: Any) -> None:
    """종료 때 쿠버네티스 클라이언트를 닫는다."""
    api_client = memo.get(MEMO_API_CLIENT)
    if api_client is not None:
        api_client.close()


register_tenant_handlers(SETTINGS)
register_workspace_handlers(SETTINGS)
