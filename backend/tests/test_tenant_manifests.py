from datetime import UTC, datetime
from typing import Any

import pytest

from src.core.operator_settings import OperatorSettings
from src.models.tenant_models import Tenant
from src.services.tenant_manifests import TenantManifests, build_tenant_manifests

_SETTINGS = OperatorSettings(
    quota_cpu="2",
    quota_memory="4Gi",
    quota_storage="100Gi",
    quota_pvc=10,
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

_TENANT = Tenant(
    name="u0123456789ab",
    uid="uid-1",
    created_at=datetime(2026, 12, 17, tzinfo=UTC),
)
_NS = "user-u0123456789ab"


@pytest.fixture
def manifests() -> TenantManifests:
    return build_tenant_manifests(_TENANT, _SETTINGS)


def _by_kind(manifests: TenantManifests) -> dict[str, dict[str, Any]]:
    return {m["kind"]: m for m in manifests.namespaced}


# 네임스페이스는 이름·라벨(PSA `restricted` 포함)·ownerReferences만 갖는다.
def test_namespace(manifests: TenantManifests) -> None:
    assert manifests.namespace == {
        "apiVersion": "v1",
        "kind": "Namespace",
        "metadata": {
            "name": _NS,
            "labels": {
                "app.kubernetes.io/managed-by": "k8slab-operator",
                "k8slab.io/tenant": "u0123456789ab",
                "pod-security.kubernetes.io/enforce": "restricted",
            },
            "ownerReferences": [
                {
                    "apiVersion": "k8slab.io/v1alpha1",
                    "kind": "Tenant",
                    "name": "u0123456789ab",
                    "uid": "uid-1",
                    "controller": True,
                }
            ],
        },
    }


# 네임스페이스 안 리소스 일곱은 이 순서·이름이고(개수 Quota가 실행 Quota보다 먼저), 모두 같은 라벨·ownerReferences(blockOwnerDeletion 없음)를 갖는다.
def test_namespaced_common_metadata(manifests: TenantManifests) -> None:
    assert [(m["kind"], m["metadata"]["name"]) for m in manifests.namespaced] == [
        ("ResourceQuota", "user-workspace-count"),
        ("ResourceQuota", "user-quota"),
        ("LimitRange", "user-limits"),
        ("NetworkPolicy", "allow-ingress-and-operator"),
        ("RoleBinding", "k8slab-api-secret-reader"),
        ("RoleBinding", "k8slab-operator-secret-manager"),
        ("RoleBinding", "k8slab-api-quota-reader"),
    ]
    for manifest in manifests.namespaced:
        metadata = manifest["metadata"]
        assert metadata["namespace"] == _NS
        # PSA 라벨은 네임스페이스에만 의미가 있다. 나머지 공통 라벨은 같다.
        assert metadata["labels"] == {
            "app.kubernetes.io/managed-by": "k8slab-operator",
            "k8slab.io/tenant": "u0123456789ab",
        }
        assert (
            metadata["ownerReferences"]
            == (manifests.namespace["metadata"]["ownerReferences"])
        )
        assert "blockOwnerDeletion" not in metadata["ownerReferences"][0]


# 실행 Quota 값은 설정에서 온다. workspace 개수(고정 10)는 개수만 세는 Quota에 따로 둔다.
# 한 Quota에 두면 PVC·Pod 삭제 때 개수가 낡은 캐시로 다시 세어져 한도가 뚫린다(design-notes 13.1).
def test_resource_quota(manifests: TenantManifests) -> None:
    quotas = {
        m["metadata"]["name"]: m["spec"]
        for m in manifests.namespaced
        if m["kind"] == "ResourceQuota"
    }
    assert quotas == {
        "user-workspace-count": {"hard": {"count/workspaces.k8slab.io": "10"}},
        "user-quota": {
            "hard": {
                "requests.cpu": "2",
                "limits.cpu": "2",
                "requests.memory": "4Gi",
                "limits.memory": "4Gi",
                "requests.storage": "100Gi",
                "persistentvolumeclaims": "10",
            }
        },
    }


# 설정을 바꾸면 Quota 값과 NetworkPolicy의 Ingress 출처가 따라 바뀐다.
def test_settings_flow_into_manifests() -> None:
    settings = OperatorSettings(
        quota_cpu="1500m",
        quota_memory="3G",
        quota_storage="50Gi",
        quota_pvc=3,
        ingress_namespace="ingress-nginx",
        ingress_pod_label=("app", "ingress"),
        reconcile_interval_s=60.0,
        retry_s=2.0,
        request_timeout_s=5.0,
        unschedulable_timeout_s=300.0,
        workspace_host_domain="127.0.0.1.sslip.io",
        workspace_url_scheme="http",
        workspace_url_port=8080,
    )
    kinds = _by_kind(build_tenant_manifests(_TENANT, settings))
    hard = kinds["ResourceQuota"]["spec"]["hard"]
    assert hard["requests.cpu"] == hard["limits.cpu"] == "1500m"
    assert hard["requests.memory"] == hard["limits.memory"] == "3G"
    assert hard["requests.storage"] == "50Gi"
    assert hard["persistentvolumeclaims"] == "3"
    ingress_source = kinds["NetworkPolicy"]["spec"]["ingress"][0]["from"][0]
    assert ingress_source == {
        "namespaceSelector": {
            "matchLabels": {"kubernetes.io/metadata.name": "ingress-nginx"}
        },
        "podSelector": {"matchLabels": {"app": "ingress"}},
    }


# LimitRange는 프리셋에서 만든다: 기본은 small, 최대는 large.
def test_limit_range(manifests: TenantManifests) -> None:
    assert _by_kind(manifests)["LimitRange"]["spec"] == {
        "limits": [
            {
                "type": "Container",
                "default": {"cpu": "500m", "memory": "1Gi"},
                "defaultRequest": {"cpu": "500m", "memory": "1Gi"},
                "max": {"cpu": "2", "memory": "4Gi"},
            },
            {"type": "PersistentVolumeClaim", "max": {"storage": "20Gi"}},
        ]
    }


# NetworkPolicy: 모든 Pod에 Ingress만 정하고, 출처 둘은 각각 네임스페이스와 Pod 라벨을 한 항목에 묶는다(AND).
def test_network_policy(manifests: TenantManifests) -> None:
    assert _by_kind(manifests)["NetworkPolicy"]["spec"] == {
        "podSelector": {},
        "policyTypes": ["Ingress"],
        "ingress": [
            {
                "from": [
                    {
                        "namespaceSelector": {
                            "matchLabels": {
                                "kubernetes.io/metadata.name": "kube-system"
                            }
                        },
                        "podSelector": {
                            "matchLabels": {"app.kubernetes.io/name": "traefik"}
                        },
                    },
                    {
                        "namespaceSelector": {
                            "matchLabels": {
                                "kubernetes.io/metadata.name": "k8slab-system"
                            }
                        },
                        "podSelector": {
                            "matchLabels": {"app.kubernetes.io/name": "k8slab-operator"}
                        },
                    },
                ]
            }
        ],
    }


# RoleBinding: API 서비스 계정에 Secret `get` ClusterRole을 이 네임스페이스에서만 묶는다.
# operator 서비스 계정에는 Secret 관리 ClusterRole을 이 네임스페이스에서만 묶는다(시스템 Secret은 못 읽게).
# API 서비스 계정에는 Quota `get` ClusterRole도 이 네임스페이스에서만 묶는다(쿼터 조회, api-quota).
@pytest.mark.parametrize(
    ("name", "service_account"),
    [
        ("k8slab-api-secret-reader", "k8slab-api"),
        ("k8slab-operator-secret-manager", "k8slab-operator"),
        ("k8slab-api-quota-reader", "k8slab-api"),
    ],
)
def test_role_bindings(
    manifests: TenantManifests, name: str, service_account: str
) -> None:
    (binding,) = [
        m
        for m in manifests.namespaced
        if m["kind"] == "RoleBinding" and m["metadata"]["name"] == name
    ]
    assert binding["roleRef"] == {
        "apiGroup": "rbac.authorization.k8s.io",
        "kind": "ClusterRole",
        "name": name,
    }
    assert binding["subjects"] == [
        {
            "kind": "ServiceAccount",
            "name": service_account,
            "namespace": "k8slab-system",
        }
    ]


# 매니페스트 안에서 dict를 공유하지 않는다(한 곳을 고쳐도 다른 곳이 바뀌지 않음).
def test_no_shared_dicts(manifests: TenantManifests) -> None:
    labels = manifests.namespace["metadata"]["labels"]
    labels["extra"] = "x"
    assert all("extra" not in m["metadata"]["labels"] for m in manifests.namespaced)


# 체험 계정(`trial`)의 개수 한도는 1이다. 실행 한도 Quota는 일반 유저와 같다.
def test_trial_workspace_count_quota(manifests: TenantManifests) -> None:
    trial = build_tenant_manifests(
        Tenant(
            name="trial", uid="uid-t", created_at=datetime(2026, 12, 26, tzinfo=UTC)
        ),
        _SETTINGS,
    )

    def quotas(m: TenantManifests) -> dict[str, Any]:
        return {
            q["metadata"]["name"]: q["spec"]
            for q in m.namespaced
            if q["kind"] == "ResourceQuota"
        }

    assert quotas(trial)["user-workspace-count"] == {
        "hard": {"count/workspaces.k8slab.io": "1"}
    }
    assert quotas(trial)["user-quota"] == quotas(manifests)["user-quota"]
