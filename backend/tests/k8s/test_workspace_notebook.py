"""operator가 만든 노트북에 Traefik(로컬 k3d 8080)을 거쳐 토큰으로 접속되는지 확인한다.

기준: `docs/013-domain-workspace-notebook/spec.md`, 시나리오는 `plan.md` "클러스터 테스트" 1~5.
상세 API(API 서비스 계정 권한)로 받은 URL·토큰으로 여는 것은 `docs/014-api-workspace-access/spec.md` "테스트 범위".
6(삭제 뒤 Ingress·Secret 없음)은 `test_operator_workspace.py`의 삭제 테스트가 본다(`_children`에 두 kind가 있다).
요청은 `127.0.0.1:8080`에 `status.url`의 호스트를 `Host` 헤더로 붙여 보낸다(DNS에 기대지 않는다).
"""

import asyncio
import base64
import json
import socket
import time
import uuid
from datetime import UTC, datetime
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

import pytest
import urllib3
import websocket
from kubernetes import client

from src.core.dependencies import (
    build_k8s_secret_service,
    build_tenant_repository,
    build_workspace_repository,
)
from src.models.user_models import User
from src.services.workspace_access import TOKEN_SECRET_KEY, token_hash
from src.services.workspace_service import WorkspaceService
from src.services.workspace_templates import TOKEN_HASH_ANNOTATION, WORKSPACE_LABEL
from tests.k8s.conftest import wait_until
from tests.k8s.test_operator_workspace import (
    NAME,
    RUNNING_TIMEOUT_S,
    _create,
    _get,
    _set_desired,
    _status,
    _wait_phase,
    _wait_tenant,
)

# 로컬 k3d 로드밸런서(`deploy/k3d/install.sh`의 8080:80)와 기본 operator 설정(포트 8080)이 같다.
TRAEFIK = "127.0.0.1:8080"
# Traefik이 새 Ingress·엔드포인트를 반영하기까지.
ROUTE_TIMEOUT_S = 30
# 커널 시작과 kernel_info 응답까지.
KERNEL_TIMEOUT_S = 60
# Secret을 지운 뒤 주기 반영(2초)으로 새 토큰과 새 Pod가 뜨고 옛 Pod가 사라지기까지.
ROTATE_TIMEOUT_S = 120
WRONG_TOKEN = "x" * 43

pytestmark = pytest.mark.usefixtures("operator_process", "traefik_port")

_http = urllib3.PoolManager(retries=False, timeout=urllib3.Timeout(total=10))


@pytest.fixture
def user_namespace(custom_api: client.CustomObjectsApi, tenant_name: str) -> str:
    """Ready인 Tenant의 유저 네임스페이스."""
    _wait_tenant(custom_api, tenant_name, "Ready")
    return f"user-{tenant_name}"


@pytest.fixture(scope="module")
def traefik_port() -> None:
    """8080 매핑이 없는 옛 클러스터면 원인을 알리고 멈춘다(install.sh는 클러스터가 없을 때만 포트를 단다)."""
    try:
        socket.create_connection(("127.0.0.1", 8080), timeout=3).close()
    except OSError:
        pytest.fail(
            "127.0.0.1:8080에 연결되지 않는다. 8080 포트 매핑이 없는 옛 k3d 클러스터면 "
            "`k3d cluster delete k8s-lab` 후 deploy/k3d/install.sh로 다시 만든다."
        )


# --- 도우미 ---


def _host(custom_api: client.CustomObjectsApi, namespace: str) -> str:
    """status.url의 호스트."""
    host = urlsplit(_status(custom_api, namespace)["url"]).hostname
    assert host
    return host


def _token(core_api: client.CoreV1Api, namespace: str) -> str:
    """토큰 Secret의 원문(관리자 권한으로 읽는다)."""
    secret = core_api.read_namespaced_secret(NAME, namespace)
    return base64.b64decode(secret.data[TOKEN_SECRET_KEY]).decode()


def _request(
    host: str,
    path: str,
    *,
    token: str | None,
    method: str = "GET",
) -> urllib3.BaseHTTPResponse:
    """Traefik을 거쳐 노트북에 요청한다. 토큰은 Authorization 헤더로 보낸다."""
    headers = {"Host": host}
    if token is not None:
        headers["Authorization"] = f"token {token}"
    return _http.request(method, f"http://{TRAEFIK}{path}", headers=headers)


