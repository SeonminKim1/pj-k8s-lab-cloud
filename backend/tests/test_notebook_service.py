"""노트북 클라이언트. 기준은 `docs/034-component-idle-stop/spec.md` "노트북 주소"·"노트북 응답은 믿지 않는다"다.

로컬 `aiohttp.web` 서버를 노트북 대신 띄운다. 유저가 노트북 Pod에 띄울 수 있는 서버처럼 아무 응답이나 준다.
"""

import asyncio
import logging
from collections.abc import AsyncIterator, Awaitable, Callable
from dataclasses import dataclass, field
from datetime import UTC, datetime

import aiohttp
import pytest
from aiohttp import web
from aiohttp.test_utils import TestServer

from src.core.dependencies import build_notebook_session
from src.models.workspace_models import (
    Workspace,
    WorkspaceSize,
    WorkspaceSpec,
    WorkspaceType,
)
from src.services.notebook_service import (
    MAX_RESPONSE_BYTES,
    NotebookService,
    notebook_url,
)

_TOKEN = "secret-notebook-token-value"
_HOST = "w0123456789abcdef.127.0.0.1.sslip.io"
_STATUS = {
    "connections": 0,
    "kernels": 0,
    "last_activity": "2026-12-24T10:37:06.204424Z",
    "started": "2026-12-24T10:37:06.204424Z",
}
_WORKSPACE = Workspace(
    name="nb",
    namespace="user-u0123456789ab",
    uid="uid-1",
    generation=1,
    created_at=datetime(2026, 12, 24, tzinfo=UTC),
    deleting=False,
    spec=WorkspaceSpec(type=WorkspaceType.NOTEBOOK, size=WorkspaceSize.SMALL),
)

Handler = Callable[[web.Request], Awaitable[web.StreamResponse]]


@dataclass
class _Notebook:
    """가짜 노트북 서버. handler를 바꿔 응답을 정하고, 받은 요청을 기록한다."""

    base_url: str = ""
    handler: Handler | None = None
    requests: list[web.Request] = field(default_factory=list)


@pytest.fixture
async def notebook() -> AsyncIterator[_Notebook]:
    state = _Notebook()

    async def dispatch(request: web.Request) -> web.StreamResponse:
        state.requests.append(request)
        if request.path == "/elsewhere":
            return web.json_response(_STATUS)
        assert state.handler is not None
        return await state.handler(request)

    app = web.Application()
    app.router.add_route("GET", "/{tail:.*}", dispatch)
    server = TestServer(app, host="127.0.0.1")
    await server.start_server()
    state.base_url = f"http://127.0.0.1:{server.port}"
    yield state
    await server.close()


@pytest.fixture
async def session() -> AsyncIterator[aiohttp.ClientSession]:
    # operator와 같은 세션(프록시 환경 변수 무시, 쿠키 저장 안 함)을 쓴다.
    created = build_notebook_session()
    yield created
    await created.close()


def _service(
    session: aiohttp.ClientSession, notebook: _Notebook, timeout_s: float = 5.0
) -> NotebookService:
    return NotebookService(session, endpoint=notebook.base_url, timeout_s=timeout_s)


def _respond(response: web.StreamResponse) -> Handler:
    async def handler(_: web.Request) -> web.StreamResponse:
        return response

    return handler


# 정상: 토큰 헤더와 workspace 호스트(Host)를 붙여 `/api/status`를 묻고 JSON을 돌려준다.
async def test_status(session: aiohttp.ClientSession, notebook: _Notebook) -> None:
    notebook.handler = _respond(web.json_response(_STATUS))

    body = await _service(session, notebook).get_json(
        path="/api/status", workspace=_WORKSPACE, host=_HOST, token=_TOKEN
    )

    assert body == _STATUS
    [request] = notebook.requests
    assert request.path == "/api/status"
    assert request.headers["Authorization"] == f"token {_TOKEN}"
    assert request.headers["Host"] == _HOST
    assert request.query_string == ""


