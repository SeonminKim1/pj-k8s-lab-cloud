"""API 스레드 풀 포화 실측(`docs/design-notes.md` 11.1). `backend/`에서 `uv run python -m scripts.measure_k8s_thread_pool`.

클러스터 없이 실제 앱(라우터 → 서비스 → CR 저장소 → `call_k8s`)을 띄우고, 공식 클라이언트 자리에만
호출마다 1초 자는 가짜를 넣는다. workspace 생성(호출 3번: `Tenant` 조회 → 이름 조회 → 생성)을
동시에 보내 요청별 지연, 동시에 돈 쿠버네티스 호출 수의 최댓값을 잰다. 같은 시간에 쿠버네티스를
부르지 않는 요청(크기 목록) 하나를 보내 이벤트 루프가 막히지 않는지도 본다.

풀 크기는 기본 풀 공식 `min(32, CPU + 4)`로 정한다. 배포 VM(4코어)은 8이다.
"""

import argparse
import asyncio
import os
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from typing import Any

import httpx2 as httpx
from kubernetes.client.exceptions import ApiException

from src.core.dependencies import (
    get_current_user,
    get_k8s_secret_service,
    get_tenant_repository,
    get_workspace_repository,
)
from src.main import app
from src.models.user_models import User
from src.repository.tenant_repository import TenantRepository
from src.repository.workspace_repository import WorkspaceRepository

_USER_ID = "u0123456789ab"
_CREATED = "2026-12-24T00:00:00Z"
# 앱 기본값과 같은 요청 타임아웃(가짜는 이 값을 쓰지 않는다. 지연은 `delay_s`가 정한다).
_REQUEST_TIMEOUT_S = 5.0


class SlowCustomObjectsApi:
    """호출마다 `delay_s` 동안 스레드를 붙잡는 가짜 `CustomObjectsApi`. 동시 호출 수의 최댓값을 센다."""

    def __init__(self, delay_s: float) -> None:
        self._delay_s = delay_s
        self._lock = threading.Lock()
        self._running = 0
        self.max_running = 0
        self.calls = 0

    def _hold(self) -> None:
        """느린 apiserver 흉내: 스레드에서 막힌 채 기다린다(공식 클라이언트도 동기 소켓 대기다)."""
        with self._lock:
            self._running += 1
            self.calls += 1
            self.max_running = max(self.max_running, self._running)
        time.sleep(self._delay_s)
        with self._lock:
            self._running -= 1

    def get_cluster_custom_object(self, **kwargs: Any) -> dict[str, Any]:
        """`Tenant` 조회: 늘 `Ready`."""
        self._hold()
        return {
            "metadata": {
                "name": kwargs["name"],
                "uid": "t-uid",
                "creationTimestamp": _CREATED,
            },
            "status": {"phase": "Ready", "namespace": f"user-{kwargs['name']}"},
        }

    def get_namespaced_custom_object(self, **kwargs: Any) -> dict[str, Any]:
        """같은 이름 조회: 늘 없음(404)."""
        self._hold()
        raise ApiException(status=404, reason="Not Found")

    def create_namespaced_custom_object(self, **kwargs: Any) -> dict[str, Any]:
        """생성: 받은 본문에 서버가 채우는 메타데이터를 붙여 돌려준다."""
        self._hold()
        body = kwargs["body"]
        metadata = {
            **body["metadata"],
            "uid": f"w-{body['metadata']['name']}",
            "generation": 1,
            "creationTimestamp": _CREATED,
        }
        return {**body, "metadata": metadata}


def _install(api: SlowCustomObjectsApi) -> None:
    """앱의 인증과 쿠버네티스 의존성만 바꾼다. 서비스·저장소·`call_k8s`는 실제 코드다."""
    user = User(
        id=_USER_ID,
        email="measure@example.com",
        password_hash="unused",
        created_at=datetime(2026, 12, 24, tzinfo=UTC),
    )
    app.dependency_overrides[get_current_user] = lambda: user
    app.dependency_overrides[get_tenant_repository] = lambda: TenantRepository(
        api, _REQUEST_TIMEOUT_S
    )
    app.dependency_overrides[get_workspace_repository] = lambda: WorkspaceRepository(
        api, _REQUEST_TIMEOUT_S
    )
    # 생성은 Secret을 읽지 않는다. lifespan 없이 클라이언트를 만들지 않으려고 자리만 채운다.
    app.dependency_overrides[get_k8s_secret_service] = lambda: None


async def _timed(
    client: httpx.AsyncClient, method: str, url: str, **kwargs: Any
) -> tuple[float, int]:
    """요청 하나의 지연(초)과 상태 코드."""
    started = time.perf_counter()
    response = await client.request(method, url, **kwargs)
    return time.perf_counter() - started, response.status_code


async def _run(*, workers: int, requests: int, delay_s: float) -> None:
    """풀 크기 `workers`로 생성 요청 `requests`개를 동시에 보내고 결과를 찍는다."""
    loop = asyncio.get_running_loop()
    executor = ThreadPoolExecutor(max_workers=workers)
    # `asyncio.to_thread`가 쓰는 기본 풀을 정한 크기로 바꾼다(그 밖은 기본 풀 그대로다).
    loop.set_default_executor(executor)
    api = SlowCustomObjectsApi(delay_s)
    _install(api)
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(
        transport=transport, base_url="http://measure"
    ) as client:
        started = time.perf_counter()
        creates = [
            _timed(
                client,
                "POST",
                "/api/v1/workspaces",
                json={"name": f"m-{i}", "type": "notebook"},
            )
            for i in range(requests)
        ]

        async def probe() -> tuple[float, int]:
            # 풀이 찬 뒤(0.5초)에 쿠버네티스를 부르지 않는 요청을 보낸다.
            await asyncio.sleep(0.5)
            return await _timed(client, "GET", "/api/v1/workspace-sizes")

        *results, probe_result = await asyncio.gather(*creates, probe())
        total = time.perf_counter() - started
    executor.shutdown(wait=True)

    latencies = sorted(latency for latency, _ in results)
    statuses = sorted({status for _, status in results})
    print(f"\n풀 {workers}, 동시 생성 {requests}개, 호출 지연 {delay_s:g}초")
    print(
        f"  상태 코드: {statuses}, 쿠버네티스 호출 {api.calls}번, 동시 실행 최대 {api.max_running}"
    )
    print(
        f"  전체 {total:.2f}초, 요청 지연(초, 오름차순): {' '.join(f'{x:.1f}' for x in latencies)}"
    )
    print(f"  p50 {latencies[len(latencies) // 2]:.2f}, 최대 {latencies[-1]:.2f}")
    print(
        f"  쿠버네티스를 부르지 않는 요청: {probe_result[0] * 1000:.1f}ms ({probe_result[1]})"
    )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--cpus", type=int, nargs="+", default=[4, os.cpu_count() or 4])
    parser.add_argument("--requests", type=int, nargs="+", default=[1, 8, 9, 20])
    parser.add_argument("--delay", type=float, default=1.0)
    args = parser.parse_args()
    for cpus in args.cpus:
        for requests in args.requests:
            # 기본 풀 크기 공식(파이썬 3.8~3.12 `ThreadPoolExecutor`).
            workers = min(32, cpus + 4)
            asyncio.run(_run(workers=workers, requests=requests, delay_s=args.delay))


if __name__ == "__main__":
    main()
