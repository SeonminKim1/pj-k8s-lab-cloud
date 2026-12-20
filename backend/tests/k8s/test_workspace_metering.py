"""사용 구간 기록을 실제 클러스터와 테스트 DB에서 확인한다(`docs/016-component-metering/prd.md` "완료 기준").

operator를 껐다 켜야 하는 시나리오가 있어 모듈 fixture(`operator_process`)를 쓰지 않고 `run_operator`로 직접 띄운다.
테스트 DB는 세션 동안 하나라 앞 모듈의 구간이 남아 있다. 구간은 CR uid로 거른다.
"""

from collections.abc import Iterator
from datetime import UTC, datetime
from typing import Any

import pytest
from kubernetes import client
from sqlalchemy import create_engine, text

from tests.k8s.conftest import (
    operator_exit_code,
    remove_leftover_test_tenants,
    remove_leftover_test_workspaces,
    run_operator,
    wait_until,
)
from tests.k8s.test_operator_workspace import (
    DELETE_TIMEOUT_S,
    GROUP,
    NAME,
    PLURAL,
    RUNNING_TIMEOUT_S,
    VERSION,
    _create,
    _get,
    _pods,
    _set_desired,
    _status,
    _wait_phase,
    _wait_tenant,
)
from tests.pg_test_db import DATABASE_TEST_URL

# small 하나만 들어가는 CPU 한도. 훑기 주기는 설정 하한(반영 주기 2초 × 2)으로 짧게 둔다.
_QUOTA_CPU = "500m"
_ENV = {"TENANT_QUOTA_CPU": _QUOTA_CPU, "OPERATOR_USAGE_SWEEP_INTERVAL_S": "4"}
# 구간 기록은 반영 한 번 안에 일어난다: 반영 주기(2초) + 여유.
_SEGMENT_TIMEOUT_S = 15
# Quota로 막힌 ReplicaSet이 ReplicaFailure를 남길 때까지.
_REPLICA_FAILURE_TIMEOUT_S = 60


@pytest.fixture(scope="module", autouse=True)
def _cleanup(custom_api: client.CustomObjectsApi, pg_schema: None) -> Iterator[None]:
    """테스트 DB를 준비하고, 끝나면 operator 없이 남은 테스트 Workspace·Tenant의 finalizer를 뗀다."""
    yield
    remove_leftover_test_workspaces(custom_api)
    remove_leftover_test_tenants(custom_api)


# --- 도우미 ---


def _segments(uid: str) -> list[dict[str, Any]]:
    """그 workspace의 구간들(id 순서). 시각은 UTC."""
    engine = create_engine(DATABASE_TEST_URL)
    try:
        with engine.connect() as connection:
            rows = connection.execute(
                text(
                    "SELECT * FROM usage_segments WHERE workspace_uid = :uid ORDER BY id"
                ),
                {"uid": uid},
            ).mappings()
            segments = [dict(row) for row in rows]
    finally:
        engine.dispose()
    for segment in segments:
        for key in ("started_at", "last_seen_at", "ended_at", "closed_at"):
            if segment[key] is not None:
                segment[key] = segment[key].astimezone(UTC)
    return segments


def _wait_segments(
    uid: str, check: Any, *, timeout_s: float = _SEGMENT_TIMEOUT_S
) -> list[dict[str, Any]]:
    """구간들이 check를 만족할 때까지 기다리고 돌려준다."""
    assert wait_until(
        lambda: check(_segments(uid)), timeout_s=timeout_s, interval_s=0.5
    ), _segments(uid)
    return _segments(uid)


def _uid(custom_api: client.CustomObjectsApi, namespace: str) -> str:
    workspace = _get(custom_api, namespace)
    assert workspace is not None
    return workspace["metadata"]["uid"]


def _ready_since(pod: Any) -> datetime:
    """Pod 조건 Ready=True의 전환 시각(초 단위, UTC)."""
    [condition] = [c for c in pod.status.conditions if c.type == "Ready"]
    assert condition.status == "True"
    return condition.last_transition_time.astimezone(UTC)


