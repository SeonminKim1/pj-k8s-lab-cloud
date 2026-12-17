from typing import Any, cast

import pytest
from kubernetes.client import CustomObjectsApi
from kubernetes.client.exceptions import ApiException

from src.repository.tenant_repository import TenantRepository
from tests.k8s_fakes import FakeCustomObjectsApi, api_error


def _obj(name: str = "u1") -> dict[str, Any]:
    return {
        "metadata": {
            "name": name,
            "uid": "uid-1",
            "creationTimestamp": "2026-12-17T00:00:00Z",
        }
    }


@pytest.fixture
def api() -> FakeCustomObjectsApi:
    return FakeCustomObjectsApi()


@pytest.fixture
def repository(api: FakeCustomObjectsApi) -> TenantRepository:
    return TenantRepository(cast(CustomObjectsApi, api), 3.0)


# 처음이면 만들어 돌려준다(Strict, spec은 빈 객체).
async def test_ensure_creates(
    api: FakeCustomObjectsApi, repository: TenantRepository
) -> None:
    api.set_result("create_cluster_custom_object", _obj())

    tenant = await repository.ensure("u1")

    assert tenant.name == "u1"
    kwargs = api.calls[0][1]
    assert kwargs["body"]["metadata"] == {"name": "u1"}
    assert kwargs["body"]["spec"] == {}
    assert kwargs["field_validation"] == "Strict"
    assert kwargs["plural"] == "tenants"


# 이미 있으면(409) 조회해서 돌려준다(멱등).
async def test_ensure_existing(
    api: FakeCustomObjectsApi, repository: TenantRepository
) -> None:
    api.set_result("create_cluster_custom_object", api_error(409))
    api.set_result("get_cluster_custom_object", _obj())

    tenant = await repository.ensure("u1")

    assert tenant.name == "u1"
    assert [method for method, _ in api.calls] == [
        "create_cluster_custom_object",
        "get_cluster_custom_object",
    ]


# 409 뒤에 없으면 예상 밖이라 올린다(500).
async def test_ensure_conflict_then_missing(
    api: FakeCustomObjectsApi, repository: TenantRepository
) -> None:
    api.set_result("create_cluster_custom_object", api_error(409))
    api.set_result("get_cluster_custom_object", api_error(404))
    with pytest.raises(RuntimeError):
        await repository.ensure("u1")


# 그 밖의 생성 실패는 올린다.
async def test_ensure_passes_other_errors(
    api: FakeCustomObjectsApi, repository: TenantRepository
) -> None:
    api.set_result("create_cluster_custom_object", api_error(403, "forbidden"))
    with pytest.raises(ApiException):
        await repository.ensure("u1")


# 조회: 없으면 None, 다른 실패는 올린다.
async def test_get(api: FakeCustomObjectsApi, repository: TenantRepository) -> None:
    api.set_result("get_cluster_custom_object", _obj(), api_error(404), api_error(500))

    assert (await repository.get("u1")) is not None
    assert (await repository.get("u1")) is None
    with pytest.raises(ApiException):
        await repository.get("u1")
