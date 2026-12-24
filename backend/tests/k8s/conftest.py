"""클러스터 테스트 공통 준비. 로컬 k3d(컨텍스트 `k3d-k8s-lab`)에만 붙는다.

테스트는 `user-t<16진수>`·`t<16진수>-client` 네임스페이스, `t`로 시작하는 Tenant,
`kube-system`·`k8slab-system`의 `t`로 시작하는 Pod(NetworkPolicy 출처)만 만들고 끝나면 지운다.
CRD·권한은 `deploy/k3d/install.sh`로 미리 설치해 둔다.

operator를 쓰는 테스트(`operator_process`)는 operator를 하위 프로세스로 직접 띄운다.
로컬에서 operator를 따로 켜 둔 채 돌리지 않는다(operator가 둘이 된다). 이 operator는 클러스터의 모든
Tenant를 반영하므로, 로컬 API로 가입해 생긴 `u*` Tenant에도 kopf finalizer가 남는다(테스트 뒤 정리는 `t*`만).
"""

import contextlib
import os
import re
import secrets
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request
from collections.abc import Callable, Iterator
from pathlib import Path

import pytest
import yaml
from kubernetes import client, config

from src.core.k8s import build_k8s_api_client
from tests.pg_test_db import DATABASE_TEST_URL

EXPECTED_CONTEXT = "k3d-k8s-lab"
API_SERVICE_ACCOUNT = "system:serviceaccount:k8slab-system:k8slab-api"
OPERATOR_NAMESPACE = "k8slab-system"
OPERATOR_SERVICE_ACCOUNT_NAME = "k8slab-operator"
# 테스트용 짧은 주기. 되돌림·회복 테스트가 이 주기 안에 끝난다.
# operator는 사용 구간을 기록하려고 시작 때 DB에 붙는다(`docs/016-component-metering`). 테스트 DB를 쓴다.
OPERATOR_TEST_ENV = {
    "OPERATOR_RECONCILE_INTERVAL_S": "2",
    "OPERATOR_RETRY_S": "0.5",
    "DATABASE_URL": DATABASE_TEST_URL,
    # 클러스터 밖 operator는 `*.svc` 이름을 풀 수 없어 노트북에 Traefik(k3d 8080)으로 붙는다
    # (`docs/034-component-idle-stop/spec.md` "노트북 주소"). 모든 모듈의 operator가 Running workspace마다 묻는다.
    "OPERATOR_NOTEBOOK_ENDPOINT": "http://127.0.0.1:8080",
}
KOPF_FINALIZER = "kopf.zalando.org/KopfFinalizerMarker"
# 하위 프로세스에 넘기지 않는 operator 설정(테스트가 기본값을 기대한다).
_OPERATOR_ENV_NAMES = frozenset(
    {
        "TENANT_QUOTA_CPU",
        "TENANT_QUOTA_MEMORY",
        "TENANT_QUOTA_STORAGE",
        "TENANT_QUOTA_PVC",
        "INGRESS_NAMESPACE",
        "INGRESS_POD_LABEL",
        "K8S_REQUEST_TIMEOUT_S",
        "WORKSPACE_UNSCHEDULABLE_TIMEOUT_S",
        "OPERATOR_USAGE_SWEEP_INTERVAL_S",
        "OPERATOR_BILLING_INTERVAL_S",
        "OPERATOR_IDLE_TIMEOUT_S",
        "OPERATOR_NOTEBOOK_ENDPOINT",
    }
)
# 권한 거절 줄. 상태 코드는 괄호로 감싼 `(403)`만 본다(ApiException·`K8sRejectedError` 표기).
# 맨 `403`을 찾으면 로그 시각의 밀리초(`12:00:00,403`)에 걸려 아무 거절 없이도 실패한다.
_DENIED = re.compile(r"forbidden|\(403\)", re.IGNORECASE)
REPO_ROOT = Path(__file__).resolve().parents[3]
BACKEND_ROOT = REPO_ROOT / "backend"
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


def wait_until(
    check: Callable[[], bool], *, timeout_s: float, interval_s: float = 0.2
) -> bool:
    """check가 True가 될 때까지 기다린다. 시간 안에 되면 True."""
    deadline = time.monotonic() + timeout_s
    while time.monotonic() < deadline:
        if check():
            return True
        time.sleep(interval_s)
    return check()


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


@pytest.fixture(scope="session")
def operator_sa_client() -> client.ApiClient:
    """operator 서비스 계정으로 가장한 클라이언트. 권한 거절 확인용이다(실행은 `operator_process`)."""
    api_client = build_k8s_api_client()
    api_client.set_default_header(
        "Impersonate-User",
        f"system:serviceaccount:{OPERATOR_NAMESPACE}:{OPERATOR_SERVICE_ACCOUNT_NAME}",
    )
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