def _ready_pod(core_api: client.CoreV1Api, namespace: str) -> Any:
    """지워지는 중이 아닌 Ready Pod 하나."""
    pods = [
        p
        for p in _pods(core_api, namespace)
        if p.metadata.deletion_timestamp is None
        and any(
            c.type == "Ready" and c.status == "True" for c in p.status.conditions or []
        )
    ]
    assert len(pods) == 1, pods
    return pods[0]


def _wait_new_ready_pod(
    core_api: client.CoreV1Api, namespace: str, old_uid: str
) -> Any:
    """old_uid가 아닌 Pod가 Ready가 될 때까지 기다린다."""

    def ready() -> bool:
        return any(
            p.metadata.uid != old_uid
            and p.metadata.deletion_timestamp is None
            and any(
                c.type == "Ready" and c.status == "True"
                for c in p.status.conditions or []
            )
            for p in _pods(core_api, namespace)
        )

    assert wait_until(ready, timeout_s=RUNNING_TIMEOUT_S, interval_s=0.5)
    return _ready_pod(core_api, namespace)


def _delete_and_wait(custom_api: client.CustomObjectsApi, namespace: str) -> None:
    """operator가 켜진 동안 workspace를 지우고 사라질 때까지 기다린다.

    Running인 채로 operator를 끄면 Tenant 정리가 다음 테스트의 operator로 넘어가, 종료 중인 네임스페이스에
    남은 workspace를 반영하다 403이 로그에 남는다(권한 거절 검사에 걸려 상관없는 테스트가 실패한다).
    """
    custom_api.delete_namespaced_custom_object(GROUP, VERSION, namespace, PLURAL, NAME)
    assert wait_until(
        lambda: _get(custom_api, namespace) is None,
        timeout_s=DELETE_TIMEOUT_S,
        interval_s=0.5,
    )


