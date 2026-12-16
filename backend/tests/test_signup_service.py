import asyncio
import logging
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from typing import cast

import pytest
from urllib3.exceptions import MaxRetryError

from src.core.exception.my_exception import ErrorEnum, MyApiError
from src.repository.tenant_repository import TenantRepository
from src.repository.user_repository import UserRepository
from src.services.signup_service import SignupService
from src.services.user_service import UserService
from tests.fakes import FakeClock, FakeTenantRepository, FakeUserRepository
from tests.k8s_fakes import api_error

_NOW = datetime(2026, 12, 10, 1, 2, 3, 456000, tzinfo=UTC)
_EMAIL = "alice@example.com"
_PASSWORD = "correct-horse-battery"


@pytest.fixture
def tenants() -> FakeTenantRepository:
    return FakeTenantRepository()


@pytest.fixture
def service(tenants: FakeTenantRepository) -> Iterator[SignupService]:
    pool = ThreadPoolExecutor(max_workers=1)
    user_service = UserService(
        repository=cast(UserRepository, FakeUserRepository()),
        clock=FakeClock(_NOW),
        hash_executor=pool,
    )
    yield SignupService(
        user_service=user_service, tenant_repository=cast(TenantRepository, tenants)
    )
    pool.shutdown()


# 가입은 유저 응답(해시 없음)을 돌려주고, 그 유저 ID로 Tenant를 만든다.
async def test_signup_creates_tenant(
    service: SignupService, tenants: FakeTenantRepository
) -> None:
    response = await service.signup(email=_EMAIL, password=_PASSWORD)
    assert response.email == _EMAIL
    assert response.created_at == _NOW
    assert "password_hash" not in response.model_dump()
    assert tenants.ensured == [response.id]


# Tenant 생성이 실패해도(쿠버네티스 거절, 연결 실패·타임아웃, 예상 밖 오류) 가입은 성공하고 응답이 같다.
# 경고 로그에는 유저 ID가 있고 이메일·비밀번호는 없다.
@pytest.mark.parametrize(
    "error",
    [
        api_error(500, "internal error"),
        api_error(403, "forbidden"),
        MaxRetryError(None, "/apis/k8slab.io/v1alpha1/tenants", "timed out"),
        RuntimeError("Tenant가 409 뒤에 없습니다"),
    ],
)
async def test_signup_succeeds_when_tenant_fails(
    service: SignupService,
    tenants: FakeTenantRepository,
    caplog: pytest.LogCaptureFixture,
    error: Exception,
) -> None:
    tenants.error = error
    with caplog.at_level(logging.WARNING, logger="src.services.signup_service"):
        response = await service.signup(email=_EMAIL, password=_PASSWORD)
    assert response.email == _EMAIL
    assert tenants.ensured == [response.id]
    assert len(caplog.records) == 1
    assert caplog.records[0].levelno == logging.WARNING
    assert response.id in caplog.text
    assert _EMAIL not in caplog.text
    assert _PASSWORD not in caplog.text


# 요청 취소는 삼키지 않고 그대로 전파한다.
async def test_signup_propagates_cancel(
    service: SignupService, tenants: FakeTenantRepository
) -> None:
    tenants.error = asyncio.CancelledError()
    with pytest.raises(asyncio.CancelledError):
        await service.signup(email=_EMAIL, password=_PASSWORD)


# 이메일이 중복이면 유저를 만들지 않으므로 Tenant도 만들지 않는다.
async def test_signup_duplicated_skips_tenant(
    service: SignupService, tenants: FakeTenantRepository
) -> None:
    first = await service.signup(email=_EMAIL, password=_PASSWORD)
    with pytest.raises(MyApiError) as exc_info:
        await service.signup(email=_EMAIL, password=_PASSWORD)
    assert exc_info.value.error_enum is ErrorEnum.USER_EMAIL_DUPLICATED
    assert tenants.ensured == [first.id]
