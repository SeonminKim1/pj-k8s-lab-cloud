"""유저 네임스페이스 NetworkPolicy: Ingress 컨트롤러와 operator에서 오는 트래픽만 들어온다.

operator와 무관하게 정책만 본다. `build_tenant_manifests`의 NetworkPolicy를 관리자 권한으로 넣고,
busybox HTTP 서버 Pod에 여러 출처 Pod에서 `wget`을 시도한다. 기준: `docs/009-component-operator-tenant/spec.md`
"유저 네임스페이스 리소스". 만드는 것: `user-t*`·`t*-client` 네임스페이스, `kube-system`·`k8slab-system`의 `t*` Pod.
"""

import copy
import subprocess
from collections.abc import Iterator
from dataclasses import dataclass
from datetime import UTC, datetime
from enum import Enum

import pytest
from kubernetes import client

from src.core.operator_settings import load_operator_settings
from src.models.tenant_models import Tenant
from src.services.tenant_manifests import build_tenant_manifests
from tests.k8s.conftest import EXPECTED_CONTEXT, new_test_name, wait_until

IMAGE = "busybox:1.36"
PORT = 8080
# 정책 반영 지연(k3s kube-router)을 흡수하는 상한.
POLICY_TIMEOUT_S = 30
# Pod 시작(처음엔 이미지 받기 포함) 상한.
POD_START_TIMEOUT_S = 180
TRAEFIK_LABEL = {"app.kubernetes.io/name": "traefik"}
OPERATOR_LABEL = {"app.kubernetes.io/name": "k8slab-operator"}
# 테스트 Pod를 고르는 라벨. 강제 종료로 남은 Pod를 다음 실행 때 이 라벨로 지운다.
TEST_POD_LABEL = ("k8slab.io/test", "network-policy")
SYSTEM_NAMESPACES = ("kube-system", "k8slab-system")


class Reach(Enum):
    """출처 Pod에서 서버로 요청한 결과."""

    OK = "ok"
    BLOCKED = "blocked"  # wget이 실행됐지만 연결하지 못함(정책에 막힘)


@dataclass(frozen=True)
class Topology:
    """서버 Pod 주소와 출처 Pod들(이름 → (네임스페이스, Pod 이름))."""

    server_url: str
    sources: dict[str, tuple[str, str]]


def _pod(
    name: str, labels: dict[str, str], command: str, *, probe: bool = False
) -> dict:
    """테스트 Pod. 보안 기본값(비 root, 권한 상승 금지, 토큰 미장착)과 수명 상한을 둔다.

    강제 종료로 정리가 안 돼도 `restartPolicy: Never`와 `activeDeadlineSeconds`로 오래 남지 않는다.
    """
    container: dict = {
        "name": "main",
        "image": IMAGE,
        "command": ["sh", "-c", command],
        "securityContext": {
            "runAsNonRoot": True,
            "runAsUser": 65534,
            "allowPrivilegeEscalation": False,
            "capabilities": {"drop": ["ALL"]},
            # PSA restricted 조건(operator가 만든 유저 네임스페이스로 옮겨도 깨지지 않게).
            "seccompProfile": {"type": "RuntimeDefault"},
        },
    }
    if probe:
        # 노드(kubelet)에서 Pod로 가는 probe가 정책에 막히지 않는지도 함께 본다(Ready를 기다린다).
        container["readinessProbe"] = {
            "httpGet": {"path": "/", "port": PORT},
            "periodSeconds": 1,
        }
    return {
        "metadata": {
            "name": name,
            "labels": {**labels, TEST_POD_LABEL[0]: TEST_POD_LABEL[1]},
        },
        "spec": {
            "restartPolicy": "Never",
            "activeDeadlineSeconds": 600,
            "automountServiceAccountToken": False,
            "terminationGracePeriodSeconds": 0,
            "containers": [container],
        },
    }


def _network_policy(user_id: str) -> dict:
    """operator가 만드는 NetworkPolicy. 소유 Tenant가 없어 ownerReferences는 뺀다(가비지 컬렉터가 지운다)."""
    tenant = Tenant(name=user_id, uid="unused", created_at=datetime.now(UTC))
    manifests = build_tenant_manifests(tenant, load_operator_settings())
    [policy] = [m for m in manifests.namespaced if m["kind"] == "NetworkPolicy"]
    policy = copy.deepcopy(policy)
    del policy["metadata"]["ownerReferences"]
    return policy


def _ready_ip(core_api: client.CoreV1Api, namespace: str, name: str) -> str:
    """Pod가 Ready가 될 때까지 기다려 IP를 돌려준다."""
    ip: list[str] = []

    def ready() -> bool:
        pod = core_api.read_namespaced_pod(name, namespace)
        conditions = {c.type: c.status for c in pod.status.conditions or []}
        if conditions.get("Ready") == "True" and pod.status.pod_ip:
            ip.append(pod.status.pod_ip)
            return True
        return False

    assert wait_until(ready, timeout_s=POD_START_TIMEOUT_S, interval_s=1), (
        f"{namespace}/{name} 준비 안 됨"
    )
    return ip[0]


def _delete_system_test_pods(core_api: client.CoreV1Api) -> None:
    """시스템 네임스페이스의 테스트 Pod(라벨로 고름)를 지운다. 없으면 무시한다."""
    selector = f"{TEST_POD_LABEL[0]}={TEST_POD_LABEL[1]}"
    for ns in SYSTEM_NAMESPACES:
        for pod in core_api.list_namespaced_pod(ns, label_selector=selector).items:
            try:
                core_api.delete_namespaced_pod(
                    pod.metadata.name, ns, grace_period_seconds=0
                )
            except client.ApiException as error:
                if error.status != 404:
                    raise