def _open(segments: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return [s for s in segments if s["ended_at"] is None]


def _start_running(
    custom_api: client.CustomObjectsApi, tenant_name: str
) -> tuple[str, str]:
    """Tenant Ready를 기다려 workspace를 만들고 Running까지 기다린다. (네임스페이스, CR uid)."""
    _wait_tenant(custom_api, tenant_name, "Ready")
    namespace = f"user-{tenant_name}"
    _create(custom_api, namespace)
    _wait_phase(custom_api, namespace, "Running", timeout_s=RUNNING_TIMEOUT_S)
    return namespace, _uid(custom_api, namespace)


# --- 시나리오 ---


# running이 되면 Pod Ready 전환 시각으로 구간이 열린다. 중지하면 stopped로 닫히고, 다시 시작하면 새 구간이 열린다.
# 삭제하면 deletionTimestamp로 deleted 닫힌 뒤 CR이 사라진다.
def test_lifecycle(
    api_client: client.ApiClient,
    custom_api: client.CustomObjectsApi,
    core_api: client.CoreV1Api,
    tenant_name: str,
) -> None:
    with run_operator(api_client, _ENV):
        namespace, uid = _start_running(custom_api, tenant_name)
        [opened] = _wait_segments(uid, lambda s: len(s) == 1)
        assert opened["ended_at"] is None
        assert opened["started_at"] == _ready_since(_ready_pod(core_api, namespace))
        assert (opened["size"], opened["owner_id"], opened["workspace_name"]) == (
            "small",
            tenant_name,
            NAME,
        )

        _set_desired(custom_api, namespace, "Stopped")
        [stopped] = _wait_segments(uid, lambda s: s[0]["ended_at"] is not None)
        assert stopped["end_reason"] == "stopped"
        assert stopped["ended_at"] > stopped["started_at"]

        _set_desired(custom_api, namespace, "Running")
        _wait_phase(custom_api, namespace, "Running", timeout_s=RUNNING_TIMEOUT_S)
        first, second = _wait_segments(uid, lambda s: len(s) == 2)
        assert second["ended_at"] is None
        # 새 Pod의 Ready 시각(초 단위로 잘림)이 중지 시각(밀리초)보다 늦다: 재시작은 Pod를 새로 띄우고
        # readinessProbe(initialDelaySeconds 1)와 컨테이너 기동이 1초를 넘는다.
        assert second["started_at"] >= first["ended_at"]
        assert second["started_at"] == _ready_since(_ready_pod(core_api, namespace))

        custom_api.delete_namespaced_custom_object(
            GROUP, VERSION, namespace, PLURAL, NAME
        )
        deletion = datetime.fromisoformat(
            (_get(custom_api, namespace) or {})["metadata"]["deletionTimestamp"]
        ).astimezone(UTC)
        assert wait_until(
            lambda: _get(custom_api, namespace) is None,
            timeout_s=DELETE_TIMEOUT_S,
            interval_s=0.5,
        )
        segments = _segments(uid)
        assert _open(segments) == []
        assert (segments[-1]["end_reason"], segments[-1]["ended_at"]) == (
            "deleted",
            deletion,
        )


# operator를 끈 사이 Pod를 지우고 다시 켜면, 옛 구간은 마지막 확인 시각으로 interrupted 닫히고
# Deployment가 새로 띄운 Pod의 Ready 시각으로 새 구간이 열린다(꺼진 동안은 청구하지 않는다).
def test_pod_replaced_while_operator_down(
    api_client: client.ApiClient,
    custom_api: client.CustomObjectsApi,
    core_api: client.CoreV1Api,
    tenant_name: str,
) -> None:
    with run_operator(api_client, _ENV):
        namespace, uid = _start_running(custom_api, tenant_name)
        _wait_segments(uid, lambda s: len(s) == 1)
    # operator가 멈췄으니 마지막 확인 시각은 더 오르지 않는다.
    [before] = _segments(uid)
    old_pod = _ready_pod(core_api, namespace)
    core_api.delete_namespaced_pod(old_pod.metadata.name, namespace)
    new_pod = _wait_new_ready_pod(core_api, namespace, old_pod.metadata.uid)

    with run_operator(api_client, _ENV):
        old, new = _wait_segments(uid, lambda s: len(s) == 2)
        _delete_and_wait(custom_api, namespace)

    assert (old["end_reason"], old["ended_at"]) == (
        "interrupted",
        before["last_seen_at"],
    )
    assert new["ended_at"] is None
    assert new["started_at"] == _ready_since(new_pod)


# Running이던 workspace가 Quota 초과로 Failed가 되면 failed로 닫힌다. 한도가 생겨 회복하면 새 구간이 열린다.
# 순서를 정하려고 operator를 끈 사이 한도를 낮추고 Pod를 지운다(ReplicaSet이 새 Pod를 Quota로 거절한다).
def test_failed_closes_and_recovers(
    api_client: client.ApiClient,
    custom_api: client.CustomObjectsApi,
    core_api: client.CoreV1Api,
    tenant_name: str,
) -> None:
    with run_operator(api_client, _ENV):
        namespace, uid = _start_running(custom_api, tenant_name)
        _wait_segments(uid, lambda s: len(s) == 1)
    [before] = _segments(uid)

    low = "100m"
    core_api.patch_namespaced_resource_quota(
        "user-quota",
        namespace,
        {"spec": {"hard": {"requests.cpu": low, "limits.cpu": low}}},
    )
    old_pod = _ready_pod(core_api, namespace)
    core_api.delete_namespaced_pod(old_pod.metadata.name, namespace)
    apps = client.AppsV1Api(api_client)

    def replica_failure() -> bool:
        sets = apps.list_namespaced_replica_set(
            namespace, label_selector=f"k8slab.io/workspace={NAME}"
        ).items
        return any(
            c.type == "ReplicaFailure" and c.status == "True"
            for rs in sets
            for c in (rs.status.conditions or [])
        )

    assert wait_until(
        replica_failure, timeout_s=_REPLICA_FAILURE_TIMEOUT_S, interval_s=0.5
    )

    # 같은 낮은 한도로 켜야 Tenant 반영이 한도를 되돌리지 않는다.
    with run_operator(api_client, {**_ENV, "TENANT_QUOTA_CPU": low}):
        _wait_phase(custom_api, namespace, "Failed", timeout_s=_SEGMENT_TIMEOUT_S)
        assert _status(custom_api, namespace)["reason"] == "quota_exceeded"
        [failed] = _wait_segments(uid, lambda s: s[0]["ended_at"] is not None)
    # Pod가 없으므로 끝은 마지막 확인 시각이다(더 청구하지 않는다).
    assert (failed["end_reason"], failed["ended_at"]) == (
        "failed",
        before["last_seen_at"],
    )

    with run_operator(api_client, _ENV):
        # 한도가 돌아온 뒤 ReplicaSet의 재시도 대기를 기다리지 않게 지워서 바로 새로 만들게 한다.
        assert wait_until(
            lambda: (
                core_api.read_namespaced_resource_quota(
                    "user-quota", namespace
                ).spec.hard["requests.cpu"]
                == _QUOTA_CPU
            ),
            timeout_s=_SEGMENT_TIMEOUT_S,
        )
        apps.delete_collection_namespaced_replica_set(
            namespace, label_selector=f"k8slab.io/workspace={NAME}"
        )
        _wait_phase(custom_api, namespace, "Running", timeout_s=RUNNING_TIMEOUT_S)
        _, recovered = _wait_segments(uid, lambda s: len(s) == 2)
        assert recovered["ended_at"] is None
        assert recovered["started_at"] >= failed["ended_at"]
        assert recovered["started_at"] == _ready_since(_ready_pod(core_api, namespace))
        _delete_and_wait(custom_api, namespace)


# operator가 꺼진 동안 finalizer를 떼고 지운 CR의 열린 구간은 operator 시작 때 훑기가 마지막 확인 시각으로 닫는다.
def test_orphan_closed_at_startup(
    api_client: client.ApiClient,
    custom_api: client.CustomObjectsApi,
    tenant_name: str,
) -> None:
    with run_operator(api_client, _ENV):
        namespace, uid = _start_running(custom_api, tenant_name)
        _wait_segments(uid, lambda s: len(s) == 1)
    [before] = _segments(uid)

    custom_api.patch_namespaced_custom_object(
        GROUP, VERSION, namespace, PLURAL, NAME, {"metadata": {"finalizers": None}}
    )
    custom_api.delete_namespaced_custom_object(GROUP, VERSION, namespace, PLURAL, NAME)
    assert wait_until(
        lambda: _get(custom_api, namespace) is None, timeout_s=DELETE_TIMEOUT_S
    )
    # 훑기는 마지막 확인이 훑기 주기(4초)보다 오래된 구간만 본다.
    assert wait_until(
        lambda: (datetime.now(UTC) - before["last_seen_at"]).total_seconds() > 5,
        timeout_s=10,
    )

    with run_operator(api_client, _ENV):
        [closed] = _wait_segments(uid, lambda s: s[0]["ended_at"] is not None)

    assert (closed["end_reason"], closed["ended_at"]) == (
        "interrupted",
        before["last_seen_at"],
    )


# DB에 닿지 않으면 operator는 시작하지 않고 끝난다(재시작은 배포의 재시작 정책).
def test_operator_exits_without_database(api_client: client.ApiClient) -> None:
    code, output = operator_exit_code(
        api_client,
        {
            "DATABASE_URL": "postgresql+psycopg://nobody:nothing@127.0.0.1:1/none",
            "DATABASE_CONNECT_TIMEOUT_S": "2",
        },
        timeout_s=30,
    )
    assert code not in (None, 0), output[-2000:]
    assert "DB에 연결하지 못했다" in output
    assert "nothing" not in output  # 접속 비밀번호를 로그에 싣지 않는다