def _operator_kubeconfig(api_client: client.ApiClient, path: Path) -> None:
    """operator 서비스 계정 토큰(TokenRequest, 1시간)으로 접속하는 kubeconfig를 path에 쓴다."""
    token = (
        client.CoreV1Api(api_client)
        .create_namespaced_service_account_token(
            OPERATOR_SERVICE_ACCOUNT_NAME,
            OPERATOR_NAMESPACE,
            client.AuthenticationV1TokenRequest(
                spec=client.V1TokenRequestSpec(audiences=[], expiration_seconds=3600)
            ),
        )
        .status.token
    )
    configuration = api_client.configuration
    cluster: dict[str, object] = {"server": configuration.host}
    if configuration.ssl_ca_cert:
        cluster["certificate-authority"] = configuration.ssl_ca_cert
    if not configuration.verify_ssl:
        cluster["insecure-skip-tls-verify"] = True
    path.write_text(
        yaml.safe_dump(
            {
                "apiVersion": "v1",
                "kind": "Config",
                "clusters": [{"name": "k3d", "cluster": cluster}],
                "users": [{"name": "operator", "user": {"token": token}}],
                "contexts": [
                    {
                        "name": "operator",
                        "context": {"cluster": "k3d", "user": "operator"},
                    }
                ],
                "current-context": "operator",
            }
        )
    )


def _free_port() -> int:
    """비어 있는 로컬 포트 하나(operator liveness 엔드포인트용)."""
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def _is_live(url: str) -> bool:
    """operator liveness 엔드포인트가 200이면 True."""
    try:
        with urllib.request.urlopen(url, timeout=1) as response:
            return response.status == 200
    except OSError:
        return False


def _is_test_namespace(name: str) -> bool:
    """테스트가 만드는 네임스페이스(`user-t*`·`t*-client`)인지."""
    return name.startswith("user-t") or (
        name.startswith("t") and name.endswith("-client")
    )


def remove_leftover_test_workspaces(custom_api: client.CustomObjectsApi) -> None:
    """operator 없이 남은 테스트 네임스페이스의 Workspace에서 kopf finalizer를 뗀다.

    떼지 않으면 operator가 멈춘 뒤 그 CR이 지워지지 않아 네임스페이스 삭제가 멈춘다.
    """
    workspaces = custom_api.list_cluster_custom_object(
        "k8slab.io", "v1alpha1", "workspaces"
    )
    for item in workspaces["items"]:
        metadata = item["metadata"]
        if not _is_test_namespace(metadata["namespace"]):
            continue
        finalizers = metadata.get("finalizers") or []
        if KOPF_FINALIZER not in finalizers:
            continue
        try:
            custom_api.patch_namespaced_custom_object(
                "k8slab.io",
                "v1alpha1",
                metadata["namespace"],
                "workspaces",
                metadata["name"],
                # 다른 finalizer(테스트의 HOLD 등)는 남긴다.
                {
                    "metadata": {
                        "finalizers": [f for f in finalizers if f != KOPF_FINALIZER]
                    }
                },
            )
        except client.ApiException as error:
            if error.status != 404:
                raise


def remove_leftover_test_tenants(custom_api: client.CustomObjectsApi) -> None:
    """operator 없이 남은 테스트 Tenant(`t*`)의 kopf finalizer를 떼고 지운다(삭제가 멈춰 있지 않게)."""
    tenants = custom_api.list_cluster_custom_object("k8slab.io", "v1alpha1", "tenants")
    for item in tenants["items"]:
        name = item["metadata"]["name"]
        if not name.startswith("t"):
            continue
        if KOPF_FINALIZER in (item["metadata"].get("finalizers") or []):
            custom_api.patch_cluster_custom_object(
                "k8slab.io",
                "v1alpha1",
                "tenants",
                name,
                {"metadata": {"finalizers": None}},
            )
        try:
            custom_api.delete_cluster_custom_object(
                "k8slab.io", "v1alpha1", "tenants", name
            )
        except client.ApiException as error:
            if error.status != 404:
                raise


def _operator_env(kubeconfig: Path, overrides: dict[str, str]) -> dict[str, str]:
    """operator 하위 프로세스의 환경 변수. 개발자 셸의 operator 설정·in-cluster 표시는 빼서 기본값과 SA kubeconfig로만 돈다."""
    env = {
        key: value
        for key, value in os.environ.items()
        if key not in _OPERATOR_ENV_NAMES and key != "KUBERNETES_SERVICE_HOST"
    }
    return env | {"KUBECONFIG": str(kubeconfig), **OPERATOR_TEST_ENV, **overrides}


def _operator_command(liveness: str) -> list[str]:
    """실제 실행 명령(`docs/getting-started.md`·배포와 같다)."""
    return [
        sys.executable,
        "-m",
        "kopf",
        "run",
        "--standalone",
        "--all-namespaces",
        f"--liveness={liveness}",
        "-m",
        "src.operators.main",
    ]


