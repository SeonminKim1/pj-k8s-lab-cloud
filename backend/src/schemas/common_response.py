"""여러 라우터의 응답이 함께 쓰는 타입."""

from datetime import UTC, datetime
from typing import Annotated

from pydantic import AwareDatetime, PlainSerializer


def format_utc_millis(value: datetime) -> str:
    """UTC 밀리초 ISO 8601 문자열(예: `2026-12-10T09:30:00.123Z`).

    Pydantic 기본 직렬화는 마이크로초 6자리를 쓰므로, 저장 정밀도(밀리초)에 맞춰 고정한다.
    """
    return (
        value.astimezone(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")
    )


# 응답의 시각 필드 타입. JSON에서 항상 UTC·밀리초·`Z` 표기다.
ResponseDatetime = Annotated[
    AwareDatetime, PlainSerializer(format_utc_millis, return_type=str, when_used="json")
]