def _wait_status(host: str, token: str | None, expected: int) -> None:
    """`/api/contents`가 expected가 될 때까지 기다린다(라우팅·엔드포인트 반영 대기)."""
    last: list[int] = []

    def check() -> bool:
        try:
            status = _request(host, "/api/contents", token=token).status
        except urllib3.exceptions.HTTPError:
            return False
        last[:] = [status]
        return status == expected

    assert wait_until(check, timeout_s=ROUTE_TIMEOUT_S, interval_s=0.5), last


def _pods(core_api: client.CoreV1Api, namespace: str) -> list[Any]:
    return core_api.list_namespaced_pod(
        namespace, label_selector=f"{WORKSPACE_LABEL}={NAME}"
    ).items


def _is_ready(pod: Any) -> bool:
    conditions = (pod.status and pod.status.conditions) or []
    return any(c.type == "Ready" and c.status == "True" for c in conditions)


def _start_running(
    custom_api: client.CustomObjectsApi, core_api: client.CoreV1Api, namespace: str
) -> tuple[str, str]:
    """workspace를 만들어 Running과 토큰 접속(200)까지 기다린다. (호스트, 토큰)."""
    _create(custom_api, namespace)
    _wait_phase(custom_api, namespace, "Running", timeout_s=RUNNING_TIMEOUT_S)
    host, token = _host(custom_api, namespace), _token(core_api, namespace)
    _wait_status(host, token, 200)
    return host, token


def _kernel_info(host: str, token: str) -> dict[str, Any]:
    """커널을 만들고 Traefik을 거친 websocket으로 kernel_info_request에 대한 응답을 받는다."""
    created = _request(host, "/api/kernels", token=token, method="POST")
    assert created.status == 201, created.status
    kernel_id = json.loads(created.data)["id"]
    connection = websocket.create_connection(
        f"ws://{TRAEFIK}/api/kernels/{kernel_id}/channels?token={token}",
        host=host,
        origin=f"http://{host}:8080",
        timeout=KERNEL_TIMEOUT_S,
    )
    try:
        msg_id = uuid.uuid4().hex
        connection.send(
            json.dumps(
                {
                    "header": {
                        "msg_id": msg_id,
                        "username": "test",
                        "session": uuid.uuid4().hex,
                        "msg_type": "kernel_info_request",
                        "version": "5.3",
                    },
                    "parent_header": {},
                    "metadata": {},
                    "content": {},
                    "channel": "shell",
                }
            )
        )
        # iopub 상태 메시지 등이 먼저 올 수 있다. 우리 요청의 답을 찾을 때까지 읽는다(전체 마감 있음).
        deadline = time.monotonic() + KERNEL_TIMEOUT_S
        while time.monotonic() < deadline:
            message = json.loads(connection.recv())
            if (
                message.get("msg_type") == "kernel_info_reply"
                and message["parent_header"].get("msg_id") == msg_id
            ):
                return message["content"]
        pytest.fail("kernel_info_reply를 받지 못했다")
    finally:
        connection.close()


# --- 시나리오 ---


# 1·2·3. 토큰이 맞으면 200, 없거나 틀리면 403. websocket이 Traefik을 지난다. 토큰 원문은 CR·Deployment·Pod·로그에 없다.
def test_token_access(
    api_client: client.ApiClient,
    custom_api: client.CustomObjectsApi,
    core_api: client.CoreV1Api,
    user_namespace: str,
    operator_process: Path,
) -> None:
    host, token = _start_running(custom_api, core_api, user_namespace)

    assert _request(host, "/api/contents", token=None).status == 403
    assert _request(host, "/api/contents", token=WRONG_TOKEN).status == 403
    assert _kernel_info(host, token)["status"] == "ok"

    deployment = client.AppsV1Api(api_client).read_namespaced_deployment(
        NAME, user_namespace
    )
    pods = _pods(core_api, user_namespace)
    assert pods
    places = {
        "CR": json.dumps(_get(custom_api, user_namespace)),
        "Deployment": json.dumps(api_client.sanitize_for_serialization(deployment)),
        "Pod": json.dumps(api_client.sanitize_for_serialization(pods)),
        "operator 로그": operator_process.read_text(),
        "노트북 로그": "".join(
            core_api.read_namespaced_pod_log(pod.metadata.name, user_namespace)
            for pod in pods
        ),
    }
    assert [place for place, text in places.items() if token in text] == []