@pytest.fixture(scope="module")
def topology(
    api_client: client.ApiClient, core_api: client.CoreV1Api
) -> Iterator[Topology]:
    """서버 Pod 하나와 출처 Pod 일곱. 모듈 하나에서 한 번만 만든다(Pod 시작이 느리다)."""
    _delete_system_test_pods(core_api)  # 강제 종료로 남은 것
    user_id = new_test_name()
    user_ns = f"user-{user_id}"
    client_ns = f"{user_id}-client"
    name = new_test_name()
    # 출처 이름 → (네임스페이스, 라벨). 시스템 네임스페이스에는 `t*` 이름으로만 만든다.
    sources = {
        "ingress": ("kube-system", TRAEFIK_LABEL),
        "operator": ("k8slab-system", OPERATOR_LABEL),
        "other_namespace": (client_ns, {}),
        "ingress_namespace_unlabeled": ("kube-system", {}),
        "traefik_label_elsewhere": (client_ns, TRAEFIK_LABEL),
        "traefik_label_same_namespace": (user_ns, TRAEFIK_LABEL),
        "same_namespace": (user_ns, {}),
    }
    try:
        for ns in (user_ns, client_ns):
            core_api.create_namespace({"metadata": {"name": ns}})
        # 정책을 Pod보다 먼저 만든다: 서버 readinessProbe가 정책 아래에서 통과하는지 본다.
        client.NetworkingV1Api(api_client).create_namespaced_network_policy(
            user_ns, _network_policy(user_id)
        )
        core_api.create_namespaced_pod(
            user_ns,
            _pod(
                "server",
                {"role": "server"},
                f"mkdir -p /tmp/www && echo ok > /tmp/www/index.html"
                f" && httpd -f -p {PORT} -h /tmp/www",
                probe=True,
            ),
        )
        pods: dict[str, tuple[str, str]] = {}
        for key, (ns, labels) in sources.items():
            pod_name = f"{name}-{key.replace('_', '-')}"
            core_api.create_namespaced_pod(ns, _pod(pod_name, labels, "sleep 600"))
            pods[key] = (ns, pod_name)
        server_ip = _ready_ip(core_api, user_ns, "server")
        for ns, pod_name in pods.values():
            _ready_ip(core_api, ns, pod_name)
        yield Topology(server_url=f"http://{server_ip}:{PORT}/", sources=pods)
    finally:
        # 하나가 실패해도 나머지를 지우도록 단계마다 따로 처리한다.
        _delete_system_test_pods(core_api)
        for ns in (user_ns, client_ns):
            try:
                core_api.delete_namespace(ns)
            except client.ApiException as error:
                if error.status != 404:
                    raise


def _reach(topology: Topology, source: str) -> Reach:
    """출처 Pod에서 서버로 HTTP 요청(2초 타임아웃). wget이 실행되지 못했으면(kubectl·Pod 문제) 실패시킨다.

    "막힘"은 wget이 돌았는데 연결하지 못한 경우만이다. 그래야 막힘이 정책 때문이라고 말할 수 있다.
    """
    namespace, pod = topology.sources[source]
    result = subprocess.run(
        [
            "kubectl",
            "--context",
            EXPECTED_CONTEXT,
            "exec",
            "-n",
            namespace,
            pod,
            "--",
            "wget",
            "-q",
            "-T",
            "2",
            "-O",
            "-",
            topology.server_url,
        ],
        capture_output=True,
        text=True,
        timeout=15,
        check=False,
    )
    if result.returncode == 0:
        assert result.stdout.strip() == "ok", result.stdout
        return Reach.OK
    assert result.stderr.startswith("wget:"), f"wget이 실행되지 않았다: {result.stderr}"
    return Reach.BLOCKED


# Ingress 컨트롤러(지정 네임스페이스 + 라벨)와 operator(`k8slab-system` + 라벨)는 들어온다.
@pytest.mark.parametrize("source", ["ingress", "operator"])
def test_allowed_sources(topology: Topology, source: str) -> None:
    assert wait_until(
        lambda: _reach(topology, source) is Reach.OK,
        timeout_s=POLICY_TIMEOUT_S,
        interval_s=1,
    )


# 막히는 출처. 네임스페이스와 라벨이 한 항목(AND)이어야 막히는 경우를 양쪽 다 둔다:
# - `ingress_namespace_unlabeled`: 항목을 둘로 나누면 Ingress 네임스페이스의 모든 Pod가 들어온다.
# - `traefik_label_same_namespace`: 나누면 `namespaceSelector` 없는 `podSelector`가 유저 네임스페이스의
#   그 라벨 Pod를 들인다.
# - `traefik_label_elsewhere`: `namespaceSelector: {}`(모든 네임스페이스) 같은 실수를 잡는다.
# 정책 반영 지연이 있어 막힐 때까지 기다린 뒤, 이어서 두 번 더 막히는지 본다.
@pytest.mark.parametrize(
    "source",
    [
        "other_namespace",
        "ingress_namespace_unlabeled",
        "traefik_label_elsewhere",
        "traefik_label_same_namespace",
        "same_namespace",
    ],
)
def test_blocked_sources(topology: Topology, source: str) -> None:
    # 서버가 살아 있어야 "막힘"이 정책 때문이라고 말할 수 있다.
    assert wait_until(
        lambda: _reach(topology, "ingress") is Reach.OK,
        timeout_s=POLICY_TIMEOUT_S,
        interval_s=1,
    )
    assert wait_until(
        lambda: _reach(topology, source) is Reach.BLOCKED,
        timeout_s=POLICY_TIMEOUT_S,
        interval_s=1,
    )
    assert _reach(topology, source) is Reach.BLOCKED
    assert _reach(topology, source) is Reach.BLOCKED
