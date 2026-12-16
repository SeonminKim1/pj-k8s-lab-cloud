"""클러스터 테스트 공통 준비. 로컬 k3d(컨텍스트 `k3d-k8s-lab`)에만 붙는다.

테스트는 `user-t<16진수>` 네임스페이스와 `t`로 시작하는 Tenant만 만들고 끝나면 지운다.
CRD·권한은 `deploy/k3d/install.sh`로 미리 설치해 둔다.
"""

import secrets
from collections.abc import Iterator
from pathlib import Path

import pytest
from kubernetes import client, config

from src.core.k8s import build_k8s_api_client

EXPECTED_CONTEXT = "k3d-k8s-lab"
API_SERVICE_ACCOUNT = "system:serviceaccount:k8slab-system:k8slab-api"
REPO_ROOT = Path(__file__).resolve().parents[3]
INSTALL_SCRIPT = REPO_ROOT / "deploy" / "k3d" / "install.sh"


def pytest_collection_modifyitems(items: list[pytest.Item]) -> None:
    """이 폴더의 테스트에 `k8s` 마커를 붙인다(기본 실행에서 빠지게)."""
    here = Path(__file__).parent
    for item in items:
        if here in Path(item.fspath).parents:
            item.add_marker(pytest.mark.k8s)


def new_test_name() -> str:
    """테스트용 리소스 이름 조각: `t` + 16진수 12자(유저 ID·workspace 이름 형식을 모두 만족)."""
    return "t" + secrets.token_hex(6)


@pytest.fixture(scope="session")
def api_client() -> client.ApiClient:
    """관리자(현재 kubeconfig) 클라이언트. 다른 클러스터면 시작하지 않는다."""
    _, active = config.list_kube_config_contexts()
    if active["name"] != EXPECTED_CONTEXT:
        pytest.fail(
            f"클러스터 테스트는 {EXPECTED_CONTEXT}에서만 돌린다(현재 {active['name']})"
        )
    return build_k8s_api_client()


@pytest.fixture(scope="session")
def custom_api(api_client: client.ApiClient) -> client.CustomObjectsApi:
    return client.CustomObjectsApi(api_client)


@pytest.fixture(scope="session")
def core_api(api_client: client.ApiClient) -> client.CoreV1Api:
    return client.CoreV1Api(api_client)


@pytest.fixture(scope="session")
def api_sa_client() -> client.ApiClient:
    """API 서비스 계정으로 가장(impersonation)한 클라이언트. 권한 확인용이다."""
    api_client = build_k8s_api_client()
    api_client.set_default_header("Impersonate-User", API_SERVICE_ACCOUNT)
    return api_client


@pytest.fixture
def user_id() -> str:
    """테스트 유저 ID. 네임스페이스는 `user-{user_id}`."""
    return new_test_name()


@pytest.fixture
def namespace(core_api: client.CoreV1Api, user_id: str) -> Iterator[str]:
    """테스트마다 새 유저 네임스페이스. 끝나면 지운다(안의 CR도 함께 지워진다)."""
    name = f"user-{user_id}"
    core_api.create_namespace({"metadata": {"name": name}})
    yield name
    core_api.delete_namespace(name, propagation_policy="Background")
