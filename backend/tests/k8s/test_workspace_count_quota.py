"""workspace 개수 Quota의 사용량이 실제보다 낮게 덮어쓰이지 않는지 확인한다(`docs/design-notes.md` 13.1).

Quota 컨트롤러는 같은 네임스페이스에서 그 Quota가 세는 리소스(PVC·Pod 등)가 지워지면 Quota 전체를
다시 센다. 이때 workspace 개수를 아직 최신이 아닌 캐시로 세어 낮게 덮어쓰면, 그 사이 한도를 넘는
생성이 통과한다. 개수만 세는 Quota로 나눴으므로 PVC 삭제가 개수 재계산을 부르지 않아야 한다.

operator 없이, `build_tenant_manifests`가 만든 Quota 둘을 그대로(ownerReferences만 빼고) 만든다.
많이 만들어 봐야 하므로 개수 한도만 크게 바꾼다. 확률적인 경합이라 한 바퀴의 통과가 증명은 아니다.
두 Quota를 하나로 합치면 이 테스트가 실패한다(k3d 실측 5번 중 5번, 분리한 지금 구성은 5번 모두 통과).
"""

import threading
from datetime import UTC, datetime
from typing import Any

from kubernetes import client

from src.core.operator_settings import OperatorSettings
from src.models.tenant_models import Tenant
from src.models.workspace_models import (
    CRD_API_VERSION,
    CRD_GROUP,
    CRD_VERSION,
    WORKSPACE_PLURAL,
)
from src.services.tenant_manifests import (
    QUOTA_NAME,
    WORKSPACE_COUNT_KEY,
    WORKSPACE_COUNT_QUOTA_NAME,
    build_tenant_manifests,
)
from tests.k8s.conftest import wait_until

# 만들어 볼 workspace 수. 합친 Quota(변이)에서는 5번 모두 낮은 사용량이 보였다(150개는 4번 중 1번).
CREATES = 600
# 실험을 위해 개수 한도만 넉넉히 올린다(나머지 키·이름은 실제 매니페스트 그대로).
TEST_COUNT_LIMIT = "1000"
_SETTINGS = OperatorSettings(
    quota_cpu="2",
    quota_memory="4Gi",
    quota_storage="100Gi",
    quota_pvc=1000,
    ingress_namespace="kube-system",
    ingress_pod_label=("app.kubernetes.io/name", "traefik"),
    reconcile_interval_s=60.0,
    retry_s=2.0,
    request_timeout_s=5.0,
    unschedulable_timeout_s=300.0,
    workspace_host_domain="127.0.0.1.sslip.io",
    workspace_url_scheme="http",
    workspace_url_port=8080,
)


def _quotas(user_id: str) -> list[dict[str, Any]]:
    """실제 매니페스트의 ResourceQuota들. 소유 Tenant가 없으므로 ownerReferences는 뺀다(GC가 지운다)."""
    tenant = Tenant.model_validate(
        {
            "name": user_id,
            "uid": "00000000-0000-0000-0000-000000000000",
            "created_at": datetime(2026, 12, 18, tzinfo=UTC),
        }
    )
    quotas = [
        m
        for m in build_tenant_manifests(tenant, _SETTINGS).namespaced
        if m["kind"] == "ResourceQuota"
    ]
    for quota in quotas:
        del quota["metadata"]["ownerReferences"]
        if WORKSPACE_COUNT_KEY in quota["spec"]["hard"]:
            quota["spec"]["hard"][WORKSPACE_COUNT_KEY] = TEST_COUNT_LIMIT
    return quotas


def _count_used(core_api: client.CoreV1Api, namespace: str) -> int | None:
    quota = core_api.read_namespaced_resource_quota(
        WORKSPACE_COUNT_QUOTA_NAME, namespace
    )
    used = (quota.status.used or {}) if quota.status else {}
    return int(used[WORKSPACE_COUNT_KEY]) if WORKSPACE_COUNT_KEY in used else None


def _pvc_counted(core_api: client.CoreV1Api, namespace: str) -> bool:
    """실행 Quota(`QUOTA_NAME`)가 PVC 개수를 세기 시작했으면 True."""
    quota = core_api.read_namespaced_resource_quota(QUOTA_NAME, namespace)
    return "persistentvolumeclaims" in (
        (quota.status.used or {}) if quota.status else {}
    )


# workspace를 만드는 동안 다른 스레드가 PVC를 만들고 지워도, 만든 직후 읽은 개수 사용량이
# 지금까지 만든 수보다 작아지지 않는다.
def test_pvc_churn_does_not_lower_workspace_count(
    core_api: client.CoreV1Api,
    custom_api: client.CustomObjectsApi,
    namespace: str,
    user_id: str,
) -> None:
    for quota in _quotas(user_id):
        core_api.create_namespaced_resource_quota(namespace, quota)
    # 두 Quota가 모두 세기 시작해야 한다. 실행 Quota가 아직이면 PVC 생성이 403
    # `status unknown for quota`로 거절돼, 개수와 상관없이 churn 스레드가 실패한다.
    assert wait_until(lambda: _count_used(core_api, namespace) == 0, timeout_s=10)
    assert wait_until(lambda: _pvc_counted(core_api, namespace), timeout_s=10)

    stop = threading.Event()
    churn_errors: list[BaseException] = []

    def churn() -> None:
        # PVC를 만들고 바로 지운다. 지우기가 Quota 재계산을 부른다.
        i = 0
        try:
            while not stop.is_set():
                core_api.create_namespaced_persistent_volume_claim(
                    namespace,
                    {
                        "metadata": {"name": f"churn-{i}"},
                        "spec": {
                            "accessModes": ["ReadWriteOnce"],
                            "resources": {"requests": {"storage": "1Mi"}},
                        },
                    },
                )
                core_api.delete_namespaced_persistent_volume_claim(
                    f"churn-{i}", namespace
                )
                i += 1
        except BaseException as error:  # noqa: BLE001 - 메인 스레드에서 다시 단언한다
            churn_errors.append(error)

    worker = threading.Thread(target=churn)
    worker.start()
    lowered: list[tuple[int, int | None]] = []
    try:
        for created in range(1, CREATES + 1):
            custom_api.create_namespaced_custom_object(
                CRD_GROUP,
                CRD_VERSION,
                namespace,
                WORKSPACE_PLURAL,
                {
                    "apiVersion": CRD_API_VERSION,
                    "kind": "Workspace",
                    "metadata": {"name": f"w{created}"},
                    "spec": {
                        "type": "notebook",
                        "size": "small",
                        "desiredState": "Stopped",
                    },
                },
            )
            used = _count_used(core_api, namespace)
            if used is None or used < created:
                lowered.append((created, used))
    finally:
        stop.set()
        worker.join()
    assert churn_errors == []
    assert lowered == [], (
        f"개수 사용량이 실제보다 작았다(만든 수, used): {lowered[:10]}"
    )
