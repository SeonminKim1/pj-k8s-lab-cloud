"""`Tenant` → 유저 네임스페이스 리소스 매니페스트. 입력만으로 결과가 정해지는 순수 함수 모듈이다.

operator가 그대로 server-side apply할 완성된 매니페스트(라벨·ownerReferences 포함)를 만든다.
리소스와 값의 기준은 `docs/009-component-operator-tenant/spec.md` "유저 네임스페이스 리소스"다.
"""

from dataclasses import dataclass
from typing import Any

from src.core.operator_settings import OperatorSettings
from src.models.k8s_names import (
    MANAGED_BY_LABEL,
    OPERATOR_NAME,
    POD_SECURITY_ENFORCE_LABEL,
    POD_SECURITY_LEVEL,
    namespace_for,
)
from src.models.tenant_models import TENANT_KIND, Tenant, max_workspaces_for
from src.models.workspace_models import (
    CRD_API_VERSION,
    CRD_GROUP,
    SIZE_PRESETS,
    WORKSPACE_PLURAL,
    WorkspaceSize,
)

TENANT_LABEL = "k8slab.io/tenant"

# 리소스 이름. 네임스페이스마다 하나씩이라 고정 이름을 쓴다.
QUOTA_NAME = "user-quota"
# workspace 개수만 세는 Quota. 실행 한도(`QUOTA_NAME`)와 나눈다. 한 Quota에 두면 PVC·Pod가 지워질 때
# Quota 컨트롤러가 개수까지 다시 세는데, 아직 최신이 아닌 캐시로 세어 사용량을 낮게 덮어쓰고
# 그 사이 한도를 넘는 생성이 통과한다(k3d 실측, `docs/design-notes.md` 13.1).
WORKSPACE_COUNT_QUOTA_NAME = "user-workspace-count"
LIMIT_RANGE_NAME = "user-limits"
NETWORK_POLICY_NAME = "allow-ingress-and-operator"
# API 서비스 계정에 Secret `get`을 주는 RoleBinding. ClusterRole과 이름이 같다(`deploy/rbac/api.yaml`).
API_SECRET_READER_NAME = "k8slab-api-secret-reader"
# operator 서비스 계정에 이 네임스페이스의 Secret 권한(토큰 Secret 조회·apply·삭제)을 주는 RoleBinding.
# ClusterRole과 이름이 같다(`deploy/rbac/operator.yaml`). 클러스터 전체로 주지 않아 operator 버그로 시스템
# Secret에 닿지 않는다(뚫린 operator까지 막지는 못한다, docs/013 spec "권한").
OPERATOR_SECRET_MANAGER_NAME = "k8slab-operator-secret-manager"
# API 서비스 계정에 ResourceQuota `get`을 주는 RoleBinding(쿼터 조회, docs/028-api-quota). ClusterRole과 이름이 같다.
# operator는 `bind` 없이 이것을 묶는다: operator가 같은 권한을 이미 가져 권한 상승 검사를 통과한다.
API_QUOTA_READER_NAME = "k8slab-api-quota-reader"

# 플랫폼 구성요소가 사는 네임스페이스와 서비스 계정(`deploy/rbac/`).
SYSTEM_NAMESPACE = "k8slab-system"
API_SERVICE_ACCOUNT = "k8slab-api"
# operator 서비스 계정 이름은 operator 이름과 같다(`deploy/rbac/operator.yaml`).
OPERATOR_SERVICE_ACCOUNT = OPERATOR_NAME
# operator Pod를 고르는 라벨(배포 기능에서 operator Pod에 붙인다).
OPERATOR_POD_LABEL = ("app.kubernetes.io/name", OPERATOR_NAME)
# 모든 네임스페이스에 쿠버네티스가 자동으로 붙이는 이름 라벨.
NAMESPACE_NAME_LABEL = "kubernetes.io/metadata.name"

# Quota가 세는 workspace 개수 키(`count/<복수형>.<그룹>`).
WORKSPACE_COUNT_KEY = f"count/{WORKSPACE_PLURAL}.{CRD_GROUP}"


