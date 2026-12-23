"""내 쿼터 응답 모델과 `/docs` 응답 example(`docs/028-api-quota/spec.md`).

값은 유저 네임스페이스 ResourceQuota의 `status`를 정수 기본 단위(개수, 밀리코어, 바이트)로 바꾼 것이다.
단위는 크기 API(`workspace_size_response.py`)와 같다.
"""

from typing import Any

from pydantic import BaseModel, Field


class QuotaItem(BaseModel):
    """쿼터 항목 하나의 사용량과 한도."""

    used: int = Field(
        ge=0,
        description=(
            "지금 사용량(Quota `status.used`). 쿠버네티스가 센 값이라 생성·삭제 직후 잠깐 늦을 수 있다. "
            "한도를 줄이면 `limit`보다 클 수 있다"
        ),
    )
    limit: int = Field(ge=0, description="한도(Quota `status.hard`). 모든 유저가 같다")


class QuotaResponse(BaseModel):
    """현재 유저의 workspace 개수·CPU·메모리 쿼터."""

    workspaces: QuotaItem = Field(
        description="workspace 개수. 정리 중(`deleting`)인 것도 센다"
    )
    cpu_millicores: QuotaItem = Field(
        description="CPU 요청 합(1코어 = 1000). 끝나지 않은 Pod를 모두 센다(Ready 전 포함)"
    )
    memory_bytes: QuotaItem = Field(
        description="메모리 요청 합(바이트). 끝나지 않은 Pod를 모두 센다(Ready 전 포함)"
    )


# `/docs` 응답 example. workspace 셋 중 medium 하나와 small 하나가 실행 중인 경우다(기본 한도 2코어·4Gi).
QUOTA_EXAMPLE: dict[str, Any] = {
    "workspaces": {"used": 3, "limit": 10},
    "cpu_millicores": {"used": 1500, "limit": 2000},
    "memory_bytes": {"used": 3221225472, "limit": 4294967296},
}