@contextlib.contextmanager
def run_operator(
    api_client: client.ApiClient, overrides: dict[str, str]
) -> Iterator[Path]:
    """operator를 operator 서비스 계정 권한으로 하위 프로세스로 띄우고, 블록이 끝나면 멈춘다.

    준비(liveness)될 때까지 기다린 뒤 로그 파일 경로를 돌려준다(실행 중에 읽어 내용을 확인할 수 있다).
    overrides는 `OPERATOR_TEST_ENV` 위에 덮는다. 출력은 임시 파일로 받아(파이프가 차서 멈추지 않게) 끝날 때
    마지막 부분을 출력한다(테스트가 실패하면 보인다). 테스트 중간에 operator를 껐다 켜야 하는 시나리오가 직접 쓴다.
    """
    with tempfile.TemporaryDirectory() as tmp:
        kubeconfig = Path(tmp) / "kubeconfig"
        _operator_kubeconfig(api_client, kubeconfig)
        log_path = Path(tmp) / "operator.log"
        liveness = f"http://127.0.0.1:{_free_port()}/healthz"
        with log_path.open("w") as log:
            process = subprocess.Popen(
                _operator_command(liveness),
                cwd=BACKEND_ROOT,
                env=_operator_env(kubeconfig, overrides),
                stdout=log,
                stderr=subprocess.STDOUT,
            )
        try:
            if (
                not wait_until(
                    lambda: process.poll() is not None or _is_live(liveness),
                    timeout_s=30,
                )
                or process.poll() is not None
            ):
                pytest.fail(
                    f"operator가 시작하지 않았다:\n{log_path.read_text()[-4000:]}"
                )
            yield log_path
        finally:
            process.terminate()
            try:
                process.wait(timeout=20)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait()
            output = log_path.read_text()
            print(f"--- operator 로그(끝부분) ---\n{output[-4000:]}")
        # kopf는 일부 권한 거절(watch·list 등)을 경고로만 남기고 계속 돈다. 권한 누락을 놓치지 않게 막는다.
        denied = [line for line in output.splitlines() if _DENIED.search(line)]
        assert not denied, (
            f"operator 로그에 권한 거절이 있다:\n{chr(10).join(denied[:10])}"
        )


def operator_exit_code(
    api_client: client.ApiClient, overrides: dict[str, str], *, timeout_s: float
) -> tuple[int | None, str]:
    """operator를 띄워 timeout_s 안에 스스로 끝나는지 본다. (종료 코드 또는 None, 로그)를 돌려준다.

    끝나지 않으면 멈추고 None이다. 시작하면 안 되는 설정(예: DB에 닿지 않음)을 확인할 때 쓴다.
    """
    with tempfile.TemporaryDirectory() as tmp:
        kubeconfig = Path(tmp) / "kubeconfig"
        _operator_kubeconfig(api_client, kubeconfig)
        process = subprocess.Popen(
            _operator_command(f"http://127.0.0.1:{_free_port()}/healthz"),
            cwd=BACKEND_ROOT,
            env=_operator_env(kubeconfig, overrides),
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
        )
        try:
            output, _ = process.communicate(timeout=timeout_s)
            return process.returncode, output
        except subprocess.TimeoutExpired:
            process.kill()
            output, _ = process.communicate()
            return None, output


@pytest.fixture(scope="module")
def operator_process(
    request: pytest.FixtureRequest,
    api_client: client.ApiClient,
    custom_api: client.CustomObjectsApi,
    pg_schema: None,
) -> Iterator[Path]:
    """모듈 동안 operator를 띄운다(`run_operator`). 로그 파일 경로를 돌려준다.

    operator는 테스트 DB에 붙는다. `pg_schema`가 먼저 스키마를 만든다(세션에 한 번이라 앞 모듈의 구간이 남는다.
    구간을 확인하는 테스트는 CR uid로 거른다). 실제 실행 명령과 권한(`deploy/rbac/operator.yaml`)을 함께 확인한다.
    모듈의 `OPERATOR_ENV_OVERRIDES`(없으면 빈 dict)를 `OPERATOR_TEST_ENV` 위에 덮는다(모듈마다 operator 설정이
    다를 수 있어 모듈마다 띄운다). 끝나면 operator 없이 남은 테스트 Workspace·Tenant의 finalizer를 뗀다.
    """
    overrides: dict[str, str] = getattr(request.module, "OPERATOR_ENV_OVERRIDES", {})
    try:
        with run_operator(api_client, overrides) as log_path:
            yield log_path
    finally:
        remove_leftover_test_workspaces(custom_api)
        remove_leftover_test_tenants(custom_api)


def delete_tenant(custom_api: client.CustomObjectsApi, name: str) -> None:
    """Tenant를 지운다. 이미 없으면 넘어간다(operator가 돌고 있으면 finalizer가 바로 떨어진다)."""
    try:
        custom_api.delete_cluster_custom_object(
            "k8slab.io", "v1alpha1", "tenants", name
        )
    except client.ApiException as error:
        if error.status != 404:
            raise


@pytest.fixture
def tenant_name(custom_api: client.CustomObjectsApi) -> Iterator[str]:
    """테스트마다 새 Tenant(이름 = 유저 ID). 끝나면 지운다(네임스페이스째 지워진다)."""
    name = new_test_name()
    custom_api.create_cluster_custom_object(
        "k8slab.io",
        "v1alpha1",
        "tenants",
        {
            "apiVersion": "k8slab.io/v1alpha1",
            "kind": "Tenant",
            "metadata": {"name": name},
            "spec": {},
        },
    )
    yield name
    delete_tenant(custom_api, name)