@dataclass(frozen=True)
class TenantManifests:
    """유저 네임스페이스와 그 안의 리소스. 네임스페이스를 먼저 apply해야 나머지를 만들 수 있다."""

    namespace: dict[str, Any]
    # 개수 ResourceQuota, 실행 ResourceQuota, LimitRange, NetworkPolicy, RoleBinding 셋(API Secret, operator Secret,
    # API Quota) 순서.
    # 개수 Quota가 먼저다: 옛 Tenant의 실행 Quota에서 개수 키가 빠지기 전에 새 Quota가 세기 시작해야 한다.
    namespaced: tuple[dict[str, Any], ...]


# 아래 헬퍼는 부를 때마다 새 dict를 만든다. 매니페스트 안에서 dict를 공유하지 않아,
# 한 곳을 고쳐도 다른 곳이 함께 바뀌지 않게 한다.


def _metadata(tenant: Tenant, *, name: str, namespace: str | None) -> dict[str, Any]:
    """공통 라벨과 소유 `Tenant`의 ownerReferences.

    `blockOwnerDeletion`은 붙이지 않는다. `Tenant` 삭제가 네임스페이스 정리를 기다릴 이유가 없다.
    """
    metadata: dict[str, Any] = {
        "name": name,
        "labels": {MANAGED_BY_LABEL: OPERATOR_NAME, TENANT_LABEL: tenant.name},
        "ownerReferences": [
            {
                "apiVersion": CRD_API_VERSION,
                "kind": TENANT_KIND,
                "name": tenant.name,
                "uid": tenant.uid,
                "controller": True,
            }
        ],
    }
    if namespace is not None:
        metadata["namespace"] = namespace
    return metadata


def _namespace(tenant: Tenant) -> dict[str, Any]:
    """유저 전용 네임스페이스. 라벨(PSA `restricted` 포함)과 ownerReferences만 둔다."""
    metadata = _metadata(tenant, name=namespace_for(tenant.name), namespace=None)
    # 템플릿이 보안 기본값을 잃어도 API 서버가 Pod 생성을 막는다(생성 때만 검사, 도는 Pod는 그대로).
    metadata["labels"][POD_SECURITY_ENFORCE_LABEL] = POD_SECURITY_LEVEL
    return {"apiVersion": "v1", "kind": "Namespace", "metadata": metadata}


def _workspace_count_quota(tenant: Tenant) -> dict[str, Any]:
    """유저당 workspace 개수 한도(체험 계정은 1). 이 Quota에는 다른 키를 넣지 않는다(`WORKSPACE_COUNT_QUOTA_NAME`)."""
    return {
        "apiVersion": "v1",
        "kind": "ResourceQuota",
        "metadata": _metadata(
            tenant,
            name=WORKSPACE_COUNT_QUOTA_NAME,
            namespace=namespace_for(tenant.name),
        ),
        "spec": {"hard": {WORKSPACE_COUNT_KEY: str(max_workspaces_for(tenant.name))}},
    }


def _resource_quota(tenant: Tenant, settings: OperatorSettings) -> dict[str, Any]:
    """유저당 동시 실행 한도(CPU·메모리·스토리지·PVC). 개수 한도는 따로 둔다.

    server-side apply라, 이전 버전이 이 Quota에 넣었던 개수 키는 다음 apply에서 빠진다.
    """
    return {
        "apiVersion": "v1",
        "kind": "ResourceQuota",
        "metadata": _metadata(
            tenant, name=QUOTA_NAME, namespace=namespace_for(tenant.name)
        ),
        "spec": {
            "hard": {
                "requests.cpu": settings.quota_cpu,
                "limits.cpu": settings.quota_cpu,
                "requests.memory": settings.quota_memory,
                "limits.memory": settings.quota_memory,
                "requests.storage": settings.quota_storage,
                "persistentvolumeclaims": str(settings.quota_pvc),
            }
        },
    }


def _limit_range(tenant: Tenant) -> dict[str, Any]:
    """안전망: 기본값은 가장 작은 프리셋, 최대는 가장 큰 프리셋(템플릿이 값을 고정하므로 평소엔 쓰이지 않는다)."""
    small = SIZE_PRESETS[WorkspaceSize.SMALL]
    large = SIZE_PRESETS[WorkspaceSize.LARGE]
    return {
        "apiVersion": "v1",
        "kind": "LimitRange",
        "metadata": _metadata(
            tenant, name=LIMIT_RANGE_NAME, namespace=namespace_for(tenant.name)
        ),
        "spec": {
            "limits": [
                {
                    "type": "Container",
                    "default": {"cpu": small.cpu, "memory": small.memory},
                    "defaultRequest": {"cpu": small.cpu, "memory": small.memory},
                    "max": {"cpu": large.cpu, "memory": large.memory},
                },
                {
                    "type": "PersistentVolumeClaim",
                    "max": {"storage": large.storage},
                },
            ]
        },
    }


