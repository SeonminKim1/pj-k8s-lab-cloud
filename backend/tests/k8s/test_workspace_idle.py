"""유휴 자동 중지를 실제 노트북과 operator로 확인한다(`docs/034-component-idle-stop/prd.md` "완료 기준").

유휴 시간은 20초로 줄인다. operator는 클러스터 밖에서 돌아 노트북에 Traefik(`OPERATOR_NOTEBOOK_ENDPOINT`)으로 붙는다.
"그냥 두는" 동안에는 토큰을 붙인 요청을 보내지 않는다(Jupyter가 활동으로 기록한다). 상태 확인은 CR만 본다.
구간은 테스트 DB에서 CR uid로 거른다.
멈춘 이유(`docs/035-api-workspace-idle-reason/spec.md` "테스트 범위")는 API 서비스 계정 권한의 서비스로 본다.
"""

import asyncio
import json
import time
import uuid
from collections.abc import Callable
from datetime import UTC, datetime
from typing import Any

import pytest
import websocket
from kubernetes import client

from src.core.dependencies import (
    build_k8s_secret_service,
    build_tenant_repository,
    build_workspace_repository,
)
from src.models.user_models import User
from src.models.workspace_models import IDLE_STOPPED_GENERATION_ANNOTATION
from src.services.workspace_service import WorkspaceService
from tests.k8s.conftest import wait_until
from tests.k8s.test_operator_workspace import (
    NAME,
    RUNNING_TIMEOUT_S,
    _get,
    _status,
    _wait_phase,
)
from tests.k8s.test_workspace_metering import _segments, _uid
from tests.k8s.test_workspace_notebook import (
    TRAEFIK,
    _request,
    _start_running,
    traefik_port,  # noqa: F401 (fixture)
    user_namespace,  # noqa: F401 (fixture)
)

IDLE_TIMEOUT_S = 20
OPERATOR_ENV_OVERRIDES = {"OPERATOR_IDLE_TIMEOUT_S": str(IDLE_TIMEOUT_S)}
# 유휴 시간 + 반영 주기(2초) + replicas 0 반영과 여유.
STOP_TIMEOUT_S = IDLE_TIMEOUT_S + 40
# 멈추지 않아야 하는 동안 지켜보는 시간(유휴 시간의 두 배).
HOLD_S = IDLE_TIMEOUT_S * 2
# busy 셀의 길이. 지켜보는 동안 내내 busy여야 한다.
BUSY_CELL_S = HOLD_S + 10
KERNEL_TIMEOUT_S = 60
SEGMENT_TIMEOUT_S = 15

pytestmark = pytest.mark.usefixtures("operator_process", "traefik_port")


# --- 도우미 ---


def _wait_stopped_by_idle(custom_api: client.CustomObjectsApi, namespace: str) -> None:
    """유휴 자동 중지로 Stopped가 될 때까지 기다린다. annotation이 지금 generation과 같다."""
    _wait_phase(custom_api, namespace, "Stopped", timeout_s=STOP_TIMEOUT_S)
    workspace = _get(custom_api, namespace)
    assert workspace is not None
    assert workspace["spec"]["desiredState"] == "Stopped"
    annotations = workspace["metadata"].get("annotations") or {}
    assert annotations.get(IDLE_STOPPED_GENERATION_ANNOTATION) == str(
        workspace["metadata"]["generation"]
    )


def _hold_running(
    custom_api: client.CustomObjectsApi,
    namespace: str,
    *,
    seconds: float,
    tick: Callable[[], None] | None = None,
) -> None:
    """seconds 동안 Running·desiredState Running인지 1초마다 본다. tick은 매번 부른다(활동 만들기)."""
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        workspace = _get(custom_api, namespace)
        assert workspace is not None
        assert workspace["spec"]["desiredState"] == "Running", workspace["metadata"]
        assert _status(custom_api, namespace).get("phase") == "Running"
        if tick is not None:
            tick()
        time.sleep(1)


def _wait_segment_reasons(uid: str, reasons: list[str | None]) -> list[dict[str, Any]]:
    """구간들의 끝 사유(열린 구간은 None)가 reasons가 될 때까지 기다린다."""
    assert wait_until(
        lambda: [s["end_reason"] for s in _segments(uid)] == reasons,
        timeout_s=SEGMENT_TIMEOUT_S,
        interval_s=0.5,
    ), _segments(uid)
    return _segments(uid)


def _api_service(api_sa_client: client.ApiClient) -> WorkspaceService:
    """API가 쓰는 것과 같은 조립의 workspace 서비스(API 서비스 계정 권한)."""
    return WorkspaceService(
        workspaces=build_workspace_repository(api_sa_client, 5.0),
        tenants=build_tenant_repository(api_sa_client, 5.0),
        secrets=build_k8s_secret_service(api_sa_client, 5.0),
    )


def _owner(tenant_name: str) -> User:
    return User(
        id=tenant_name,
        email=f"{tenant_name}@example.com",
        password_hash="unused",
        created_at=datetime.now(UTC),
    )