# api-workspace-access: API 서비스 계정 권한의 상세가 URL·토큰을 주고, `{url}lab?token={token}`으로 JupyterLab이 열린다.
def test_detail_api_opens_lab(
    api_sa_client: client.ApiClient,
    custom_api: client.CustomObjectsApi,
    core_api: client.CoreV1Api,
    tenant_name: str,
    user_namespace: str,
) -> None:
    host, token = _start_running(custom_api, core_api, user_namespace)
    service = WorkspaceService(
        workspaces=build_workspace_repository(api_sa_client, 5.0),
        tenants=build_tenant_repository(api_sa_client, 5.0),
        secrets=build_k8s_secret_service(api_sa_client, 5.0),
    )
    owner = User(
        id=tenant_name,
        email=f"{tenant_name}@example.com",
        password_hash="unused",
        created_at=datetime.now(UTC),
    )

    detail = asyncio.run(service.get_workspace(owner=owner, name=NAME))

    assert (detail.status, detail.url, detail.token) == (
        "running",
        _status(custom_api, user_namespace)["url"],
        token,
    )
    assert detail.url is not None and detail.token is not None
    url = urlsplit(detail.url)
    assert url.hostname == host
    # 콘솔이 여는 링크 그대로. 로컬은 127.0.0.1:8080(Traefik)에 Host 헤더로 보낸다.
    lab = _http.request(
        "GET",
        f"http://{TRAEFIK}{url.path}lab?token={detail.token}",
        headers={"Host": host},
        redirect=False,
    )
    assert lab.status == 200, lab.status
    assert b"jupyter" in lab.data.lower()
    # 토큰 없이 열면 로그인 화면으로 보낸다(같은 경로가 토큰으로만 열린다).
    anonymous = _http.request(
        "GET", f"http://{TRAEFIK}{url.path}lab", headers={"Host": host}, redirect=False
    )
    assert anonymous.status == 302, anonymous.status
    assert "login" in anonymous.headers["location"]


# 4. 중지 → 시작 뒤에도 같은 토큰으로 들어간다.
def test_stop_start_keeps_token(
    custom_api: client.CustomObjectsApi,
    core_api: client.CoreV1Api,
    user_namespace: str,
) -> None:
    host, token = _start_running(custom_api, core_api, user_namespace)
    old_pods = {pod.metadata.uid for pod in _pods(core_api, user_namespace)}

    _set_desired(custom_api, user_namespace, "Stopped")
    _wait_phase(custom_api, user_namespace, "Stopped", timeout_s=RUNNING_TIMEOUT_S)
    _set_desired(custom_api, user_namespace, "Running")
    _wait_phase(custom_api, user_namespace, "Running", timeout_s=RUNNING_TIMEOUT_S)

    assert _token(core_api, user_namespace) == token
    # 새로 뜬 Pod에서 확인한다(중지 때 옛 Pod는 지워졌다).
    pods = _pods(core_api, user_namespace)
    assert pods and not {pod.metadata.uid for pod in pods} & old_pods
    _wait_status(host, token, 200)


# 5. Secret을 손으로 지우면 새 토큰이 생기고 Pod가 다시 뜬다. 새 토큰은 200, 옛 토큰은 403이다.
def test_secret_deleted_rotates_token(
    custom_api: client.CustomObjectsApi,
    core_api: client.CoreV1Api,
    user_namespace: str,
) -> None:
    host, old = _start_running(custom_api, core_api, user_namespace)

    core_api.delete_namespaced_secret(NAME, user_namespace)

    def rotated() -> bool:
        try:
            new = _token(core_api, user_namespace)
        except client.ApiException as error:
            if error.status == 404:
                return False
            raise
        pods = _pods(core_api, user_namespace)
        # 옛 Pod가 남아 있으면 Service가 그쪽으로 보낼 수 있다. 새 Pod 하나만 Ready일 때 확인한다.
        return (
            new != old
            and len(pods) == 1
            and pods[0].metadata.annotations[TOKEN_HASH_ANNOTATION] == token_hash(new)
            and _is_ready(pods[0])
        )

    assert wait_until(rotated, timeout_s=ROTATE_TIMEOUT_S, interval_s=0.5)
    new = _token(core_api, user_namespace)
    _wait_status(host, new, 200)
    # 옛 Pod가 Traefik 엔드포인트에서 늦게 빠지면 잠깐 502가 날 수 있어 기다린다(200이면 끝까지 실패).
    _wait_status(host, old, 403)