def _allowed_source(namespace: str, pod_label: tuple[str, str]) -> dict[str, Any]:
    """허용 출처 하나. 네임스페이스와 Pod 라벨을 한 항목에 넣어 AND로 묶는다(나누면 OR가 된다)."""
    key, value = pod_label
    return {
        "namespaceSelector": {"matchLabels": {NAMESPACE_NAME_LABEL: namespace}},
        "podSelector": {"matchLabels": {key: value}},
    }


def _network_policy(tenant: Tenant, settings: OperatorSettings) -> dict[str, Any]:
    """들어오는 트래픽은 Ingress 컨트롤러와 operator만 허용. 같은 네임스페이스의 Pod끼리도 막힌다."""
    return {
        "apiVersion": "networking.k8s.io/v1",
        "kind": "NetworkPolicy",
        "metadata": _metadata(
            tenant, name=NETWORK_POLICY_NAME, namespace=namespace_for(tenant.name)
        ),
        "spec": {
            # 빈 selector: 네임스페이스의 모든 Pod. Ingress만 정해 나가는 트래픽은 막지 않는다.
            "podSelector": {},
            "policyTypes": ["Ingress"],
            "ingress": [
                {
                    "from": [
                        _allowed_source(
                            settings.ingress_namespace, settings.ingress_pod_label
                        ),
                        _allowed_source(SYSTEM_NAMESPACE, OPERATOR_POD_LABEL),
                    ]
                }
            ],
        },
    }


def _role_binding(tenant: Tenant, *, name: str, service_account: str) -> dict[str, Any]:
    """같은 이름의 ClusterRole을 이 네임스페이스에서만 시스템 서비스 계정에 묶는다."""
    return {
        "apiVersion": "rbac.authorization.k8s.io/v1",
        "kind": "RoleBinding",
        "metadata": _metadata(tenant, name=name, namespace=namespace_for(tenant.name)),
        "roleRef": {
            "apiGroup": "rbac.authorization.k8s.io",
            "kind": "ClusterRole",
            "name": name,
        },
        "subjects": [
            {
                "kind": "ServiceAccount",
                "name": service_account,
                "namespace": SYSTEM_NAMESPACE,
            }
        ],
    }


def _api_secret_reader(tenant: Tenant) -> dict[str, Any]:
    """API 서비스 계정이 이 네임스페이스의 Secret만 `get`하게 한다(노트북 토큰 표시용)."""
    return _role_binding(
        tenant, name=API_SECRET_READER_NAME, service_account=API_SERVICE_ACCOUNT
    )


def _operator_secret_manager(tenant: Tenant) -> dict[str, Any]:
    """operator 서비스 계정이 이 네임스페이스의 Secret만 다루게 한다(workspace 토큰 Secret)."""
    return _role_binding(
        tenant,
        name=OPERATOR_SECRET_MANAGER_NAME,
        service_account=OPERATOR_SERVICE_ACCOUNT,
    )


def _api_quota_reader(tenant: Tenant) -> dict[str, Any]:
    """API 서비스 계정이 이 네임스페이스의 ResourceQuota만 `get`하게 한다(쿼터 조회)."""
    return _role_binding(
        tenant, name=API_QUOTA_READER_NAME, service_account=API_SERVICE_ACCOUNT
    )


def build_tenant_manifests(
    tenant: Tenant, settings: OperatorSettings
) -> TenantManifests:
    """`Tenant` 하나의 네임스페이스와 그 안 리소스 일곱을 만든다."""
    return TenantManifests(
        namespace=_namespace(tenant),
        namespaced=(
            _workspace_count_quota(tenant),
            _resource_quota(tenant, settings),
            _limit_range(tenant),
            _network_policy(tenant, settings),
            _api_secret_reader(tenant),
            _operator_secret_manager(tenant),
            _api_quota_reader(tenant),
        ),
    )
