"""QuotaService를 실제 저장소·Quota 읽기 래퍼로 조립해 클러스터에서 확인한다(`docs/028-api-quota/spec.md`).

- 저장소·래퍼는 API 서비스 계정으로 가장한 클라이언트(`api_sa_client`)로 만든다. 그래서 operator가 만든
  RoleBinding(`k8slab-api-quota-reader`)으로 Quota를 읽을 수 있는지도 함께 확인된다.
- operator의 CPU·메모리 한도를 기본값(2코어, 4Gi)과 다르게 띄워, 응답 한도가 환경 변수를 따르는지 본다.
- HTTP 층은 띄우지 않는다. HTTP는 `tests/test_quota_router.py`가 가짜로 본다.
"""

import asyncio
import time
from datetime import UTC, datetime
from typing import Any

import pytest
from kubernetes import client

from src.core.dependencies import (
    build_k8s_secret_service,
    build_tenant_repository,
    build_workspace_repository,
)
from src.core.exception.my_exception import ErrorEnum, MyApiError
from src.models.user_models import User
from src.models.workspace_models import CRD_GROUP, CRD_VERSION, WORKSPACE_PLURAL
from src.schemas.quota_response import QuotaItem, QuotaResponse
from src.schemas.workspace_request import CreateWorkspaceRequest
from src.services.k8s_service import K8sQuotaService
from src.services.quota_service import QuotaService
from src.services.workspace_service import WorkspaceService
from tests.k8s.conftest import new_test_name, wait_until

pytestmark = pytest.mark.usefixtures("operator_process")

# 기본값(2, 4Gi)과 다른 한도. 응답이 이 값이면 API가 값을 따로 갖지 않고 Quota를 읽은 것이다.
OPERATOR_ENV_OVERRIDES = {
    "TENANT_QUOTA_CPU": "1500m",
    "TENANT_QUOTA_MEMORY": "3Gi",
}

# operator가 돌고 있으면 Tenant를 만든 뒤 10초 안에 Ready다(component-operator-tenant SPEC).
READY_TIMEOUT_S = 10
# 생성 → Running(component-operator-workspace SPEC "시간 상한"). 이미지는 install.sh가 미리 받는다.
RUNNING_TIMEOUT_S = 180
# 삭제 → CR이 사라짐(component-operator-workspace SPEC "시간 상한").
DELETE_TIMEOUT_S = 60
# Quota 컨트롤러가 사용량을 다시 셀 때까지. 보통 몇 초다.
USED_TIMEOUT_S = 30

_LIMIT_CPU = 1500
_LIMIT_MEMORY = 3 * 1024**3
_EMPTY = QuotaResponse(
    workspaces=QuotaItem(used=0, limit=10),
    cpu_millicores=QuotaItem(used=0, limit=_LIMIT_CPU),
    memory_bytes=QuotaItem(used=0, limit=_LIMIT_MEMORY),
)
# small 하나가 실행 중일 때(500m, 1Gi. `SIZE_PRESETS`의 값을 SPEC 예시처럼 적는다).
_ONE_SMALL = QuotaResponse(
    workspaces=QuotaItem(used=1, limit=10),
    cpu_millicores=QuotaItem(used=500, limit=_LIMIT_CPU),
    memory_bytes=QuotaItem(used=1024**3, limit=_LIMIT_MEMORY),
)


@pytest.fixture
def quota_service(api_sa_client: client.ApiClient) -> QuotaService:
    """API 서비스 계정 권한으로 조립한 쿼터 서비스(`dependencies.get_quota_service`와 같은 조립)."""
    return QuotaService(
        tenants=build_tenant_repository(api_sa_client, 5.0),
        quotas=K8sQuotaService(
            core=client.CoreV1Api(api_sa_client), request_timeout_s=5.0
        ),
    )


@pytest.fixture
def workspace_service(api_sa_client: client.ApiClient) -> WorkspaceService:
    return WorkspaceService(
        workspaces=build_workspace_repository(api_sa_client, 5.0),
        tenants=build_tenant_repository(api_sa_client, 5.0),
        secrets=build_k8s_secret_service(api_sa_client, 5.0),
    )


def _user(user_id: str) -> User:
    return User(
        id=user_id,
        email=f"{user_id}@example.com",
        password_hash="unused",
        created_at=datetime(2026, 12, 23, tzinfo=UTC),
    )