def _listed_stop_reason(service: WorkspaceService, owner: User) -> str | None:
    """목록 API가 돌려주는 멈춘 이유(workspace는 하나). 노트북에는 요청하지 않는다."""
    listing = asyncio.run(service.list_workspaces(owner=owner, status=None))
    [item] = listing.items
    return item.stop_reason


def _run_silent_cell(host: str, token: str, seconds: int) -> None:
    """커널을 만들어 출력 없이 seconds 동안 도는 셀을 보내고, 커널이 busy가 된 것을 확인한 뒤 연결을 닫는다."""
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
                        "msg_type": "execute_request",
                        "version": "5.3",
                    },
                    "parent_header": {},
                    "metadata": {},
                    "content": {
                        "code": f"import time; time.sleep({seconds})",
                        "silent": False,
                        "store_history": False,
                        "user_expressions": {},
                        "allow_stdin": False,
                    },
                    "channel": "shell",
                }
            )
        )
        # 우리 요청에 대한 busy 상태 메시지를 받을 때까지 읽는다.
        deadline = time.monotonic() + KERNEL_TIMEOUT_S
        while time.monotonic() < deadline:
            message = json.loads(connection.recv())
            if (
                message.get("msg_type") == "status"
                and message["parent_header"].get("msg_id") == msg_id
                and message["content"].get("execution_state") == "busy"
            ):
                return
        pytest.fail("셀 실행의 busy 상태를 받지 못했다")
    finally:
        connection.close()


# --- 시나리오 ---


# 1. 그냥 두면 유휴 시간 뒤 Stopped가 되고 구간이 `idle`로 닫힌다.
# 4. 유휴로 멈춘 뒤 다시 시작하면 새 구간이 열리고, 그 뒤 유저 중지는 `stopped`다(annotation이 어긋난다).
# 035: API의 멈춘 이유는 유휴 중지 뒤 `idle`, 다시 시작하면 null, 유저 중지 뒤 `user`다.
def test_idle_stop_then_restart_and_user_stop(
    api_sa_client: client.ApiClient,
    custom_api: client.CustomObjectsApi,
    core_api: client.CoreV1Api,
    tenant_name: str,
    user_namespace: str,  # noqa: F811
) -> None:
    _start_running(custom_api, core_api, user_namespace)
    uid = _uid(custom_api, user_namespace)
    service, owner = _api_service(api_sa_client), _owner(tenant_name)
    assert _listed_stop_reason(service, owner) is None

    _wait_stopped_by_idle(custom_api, user_namespace)
    [closed] = _wait_segment_reasons(uid, ["idle"])
    assert closed["ended_at"] is not None
    assert _listed_stop_reason(service, owner) == "idle"

    started = asyncio.run(service.start_workspace(owner=owner, name=NAME))
    assert started.stop_reason is None
    _wait_phase(custom_api, user_namespace, "Running", timeout_s=RUNNING_TIMEOUT_S)
    _wait_segment_reasons(uid, ["idle", None])
    assert _listed_stop_reason(service, owner) is None
    # 유휴 시간 안에 유저가 멈춘다.
    stopped = asyncio.run(service.stop_workspace(owner=owner, name=NAME))
    assert stopped.stop_reason == "user"
    _wait_phase(custom_api, user_namespace, "Stopped", timeout_s=STOP_TIMEOUT_S)
    _wait_segment_reasons(uid, ["idle", "stopped"])
    assert _listed_stop_reason(service, owner) == "user"


# 2. busy 커널(출력 없는 긴 셀)이 있으면 유휴 시간이 지나도 멈추지 않는다. 셀이 끝나면 유휴 시간 뒤 멈춘다.
def test_busy_kernel_keeps_running(
    custom_api: client.CustomObjectsApi,
    core_api: client.CoreV1Api,
    user_namespace: str,  # noqa: F811
) -> None:
    host, token = _start_running(custom_api, core_api, user_namespace)
    _run_silent_cell(host, token, BUSY_CELL_S)

    _hold_running(custom_api, user_namespace, seconds=HOLD_S)

    _wait_stopped_by_idle(custom_api, user_namespace)


# 3. 노트북 요청이 이어지면(유저가 쓰는 중) 멈추지 않는다. 요청을 멈추면 유휴 시간 뒤 멈춘다.
def test_requests_keep_running(
    custom_api: client.CustomObjectsApi,
    core_api: client.CoreV1Api,
    user_namespace: str,  # noqa: F811
) -> None:
    host, token = _start_running(custom_api, core_api, user_namespace)
    last = [0.0]

    def touch() -> None:
        # 5초마다 한 번 파일 목록을 연다(유휴 시간보다 충분히 짧다).
        if time.monotonic() - last[0] >= 5:
            assert _request(host, "/api/contents", token=token).status == 200
            last[0] = time.monotonic()

    _hold_running(custom_api, user_namespace, seconds=HOLD_S, tick=touch)

    _wait_stopped_by_idle(custom_api, user_namespace)
