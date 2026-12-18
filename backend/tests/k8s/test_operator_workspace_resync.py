"""주기 반영(이벤트 없이 다시 맞추기)을 기다리는 `Workspace` operator 시나리오.

`test_operator_workspace.py`는 깨우기와 주기 반영을 가려내려고 주기를 20초로 길게 둔다. 그 주기를 기다리는
시나리오만 짧은 주기로 여기서 돌려 시간을 줄인다(같은 도우미를 쓴다). 기준은 그 모듈과 같다.
"""

import pytest
from kubernetes import client

from tests.k8s.conftest import wait_until
from tests.k8s.test_operator_workspace import (
    GROUP,
    NAME,
    PLURAL,
    QUOTA_FAILED_TIMEOUT_S,
    QUOTA_RECOVER_TIMEOUT_S,
    RUNNING_TIMEOUT_S,
    VERSION,
    _children,
    _create,
    _status,
    _wait_phase,
    _wait_tenant,
)

pytestmark = pytest.mark.usefixtures("operator_process")

# small 하나만 들어가는 CPU 한도(시나리오 4), 짧은 주기.
OPERATOR_ENV_OVERRIDES = {
    "TENANT_QUOTA_CPU": "500m",
    "OPERATOR_RECONCILE_INTERVAL_S": "3",
    "OPERATOR_RETRY_S": "0.5",
}


@pytest.fixture
def user_namespace(custom_api: client.CustomObjectsApi, tenant_name: str) -> str:
    """Ready인 Tenant의 유저 네임스페이스."""
    _wait_tenant(custom_api, tenant_name, "Ready")
    return f"user-{tenant_name}"


# 손으로 바꾼 리소스가 돌아오기까지: 주기(3초) + 반영 한 번의 여유.
RESTORE_TIMEOUT_S = 15


# 3. 손으로 지운 Service와 바꾼 replicas는 다음 주기 반영에서 되돌아온다.
def test_restores_changed_resources(
    api_client: client.ApiClient,
    custom_api: client.CustomObjectsApi,
    core_api: client.CoreV1Api,
    user_namespace: str,
) -> None:
    _create(custom_api, user_namespace)
    _wait_phase(custom_api, user_namespace, "Running", timeout_s=RUNNING_TIMEOUT_S)

    # Deployment·Service 변경은 Workspace 이벤트가 아니라 깨우기가 없다. 되돌림은 주기 반영이 한다.
    core_api.delete_namespaced_service(NAME, user_namespace)
    client.AppsV1Api(api_client).patch_namespaced_deployment(
        NAME, user_namespace, {"spec": {"replicas": 0}}
    )

    def restored() -> bool:
        children = _children(api_client, user_namespace)
        return "Service" in children and children["Deployment"].spec.replicas == 1

    assert wait_until(restored, timeout_s=RESTORE_TIMEOUT_S, interval_s=0.5)


# 4. 한도를 넘는 둘째는 Failed(quota_exceeded)이고, 첫째를 지워 여유가 생기면 Running으로 회복한다.
def test_quota_exceeded_recovers(
    custom_api: client.CustomObjectsApi, user_namespace: str
) -> None:
    _create(custom_api, user_namespace, name="first")
    _wait_phase(
        custom_api,
        user_namespace,
        "Running",
        timeout_s=RUNNING_TIMEOUT_S,
        name="first",
    )
    _create(custom_api, user_namespace, name="second")
    _wait_phase(
        custom_api,
        user_namespace,
        "Failed",
        timeout_s=QUOTA_FAILED_TIMEOUT_S,
        name="second",
    )
    assert _status(custom_api, user_namespace, "second")["reason"] == "quota_exceeded"

    custom_api.delete_namespaced_custom_object(
        GROUP, VERSION, user_namespace, PLURAL, "first"
    )
    _wait_phase(
        custom_api,
        user_namespace,
        "Running",
        timeout_s=QUOTA_RECOVER_TIMEOUT_S,
        name="second",
    )
    assert "reason" not in _status(custom_api, user_namespace, "second")