async def _quota_or_none(service: QuotaService, user: User) -> QuotaResponse | None:
    """쿼터. 아직 준비 중(`TENANT_NOT_READY`)이면 None."""
    try:
        return await service.get_quota(user)
    except MyApiError as error:
        if error.error_enum is ErrorEnum.TENANT_NOT_READY:
            return None
        raise


async def _wait_quota(
    service: QuotaService, user: User, expected: QuotaResponse, *, timeout_s: float
) -> QuotaResponse | None:
    """응답이 expected가 될 때까지 다시 부른다. 마지막 응답을 돌려준다(고정 sleep 대신)."""
    deadline = time.monotonic() + timeout_s
    result = await _quota_or_none(service, user)
    while result != expected and time.monotonic() < deadline:
        await asyncio.sleep(0.5)
        result = await _quota_or_none(service, user)
    return result


def _quota_status(
    core_api: client.CoreV1Api, namespace: str, name: str
) -> dict[str, dict[str, Any]]:
    quota = core_api.read_namespaced_resource_quota(name, namespace)
    return {"hard": quota.status.hard, "used": quota.status.used}


def _phase(
    custom_api: client.CustomObjectsApi, namespace: str, name: str
) -> str | None:
    workspace = custom_api.get_namespaced_custom_object(
        CRD_GROUP, CRD_VERSION, namespace, WORKSPACE_PLURAL, name
    )
    return (workspace.get("status") or {}).get("phase")


def _exists(custom_api: client.CustomObjectsApi, namespace: str, name: str) -> bool:
    try:
        custom_api.get_namespaced_custom_object(
            CRD_GROUP, CRD_VERSION, namespace, WORKSPACE_PLURAL, name
        )
    except client.ApiException as error:
        if error.status == 404:
            return False
        raise
    return True


# Tenant가 없는 유저는 Quota를 읽지 않고 준비 중이다(RoleBinding 전이라 Quota get은 403이 된다).
async def test_without_tenant_is_not_ready(quota_service: QuotaService) -> None:
    with pytest.raises(MyApiError) as info:
        await quota_service.get_quota(_user(new_test_name()))
    assert info.value.error_enum is ErrorEnum.TENANT_NOT_READY


# Ready가 되면 API 계정으로 읽은 값이 한도 환경 변수와 같고, workspace가 Running이면 사용량이
# Quota `status`와 같다. 정상 흐름에서 500(403)이 나지 않는다.
async def test_quota_matches_resource_quota(
    quota_service: QuotaService,
    workspace_service: WorkspaceService,
    custom_api: client.CustomObjectsApi,
    core_api: client.CoreV1Api,
    tenant_name: str,
) -> None:
    user = _user(tenant_name)
    namespace = f"user-{tenant_name}"
    assert (
        await _wait_quota(quota_service, user, _EMPTY, timeout_s=READY_TIMEOUT_S)
        == _EMPTY
    )

    await workspace_service.create(
        owner=user,
        request=CreateWorkspaceRequest.model_validate(
            {"name": "nb", "type": "notebook"}
        ),
    )
    try:
        assert wait_until(
            lambda: _phase(custom_api, namespace, "nb") == "Running",
            timeout_s=RUNNING_TIMEOUT_S,
            interval_s=1,
        ), _phase(custom_api, namespace, "nb")

        result = await _wait_quota(
            quota_service, user, _ONE_SMALL, timeout_s=USED_TIMEOUT_S
        )
        assert result == _ONE_SMALL
        # 응답이 쿠버네티스 Quota `status`와 같은 값인지 원본과도 대조한다.
        run = _quota_status(core_api, namespace, "user-quota")
        count = _quota_status(core_api, namespace, "user-workspace-count")
        assert (run["hard"]["requests.cpu"], run["used"]["requests.cpu"]) == (
            "1500m",
            "500m",
        )
        assert (run["hard"]["requests.memory"], run["used"]["requests.memory"]) == (
            "3Gi",
            "1Gi",
        )
        assert count["used"]["count/workspaces.k8slab.io"] == "1"
    finally:
        # 하위 리소스까지 지워진 뒤 끝낸다. 남기면 다음 모듈의 operator가 지워지는 네임스페이스를 다룬다(conftest).
        await workspace_service.delete_workspace(owner=user, name="nb")
        assert wait_until(
            lambda: not _exists(custom_api, namespace, "nb"),
            timeout_s=DELETE_TIMEOUT_S,
            interval_s=1,
        )
