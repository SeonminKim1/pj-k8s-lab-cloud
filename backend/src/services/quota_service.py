"""내 쿼터 조회 규칙(`docs/028-api-quota/spec.md` "비즈니스 로직 단계").

값은 유저 네임스페이스 ResourceQuota의 `status`를 그대로 바꾼다. API는 한도 값을 따로 갖지 않는다.
`Tenant`를 먼저 본다: RoleBinding 전의 네임스페이스는 Quota `get`이 404가 아니라 403이라, 가입 직후의
정상 대기가 500이 되지 않게 `Ready`일 때만 Quota를 읽는다.
"""

from collections.abc import Callable

from src.core.exception.my_exception import ErrorEnum, MyApiError
from src.models.k8s_names import namespace_for
from src.models.tenant_models import TenantPhase
from src.models.user_models import User
from src.repository.tenant_repository import TenantRepository
from src.schemas.quota_response import QuotaItem, QuotaResponse
from src.services.k8s_service import K8sQuotaService, QuotaState
from src.services.quota_quantity import to_count, to_memory_bytes, to_millicores
from src.services.tenant_manifests import (
    QUOTA_NAME,
    WORKSPACE_COUNT_KEY,
    WORKSPACE_COUNT_QUOTA_NAME,
)

# 실행 Quota에서 읽는 키. operator가 `limits.*`도 같은 값으로 두므로 `requests.*`만 본다.
_CPU_KEY = "requests.cpu"
_MEMORY_KEY = "requests.memory"


def _item(
    state: QuotaState | None, key: str, convert: Callable[[str], int | None]
) -> QuotaItem | None:
    """Quota 하나의 key를 사용량·한도로. Quota가 없거나 키가 없거나 해석할 수 없으면 None(Quota 미준비)."""
    if state is None or key not in state.hard or key not in state.used:
        return None
    used = convert(state.used[key])
    limit = convert(state.hard[key])
    if used is None or limit is None:
        return None
    return QuotaItem(used=used, limit=limit)


class QuotaService:
    """현재 유저의 workspace 개수·CPU·메모리 쿼터. 쓰기가 없다."""

    def __init__(self, *, tenants: TenantRepository, quotas: K8sQuotaService) -> None:
        self._tenants = tenants
        self._quotas = quotas

    async def get_quota(self, owner: User) -> QuotaResponse:
        """`Tenant`가 `Ready`가 아니거나 Quota가 준비 전이면 `TENANT_NOT_READY`.

        Quota 조회의 403·일시적 오류는 바꾸지 않고 올린다(500. 권한 실패를 "준비 중"으로 숨기지 않는다).
        """
        tenant = await self._tenants.get(owner.id)
        # 없을 때 다시 만드는 것은 생성 API만 한다(GET에 부수 효과를 두지 않는다).
        if (
            tenant is None
            or tenant.deleting
            or tenant.status.phase is not TenantPhase.READY
        ):
            raise MyApiError(ErrorEnum.TENANT_NOT_READY)

        namespace = namespace_for(owner.id)
        count = await self._quotas.get_quota(
            namespace=namespace, name=WORKSPACE_COUNT_QUOTA_NAME
        )
        run = await self._quotas.get_quota(namespace=namespace, name=QUOTA_NAME)

        workspaces = _item(count, WORKSPACE_COUNT_KEY, to_count)
        cpu = _item(run, _CPU_KEY, to_millicores)
        memory = _item(run, _MEMORY_KEY, to_memory_bytes)
        if workspaces is None or cpu is None or memory is None:
            # 낡은 `Ready`(Quota 없음) 또는 Quota 컨트롤러가 아직 세지 않음.
            raise MyApiError(ErrorEnum.TENANT_NOT_READY)
        return QuotaResponse(
            workspaces=workspaces, cpu_millicores=cpu, memory_bytes=memory
        )