# 커널 목록은 활동으로 기록되지 않게 `no_track_activity=1`을 붙인다(SPEC "판정").
async def test_kernels_do_not_track_activity(
    session: aiohttp.ClientSession, notebook: _Notebook
) -> None:
    notebook.handler = _respond(web.json_response([]))

    body = await _service(session, notebook).get_json(
        path="/api/kernels", workspace=_WORKSPACE, host=_HOST, token=_TOKEN
    )

    assert body == []
    [request] = notebook.requests
    assert request.path == "/api/kernels"
    assert request.query == {"no_track_activity": "1"}


# 리다이렉트를 따라가지 않는다(operator 위치에서 다른 주소로 토큰을 보내게 만들지 못한다).
async def test_does_not_follow_redirect(
    session: aiohttp.ClientSession, notebook: _Notebook
) -> None:
    notebook.handler = _respond(
        web.Response(status=302, headers={"Location": f"{notebook.base_url}/elsewhere"})
    )

    assert (
        await _service(session, notebook).get_json(
            path="/api/status", workspace=_WORKSPACE, host=_HOST, token=_TOKEN
        )
        is None
    )
    assert [r.path for r in notebook.requests] == ["/api/status"]


# 응답 본문은 64KiB까지만 읽는다. 딱 64KiB는 받고, 넘으면 None이다.
async def test_response_size_limit(
    session: aiohttp.ClientSession, notebook: _Notebook
) -> None:
    service = _service(session, notebook)
    exact = '"' + "a" * (MAX_RESPONSE_BYTES - 2) + '"'
    notebook.handler = _respond(
        web.Response(text=exact, content_type="application/json")
    )
    assert MAX_RESPONSE_BYTES == 64 * 1024
    assert await service.get_json(
        path="/api/status", workspace=_WORKSPACE, host=_HOST, token=_TOKEN
    ) == ("a" * (MAX_RESPONSE_BYTES - 2))

    over = '"' + "a" * (MAX_RESPONSE_BYTES - 1) + '"'
    notebook.handler = _respond(
        web.Response(text=over, content_type="application/json")
    )
    assert (
        await service.get_json(
            path="/api/status", workspace=_WORKSPACE, host=_HOST, token=_TOKEN
        )
        is None
    )


# 200·`application/json`·JSON 파싱 성공만 받는다. 그 밖은 None이고 사유 종류만 경고한다(토큰은 싣지 않는다).
@pytest.mark.parametrize(
    ("response", "reason"),
    [
        (web.json_response(_STATUS, status=403), "상태 코드 403"),
        (web.json_response(_STATUS, status=500), "상태 코드 500"),
        (web.Response(text='{"kernels": 0}', content_type="text/plain"), "JSON이 아님"),
        (
            web.Response(text="{not json", content_type="application/json"),
            "JSON이 아님",
        ),
        (web.Response(body=b'"\xff"', content_type="application/json"), "JSON이 아님"),
        # 64KiB 안의 깊은 중첩은 `json.loads`가 RecursionError를 낸다.
        (
            web.Response(
                body=b"[" * 5000 + b"]" * 5000, content_type="application/json"
            ),
            "JSON이 아님",
        ),
    ],
)
async def test_unusable_responses(
    session: aiohttp.ClientSession,
    notebook: _Notebook,
    caplog: pytest.LogCaptureFixture,
    response: web.StreamResponse,
    reason: str,
) -> None:
    notebook.handler = _respond(response)
    caplog.set_level(logging.WARNING)

    assert (
        await _service(session, notebook).get_json(
            path="/api/status", workspace=_WORKSPACE, host=_HOST, token=_TOKEN
        )
        is None
    )
    assert reason in caplog.text
    assert "user-u0123456789ab/nb" in caplog.text
    # 클러스터 테스트는 operator 로그의 `(403)`·`forbidden`을 권한 오류로 본다.
    assert "(403)" not in caplog.text and "forbidden" not in caplog.text.lower()
    assert _TOKEN not in caplog.text


# 느린 응답은 정한 시간 뒤 포기한다(daemon을 붙잡지 않는다).
async def test_timeout(
    session: aiohttp.ClientSession,
    notebook: _Notebook,
    caplog: pytest.LogCaptureFixture,
) -> None:
    async def slow(_: web.Request) -> web.StreamResponse:
        await asyncio.sleep(2)
        return web.json_response(_STATUS)

    notebook.handler = slow
    caplog.set_level(logging.WARNING)

    started = asyncio.get_running_loop().time()
    body = await _service(session, notebook, timeout_s=0.2).get_json(
        path="/api/status", workspace=_WORKSPACE, host=_HOST, token=_TOKEN
    )

    assert body is None
    assert asyncio.get_running_loop().time() - started < 1.5
    assert "시간 초과" in caplog.text


