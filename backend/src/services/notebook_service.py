"""노트북 서버 HTTP 클라이언트(외부 시스템 래퍼). 기준은 `docs/034-component-idle-stop/spec.md`.

노트북은 유저가 통제하는 서버다. 응답을 믿지 않는다: 리다이렉트를 따라가지 않고, 시간·크기를 묶고,
200·`application/json`·JSON만 받는다. 실패는 None이고 사유 종류만 경고 로그로 남긴다(토큰·본문 없음).
"""

import json
import logging
from typing import Any

import aiohttp

from src.models.workspace_models import Workspace
from src.services.workspace_templates import NOTEBOOK_PORT

logger = logging.getLogger(__name__)

# 응답 본문 상한. `/api/status`·`/api/kernels`는 보통 1KiB 안쪽이다.
MAX_RESPONSE_BYTES = 64 * 1024
# 커널 목록 조회가 활동으로 기록되지 않게 붙인다(실측: 없으면 조회가 `last_activity`를 갱신한다).
_NO_TRACK_PATHS = frozenset({"/api/kernels"})
_READ_CHUNK_BYTES = 8 * 1024
# 노트북 요청 하나의 전체 시간(SPEC 고정값). operator 종료 대기도 이 값으로 계산한다.
NOTEBOOK_TIMEOUT_S = 5.0


def notebook_url(
    workspace: Workspace, *, endpoint: str | None, host: str, path: str
) -> tuple[str, dict[str, str]]:
    """요청 주소와 추가 헤더. endpoint가 없으면 클러스터 안 Service, 있으면 그 주소에 workspace `Host`를 붙인다."""
    if endpoint is None:
        base = f"http://{workspace.name}.{workspace.namespace}.svc:{NOTEBOOK_PORT}"
        return f"{base}{path}", {}
    return f"{endpoint}{path}", {"Host": host}


class NotebookService:
    """노트북 서버의 JSON API를 읽는다. 세션은 `build_notebook_session`으로 만든 것을 받는다."""

    def __init__(
        self,
        session: aiohttp.ClientSession,
        *,
        endpoint: str | None,
        timeout_s: float = NOTEBOOK_TIMEOUT_S,
    ) -> None:
        self._session = session
        self._endpoint = endpoint
        self._timeout = aiohttp.ClientTimeout(total=timeout_s)

    async def get_json(
        self, *, workspace: Workspace, host: str, token: str, path: str
    ) -> Any | None:
        """`path`를 GET해 JSON을 돌려준다. 받을 수 없는 응답·연결 실패·시간 초과는 None."""
        url, headers = notebook_url(
            workspace, endpoint=self._endpoint, host=host, path=path
        )
        headers["Authorization"] = f"token {token}"
        # 압축을 받지 않는다(세션도 `auto_decompress=False`). 압축 폭탄을 aiohttp 내부 한도에 맡기지 않는다.
        headers["Accept-Encoding"] = "identity"
        params = {"no_track_activity": "1"} if path in _NO_TRACK_PATHS else None
        try:
            async with self._session.get(
                url,
                headers=headers,
                params=params,
                allow_redirects=False,
                timeout=self._timeout,
            ) as response:
                if response.status != 200:
                    return self._fail(workspace, path, f"상태 코드 {response.status}")
                if response.content_type != "application/json":
                    return self._fail(workspace, path, "JSON이 아님")
                body = await _read_limited(response)
        except TimeoutError:
            return self._fail(workspace, path, "시간 초과")
        except aiohttp.ClientError:
            # 메시지에 주소·헤더가 실릴 수 있어 예외 종류만 남긴다.
            return self._fail(workspace, path, "연결 실패")
        # 그 밖의 예외(잘못된 host 값의 헤더 검증 등)는 operator 버그라 올린다. 취소도 삼키지 않는다.
        if body is None:
            return self._fail(workspace, path, "응답이 너무 큼")
        try:
            return json.loads(body)
        # JSONDecodeError·UnicodeDecodeError(ValueError)와 깊게 중첩된 배열(RecursionError).
        except (ValueError, RecursionError):
            return self._fail(workspace, path, "JSON이 아님")

    @staticmethod
    def _fail(workspace: Workspace, path: str, reason: str) -> None:
        """실패 사유 종류만 경고로 남긴다. `(403)`·forbidden 표기는 쓰지 않는다(클러스터 테스트가 권한 오류로 본다)."""
        logger.warning(
            "노트북 응답을 읽지 못함 %s/%s %s: %s",
            workspace.namespace,
            workspace.name,
            path,
            reason,
        )


async def _read_limited(response: aiohttp.ClientResponse) -> bytes | None:
    """본문을 상한까지만 읽는다. 상한을 넘으면 None(Content-Length를 믿지 않고 실제 바이트로 센다)."""
    chunks: list[bytes] = []
    size = 0
    # 상한 + 1바이트까지만 읽는다(넘었는지만 알면 된다).
    while chunk := await response.content.read(
        min(_READ_CHUNK_BYTES, MAX_RESPONSE_BYTES + 1 - size)
    ):
        size += len(chunk)
        if size > MAX_RESPONSE_BYTES:
            return None
        chunks.append(chunk)
    return b"".join(chunks)
