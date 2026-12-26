"""배포 매니페스트(`deploy/app/base/`, `deploy/rbac/`)와 코드의 이름·라벨이 같은지 확인한다.

매니페스트는 손으로 쓰므로, 코드의 operator 이름이나 시스템 네임스페이스를 바꾸고 매니페스트를 빠뜨리면
유저 네임스페이스 NetworkPolicy가 operator를 막거나 권한이 붙지 않는다. 그런 어긋남을 여기서 잡는다.
"""

from pathlib import Path
from typing import Any

import yaml

from src.services.tenant_manifests import (
    API_QUOTA_READER_NAME,
    API_SERVICE_ACCOUNT,
    OPERATOR_POD_LABEL,
    OPERATOR_SERVICE_ACCOUNT,
    SYSTEM_NAMESPACE,
)

BASE_DIR = Path(__file__).resolve().parents[2] / "deploy" / "app" / "base"
RBAC_DIR = Path(__file__).resolve().parents[2] / "deploy" / "rbac"


def _load(file_name: str, kind: str) -> dict[str, Any]:
    """파일에서 `kind`인 문서 하나를 읽는다."""
    docs = yaml.safe_load_all((BASE_DIR / file_name).read_text())
    return next(doc for doc in docs if doc and doc["kind"] == kind)


def test_kustomization_namespace_is_system_namespace() -> None:
    kustomization = yaml.safe_load((BASE_DIR / "kustomization.yaml").read_text())
    assert kustomization["namespace"] == SYSTEM_NAMESPACE


def test_operator_pod_has_label_allowed_by_user_network_policy() -> None:
    deployment = _load("operator.yaml", "Deployment")
    key, value = OPERATOR_POD_LABEL
    assert deployment["spec"]["template"]["metadata"]["labels"][key] == value


def test_operator_runs_single_instance() -> None:
    # kopf peering이 없어 둘이 겹쳐 돌면 안 된다(docs/design-notes.md 11.3).
    spec = _load("operator.yaml", "Deployment")["spec"]
    assert spec["replicas"] == 1
    assert spec["strategy"]["type"] == "Recreate"


def test_ingress_backends_wait_before_shutdown() -> None:
    # Ingress 뒤의 Pod는 종료 전에 기다려야 Traefik이 엔드포인트 변경을 받기 전 요청을 잃지 않는다
    # (빼면 배포 직후 502·응답 없음, docs/design-notes.md 25.4).
    for file_name in ("api.yaml", "console.yaml"):
        container = _load(file_name, "Deployment")["spec"]["template"]["spec"][
            "containers"
        ][0]
        assert container["lifecycle"]["preStop"]["sleep"]["seconds"] >= 5


def test_service_accounts_match_code() -> None:
    operator = _load("operator.yaml", "Deployment")["spec"]["template"]["spec"]
    api = _load("api.yaml", "Deployment")["spec"]["template"]["spec"]
    assert operator["serviceAccountName"] == OPERATOR_SERVICE_ACCOUNT
    assert api["serviceAccountName"] == API_SERVICE_ACCOUNT


def _load_rbac(file_name: str, kind: str, name: str) -> dict[str, Any]:
    """`deploy/rbac/`의 파일에서 `kind`·이름이 맞는 문서 하나를 읽는다."""
    docs = yaml.safe_load_all((RBAC_DIR / file_name).read_text())
    return next(
        doc
        for doc in docs
        if doc and doc["kind"] == kind and doc["metadata"]["name"] == name
    )


# API용 Quota 읽기 ClusterRole이 코드의 RoleBinding 이름으로 있고, 동사는 `get`뿐이다(docs/028 spec).
# operator는 `bind` 없이 이 역할을 묶으므로 동사가 operator가 가진 `resourcequotas` 동사 안에 들어야 한다.
# 벗어나면 RoleBinding apply가 권한 상승으로 거절되어 `Tenant`가 `Ready`가 되지 않는다.
def test_api_quota_reader_within_operator_verbs() -> None:
    role = _load_rbac("api.yaml", "ClusterRole", API_QUOTA_READER_NAME)
    assert role["rules"] == [
        {"apiGroups": [""], "resources": ["resourcequotas"], "verbs": ["get"]}
    ]
    operator = _load_rbac("operator.yaml", "ClusterRole", OPERATOR_SERVICE_ACCOUNT)
    # `resourceNames`로 좁힌 규칙은 이름 없는 RoleBinding의 권한 상승 검사를 통과시키지 못하므로 세지 않는다.
    operator_verbs = {
        verb
        for rule in operator["rules"]
        if "" in rule["apiGroups"]
        and "resourcequotas" in rule["resources"]
        and not rule.get("resourceNames")
        for verb in rule["verbs"]
    }
    assert set(role["rules"][0]["verbs"]) <= operator_verbs


# API에는 kube-system의 Traefik Pod만 8000 포트로 들어온다. 두 셀렉터는 from 항목 하나에 함께 있어야 한다
# (나누면 OR가 되어 다른 네임스페이스의 traefik 라벨 Pod나 kube-system 전체가 들어온다).
def test_api_network_policy_allows_only_traefik() -> None:
    docs = yaml.safe_load_all((BASE_DIR / "network-policy.yaml").read_text())
    policy = next(d for d in docs if d and d["metadata"]["name"] == "api")
    api = _load("api.yaml", "Deployment")
    assert (
        policy["spec"]["podSelector"]["matchLabels"]
        == api["spec"]["template"]["metadata"]["labels"]
    )
    assert policy["spec"]["policyTypes"] == ["Ingress"]
    assert policy["spec"]["ingress"] == [
        {
            "from": [
                {
                    "namespaceSelector": {
                        "matchLabels": {"kubernetes.io/metadata.name": "kube-system"}
                    },
                    "podSelector": {
                        "matchLabels": {"app.kubernetes.io/name": "traefik"}
                    },
                }
            ],
            "ports": [{"port": 8000}],
        }
    ]


# 믿을 프록시는 Pod 대역으로 좁힌다. 이미지에 "*"가 남으면 X-Forwarded-For 맨 왼쪽(위조 가능)을 쓴다.
def test_api_trusts_only_cluster_proxies() -> None:
    container = _load("api.yaml", "Deployment")["spec"]["template"]["spec"][
        "containers"
    ][0]
    env = {item["name"]: item["value"] for item in container["env"]}
    assert env["FORWARDED_ALLOW_IPS"] == "10.42.0.0/16"
    dockerfile = (BASE_DIR.parents[2] / "backend" / "Dockerfile").read_text()
    assert "--forwarded-allow-ips" not in dockerfile
    assert '"--proxy-headers"' in dockerfile


# 운영 Traefik은 출발 주소를 보존하고(externalTrafficPolicy: Local), 로컬 k3d는 IP 한도를 올린다.
def test_overlay_rate_limit_settings() -> None:
    overlays = BASE_DIR.parent / "overlays"
    tls = yaml.safe_load_all((overlays / "prod" / "tls.yaml").read_text())
    traefik = next(d for d in tls if d and d["kind"] == "HelmChartConfig")
    values = yaml.safe_load(traefik["spec"]["valuesContent"])
    assert values["service"]["spec"]["externalTrafficPolicy"] == "Local"
    local = yaml.safe_load((overlays / "local" / "kustomization.yaml").read_text())
    api_patch = next(p for p in local["patches"] if p["target"]["name"] == "api")
    assert yaml.safe_load(api_patch["patch"])[0]["value"] == {
        "name": "AUTH_IP_LIMIT",
        "value": "1000",
    }
