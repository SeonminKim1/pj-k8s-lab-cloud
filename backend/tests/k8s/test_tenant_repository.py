"""TenantRepository를 실제 클러스터에 붙여 확인한다."""

import asyncio
from collections.abc import Iterator

import pytest
from kubernetes import client

from src.models.tenant_models import TENANT_PLURAL
from src.models.workspace_models import CRD_GROUP, CRD_VERSION
from src.repository.tenant_repository import TenantRepository
from tests.k8s.conftest import new_test_name


@pytest.fixture
def repository(custom_api: client.CustomObjectsApi) -> TenantRepository:
    return TenantRepository(custom_api, 5.0)


@pytest.fixture
def tenant_name(custom_api: client.CustomObjectsApi) -> Iterator[str]:
    """테스트 Tenant 이름. 끝나면 지운다(없어도 무시)."""
    name = new_test_name()
    yield name
    try:
        custom_api.delete_cluster_custom_object(
            CRD_GROUP, CRD_VERSION, TENANT_PLURAL, name
        )
    except client.exceptions.ApiException as error:
        if error.status != 404:
            raise


# 동시에 여러 번 ensure해도 모두 같은 Tenant 하나를 돌려준다.
async def test_ensure_concurrent(
    repository: TenantRepository, tenant_name: str
) -> None:
    tenants = await asyncio.gather(*(repository.ensure(tenant_name) for _ in range(5)))

    assert {t.name for t in tenants} == {tenant_name}
    assert len({t.created_at for t in tenants}) == 1
    found = await repository.get(tenant_name)
    assert found is not None and found.status.phase is None  # operator가 아직 없다


# 없는 Tenant는 None.
async def test_get_missing(repository: TenantRepository) -> None:
    assert await repository.get(new_test_name()) is None
