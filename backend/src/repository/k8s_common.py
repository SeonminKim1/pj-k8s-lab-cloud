"""CR 저장소가 함께 쓰는 헬퍼: 동기 클라이언트 호출과 쿠버네티스 에러 본문 읽기."""

import asyncio
import json
from typing import Any, Protocol

from kubernetes.client.exceptions import ApiException

# Quota 거절(403)은 메시지로만 원인을 가를 수 있다(k3s v1.35 실측). CR 저장소와 하위 리소스 래퍼
# (`services/k8s_service.py`)가 같은 문구를 쓴다. `exceeded quota`는 `tests/k8s/`가 확인한다.
# `status unknown for quota`는 재현이 비결정적이라 수동 실측(`docs/008-domain-workspace-crd/spec.md`)으로만
# 확인했다.
QUOTA_EXCEEDED_MESSAGE = "exceeded quota"
QUOTA_NOT_READY_MESSAGE = "status unknown for quota"


class _K8sCall(Protocol):
    """공식 클라이언트의 메서드 모양(키워드 인자를 받고 응답을 돌려준다)."""

    def __call__(self, **kwargs: Any) -> Any: ...


async def call_k8s(fn: _K8sCall, *, request_timeout_s: float, **kwargs: Any) -> Any:
    """동기 클라이언트 호출을 스레드에서 돌려 이벤트 루프를 막지 않는다. 요청마다 타임아웃을 붙인다."""
    return await asyncio.to_thread(fn, _request_timeout=request_timeout_s, **kwargs)


def _body(error: ApiException) -> dict[str, Any]:
    """에러 응답 본문(쿠버네티스 Status). JSON이 아니면 빈 dict."""
    try:
        body = json.loads(error.body or "")
    except (TypeError, ValueError):
        return {}
    return body if isinstance(body, dict) else {}


def error_message(error: ApiException) -> str:
    """Status의 `message`. 없으면 빈 문자열."""
    message = _body(error).get("message")
    return message if isinstance(message, str) else ""


def error_kind(error: ApiException) -> str | None:
    """Status의 `details.kind`(없는 대상의 종류, 예: `namespaces`). 없으면 None."""
    details = _body(error).get("details")
    if not isinstance(details, dict):
        return None
    kind = details.get("kind")
    return kind if isinstance(kind, str) else None