# 헤더는 바로 보내고 본문을 조금씩 흘려도 정한 시간 안에 포기한다(본문 읽기까지 묶는다).
async def test_timeout_while_body_drips(
    session: aiohttp.ClientSession, notebook: _Notebook
) -> None:
    async def drip(request: web.Request) -> web.StreamResponse:
        response = web.StreamResponse(headers={"Content-Type": "application/json"})
        await response.prepare(request)
        for _ in range(20):
            await response.write(b" ")
            await asyncio.sleep(0.1)
        await response.write(b"{}")
        return response

    notebook.handler = drip

    started = asyncio.get_running_loop().time()
    body = await _service(session, notebook, timeout_s=0.3).get_json(
        path="/api/status", workspace=_WORKSPACE, host=_HOST, token=_TOKEN
    )

    assert body is None
    assert asyncio.get_running_loop().time() - started < 1.5


# 압축을 요청하지 않고, 서버가 그래도 압축해 보내면 풀지 않는다(풀지 않은 바이트는 JSON이 아니다).
async def test_compressed_response_is_not_decompressed(
    session: aiohttp.ClientSession, notebook: _Notebook
) -> None:
    async def gzipped(request: web.Request) -> web.StreamResponse:
        response = web.json_response(_STATUS)
        response.enable_compression(force=web.ContentCoding.gzip)
        return response

    notebook.handler = gzipped

    body = await _service(session, notebook).get_json(
        path="/api/status", workspace=_WORKSPACE, host=_HOST, token=_TOKEN
    )

    assert body is None
    assert notebook.requests[0].headers["Accept-Encoding"] == "identity"


# 연결할 수 없으면 None이다.
async def test_connection_failure(
    session: aiohttp.ClientSession, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.WARNING)
    # 1번 포트는 쓰지 않는다(연결 거절).
    service = NotebookService(session, endpoint="http://127.0.0.1:1")

    assert (
        await service.get_json(
            path="/api/status", workspace=_WORKSPACE, host=_HOST, token=_TOKEN
        )
        is None
    )
    assert "연결 실패" in caplog.text
    assert _TOKEN not in caplog.text


# 한 노트북이 심은 쿠키가 다음 요청(다른 유저의 노트북일 수 있다)에 실리지 않는다.
async def test_cookies_are_not_sent_back(
    session: aiohttp.ClientSession, notebook: _Notebook
) -> None:
    async def with_cookie(_: web.Request) -> web.StreamResponse:
        response = web.json_response(_STATUS)
        response.set_cookie("planted", "1")
        return response

    notebook.handler = with_cookie
    # 기본 쿠키 저장소는 IP 주소의 쿠키를 받지 않으므로 이름 주소로 붙는다(그래야 저장 여부를 시험한다).
    service = NotebookService(
        session, endpoint=notebook.base_url.replace("127.0.0.1", "localhost")
    )
    await service.get_json(
        path="/api/status", workspace=_WORKSPACE, host=_HOST, token=_TOKEN
    )
    await service.get_json(
        path="/api/status", workspace=_WORKSPACE, host=_HOST, token=_TOKEN
    )

    assert "Cookie" not in notebook.requests[1].headers


# 주소: 설정이 없으면 클러스터 안 Service 주소이고 Host를 바꾸지 않는다. 있으면 그 주소에 Host를 붙인다.
def test_notebook_url() -> None:
    assert notebook_url(_WORKSPACE, endpoint=None, host=_HOST, path="/api/status") == (
        "http://nb.user-u0123456789ab.svc:8888/api/status",
        {},
    )
    assert notebook_url(
        _WORKSPACE, endpoint="http://127.0.0.1:8080", host=_HOST, path="/api/kernels"
    ) == ("http://127.0.0.1:8080/api/kernels", {"Host": _HOST})
