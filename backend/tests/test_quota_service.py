"""QuotaService: SPEC 비즈니스 로직 단계와 에러 케이스 표의 줄마다."""

from datetime import UTC, datetime
from typing import cast

import pytest
from kubernetes.client.exceptions import ApiException

from src.core.exception.my_exception import ErrorEnum, MyApiError
from src.models.tenant_models import TenantPhase
from src.models.user_models import User
from src.repository.tenant_repository import TenantRepository
from src.schemas.quota_response import QUOTA_EXAMPLE, QuotaItem, QuotaResponse
from src.services.k8s_service import (
    K8sQuotaService,
    K8sRejectedError,
    K8sTransientError,
    QuotaState,
)
from src.services.quota_service import QuotaService
from tests.fakes import FakeQuotaService, FakeTenantRepository, make_tenant
from tests.k8s_fakes import api_error

_OWNER = User(
    id="u3f9c2a1b7d0e",
    email="alice@example.com",
    password_hash="hash",
    created_at=datetime(2026, 12, 1, tzinfo=UTC),
)
_NS = "user-u3f9c2a1b7d0e"
# Quota 이름·키는 SPEC "값을 읽는 곳" 표의 값을 그대로 적는다(코드 상수를 다시 쓰지 않는다).
_COUNT = (_NS, "user-workspace-count")
_RUN = (_NS, "user-quota")


def _count_quota(*, used: str = "3", hard: str = "10") -> QuotaState:
    return QuotaState(
        hard={"count/workspaces.k8slab.io": hard},
        used={"count/workspaces.k8slab.io": used},
    )


def _run_quota(
    *, cpu: str = "1500m", memory: str = "3Gi", hard_cpu: str = "2"
) -> QuotaState:
    # 실제 실행 Quota처럼 응답에 쓰지 않는 키도 함께 있다.
    hard = {
        "requests.cpu": hard_cpu,
        "limits.cpu": hard_cpu,
        "requests.memory": "4Gi",
        "limits.memory": "4Gi",
        "requests.storage": "100Gi",
        "persistentvolumeclaims": "10",
    }
    used = {
        "requests.cpu": cpu,
        "limits.cpu": cpu,
        "requests.memory": memory,
        "limits.memory": memory,
        "requests.storage": "10Gi",
        "persistentvolumeclaims": "2",
    }
    return QuotaState(hard=hard, used=used)


@pytest.fixture
def tenants() -> FakeTenantRepository:
    repository = FakeTenantRepository()
    repository.tenants[_OWNER.id] = make_tenant(_OWNER.id)
    return repository


@pytest.fixture
def quotas() -> FakeQuotaService:
    service = FakeQuotaService()
    service.quotas[_COUNT] = _count_quota()
    service.quotas[_RUN] = _run_quota()
    return service


@pytest.fixture
def service(tenants: FakeTenantRepository, quotas: FakeQuotaService) -> QuotaService:
    return QuotaService(
        tenants=cast(TenantRepository, tenants), quotas=cast(K8sQuotaService, quotas)
    )


async def _not_ready(service: QuotaService) -> None:
    with pytest.raises(MyApiError) as info:
        await service.get_quota(_OWNER)
    assert info.value.error_enum is ErrorEnum.TENANT_NOT_READY


# 정상: 자기 네임스페이스의 Quota 둘을 읽어 개수·밀리코어·바이트로 돌려준다. 값은 /docs example과 같은 경우다.
async def test_get_quota(service: QuotaService, quotas: FakeQuotaService) -> None:
    result = await service.get_quota(_OWNER)

    assert result.model_dump() == QUOTA_EXAMPLE
    assert sorted(quotas.calls) == sorted([_COUNT, _RUN])


# /docs example이 응답 schema를 통과한다.
def test_example_is_valid() -> None:
    QuotaResponse.model_validate(QUOTA_EXAMPLE)


# 한도를 줄여 사용량이 한도보다 커도 그대로 준다(막대 자르기는 화면).
async def test_used_over_limit(service: QuotaService, quotas: FakeQuotaService) -> None:
    quotas.quotas[_RUN] = _run_quota(cpu="3", hard_cpu="1")

    result = await service.get_quota(_OWNER)

    assert result.cpu_millicores == QuotaItem(used=3000, limit=1000)


