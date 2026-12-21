"""크기 프리셋 목록 응답 모델과 `/docs` 응답 example(`docs/021-api-workspace-sizes/spec.md`).

사양은 정수 기본 단위(밀리코어, 바이트)다. 쿠버네티스 수량 표기(`500m`, `1Gi`)를 공개 계약으로 두지 않고,
표시 문구는 화면이 정한다.
"""

from typing import Any

from pydantic import BaseModel, Field

from src.models.workspace_models import WorkspaceSize


class WorkspaceSizeResponse(BaseModel):
    """크기 프리셋 하나: 사양과 지금 적용되는 단가."""

    size: WorkspaceSize = Field(description="생성 요청의 `size`에 넣는 값")
    cpu_millicores: int = Field(
        description="CPU 양(1코어 = 1000). requests·limits에 같은 값이다"
    )
    memory_bytes: int = Field(
        description="메모리 양(바이트). requests·limits에 같은 값이다"
    )
    storage_bytes: int = Field(
        description="디스크(PVC) 용량(바이트). 스토리지는 과금하지 않는다"
    )
    price_per_hour: int = Field(
        description=(
            "지금 적용되는 단가(정수 원/시간, 컴퓨트만). 단가는 사용 구간이 열릴 때 스냅샷하므로, "
            "이 응답 뒤에 단가가 바뀌면 그 뒤에 여는 구간부터 새 단가다"
        )
    )


class WorkspaceSizeListResponse(BaseModel):
    """크기 프리셋 전체와 생성 요청의 기본 크기."""

    items: list[WorkspaceSizeResponse] = Field(
        description="크기 프리셋 전체. 작은 것부터(`WorkspaceSize` 선언 순서)"
    )
    default_size: WorkspaceSize = Field(
        description="생성 요청에서 `size`를 생략하면 쓰는 크기"
    )


# `/docs` 응답 example. 값을 적어 둔다(만들려면 schemas가 services의 변환을 불러야 한다). 상수를 바꾸면
# 이 example도 함께 고친다. 실제 응답과 다르면 `test_example_matches_real_response`가 실패한다.
WORKSPACE_SIZE_LIST_EXAMPLE: dict[str, Any] = {
    "items": [
        {
            "size": "small",
            "cpu_millicores": 500,
            "memory_bytes": 1073741824,
            "storage_bytes": 5368709120,
            "price_per_hour": 100,
        },
        {
            "size": "medium",
            "cpu_millicores": 1000,
            "memory_bytes": 2147483648,
            "storage_bytes": 10737418240,
            "price_per_hour": 200,
        },
        {
            "size": "large",
            "cpu_millicores": 2000,
            "memory_bytes": 4294967296,
            "storage_bytes": 21474836480,
            "price_per_hour": 400,
        },
    ],
    "default_size": "small",
}