# Tenant가 없으면 준비 중이다. GET은 Tenant를 다시 만들지 않는다(부수 효과 없음).
async def test_tenant_missing(
    service: QuotaService, tenants: FakeTenantRepository, quotas: FakeQuotaService
) -> None:
    tenants.tenants.clear()

    await _not_ready(service)

    assert tenants.ensured == []
    assert quotas.calls == []


# Tenant가 Ready가 아니거나(status 없음 포함) 지워지는 중이면 Quota를 읽지 않고 준비 중이다
# (RoleBinding 전이라 Quota get이 403이 된다, SPEC "Tenant를 먼저 읽는 이유").
@pytest.mark.parametrize(
    ("phase", "deleting"),
    [
        (None, False),
        (TenantPhase.PENDING, False),
        (TenantPhase.FAILED, False),
        (TenantPhase.READY, True),
    ],
)
async def test_tenant_not_ready(
    service: QuotaService,
    tenants: FakeTenantRepository,
    quotas: FakeQuotaService,
    phase: TenantPhase | None,
    deleting: bool,
) -> None:
    tenants.tenants[_OWNER.id] = make_tenant(_OWNER.id, phase=phase, deleting=deleting)

    await _not_ready(service)

    assert quotas.calls == []


# 낡은 Ready: Quota가 없으면(404) 준비 중이다.
@pytest.mark.parametrize("key", [_COUNT, _RUN])
async def test_quota_missing(
    service: QuotaService, quotas: FakeQuotaService, key: tuple[str, str]
) -> None:
    del quotas.quotas[key]

    await _not_ready(service)


# Quota 컨트롤러가 아직 세지 않아 status에 키가 없으면 준비 중이다(한도·사용량 어느 쪽이든).
@pytest.mark.parametrize(
    ("key", "state"),
    [
        (_COUNT, QuotaState(hard={}, used={})),
        (_COUNT, QuotaState(hard={"count/workspaces.k8slab.io": "10"}, used={})),
        (_RUN, QuotaState(hard={}, used={})),
        (_RUN, QuotaState(hard=_run_quota().hard, used={"requests.cpu": "0"})),
        (_RUN, QuotaState(hard={"requests.cpu": "2"}, used=_run_quota().used)),
    ],
)
async def test_quota_status_not_counted(
    service: QuotaService,
    quotas: FakeQuotaService,
    key: tuple[str, str],
    state: QuotaState,
) -> None:
    quotas.quotas[key] = state

    await _not_ready(service)


# 값을 해석할 수 없으면 500이 아니라 준비 중이다(SPEC "값 바꾸기").
async def test_quota_value_invalid(
    service: QuotaService, quotas: FakeQuotaService
) -> None:
    quotas.quotas[_RUN] = _run_quota(memory="abc")

    await _not_ready(service)


# Ready 뒤의 403(RoleBinding이 아직 없거나 네임스페이스와 함께 사라짐)은 준비 중으로 답하고 경고 로그를 남긴다
# (SPEC 에러 케이스, 권한 설정 실수는 로그와 클러스터 테스트가 잡는다).
async def test_forbidden_after_ready_is_not_ready(
    service: QuotaService,
    quotas: FakeQuotaService,
    caplog: pytest.LogCaptureFixture,
) -> None:
    quotas.error = K8sRejectedError(
        status=403, kind="ResourceQuota", name="user-quota", message="forbidden"
    )

    await _not_ready(service)

    [record] = [r for r in caplog.records if r.name == "src.services.quota_service"]
    assert record.levelname == "WARNING"
    assert _NS in record.getMessage()


# 403이 아닌 거절과 일시적 오류는 바꾸지 않고 올린다(전역 핸들러가 500).
@pytest.mark.parametrize(
    "error",
    [
        K8sRejectedError(
            status=400, kind="ResourceQuota", name="user-quota", message="bad"
        ),
        K8sTransientError("ResourceQuota user-quota 요청 실패(503)"),
    ],
)
async def test_quota_errors_raise(
    service: QuotaService, quotas: FakeQuotaService, error: Exception
) -> None:
    quotas.error = error

    with pytest.raises(type(error)):
        await service.get_quota(_OWNER)


# Tenant 조회 실패도 바꾸지 않고 올린다(500). 저장소는 404 밖의 쿠버네티스 에러를 원래 예외로 올린다.
async def test_tenant_read_error_raises(
    service: QuotaService, tenants: FakeTenantRepository, quotas: FakeQuotaService
) -> None:
    tenants.get_error = api_error(503)

    with pytest.raises(ApiException):
        await service.get_quota(_OWNER)
    assert quotas.calls == []
