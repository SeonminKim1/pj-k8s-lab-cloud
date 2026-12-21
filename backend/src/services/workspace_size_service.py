"""크기 프리셋 목록: 사양(`SIZE_PRESETS`)과 단가(`UNIT_PRICES`)를 응답으로 바꾼다
(`docs/021-api-workspace-sizes/spec.md`).

값을 다시 적지 않는다. 상수는 생성자로 받아 테스트가 가짜 값을 넣을 수 있게 하고, 실제 값은
`core/dependencies.py`가 넣는다.
"""

from collections.abc import Mapping
from decimal import Decimal

from kubernetes.utils import parse_quantity

from src.models.workspace_models import SizePreset, WorkspaceSize
from src.schemas.workspace_size_response import (
    WorkspaceSizeListResponse,
    WorkspaceSizeResponse,
)

_MILLI_PER_CORE = 1000


def _to_positive_int(value: Decimal, quantity: str) -> int:
    """0보다 큰 유한한 정수인 `Decimal`만 int로 바꾼다. `Decimal('1610612736.0')`도 정수다.

    `parse_quantity`는 `inf`를 `Decimal('Infinity')`로 받으므로 먼저 거른다(그대로 두면 `int()`에서
    OverflowError가 나 ValueError 계약이 깨진다).
    """
    if not value.is_finite() or value != value.to_integral_value() or value <= 0:
        raise ValueError(f"0보다 큰 정수 단위로 바꿀 수 없는 수량: {quantity}")
    return int(value)


def to_millicores(quantity: str) -> int:
    """CPU 수량(`500m`, `1`)을 밀리코어 정수로. 정수가 아니거나 0 이하면 ValueError."""
    return _to_positive_int(parse_quantity(quantity) * _MILLI_PER_CORE, quantity)


def to_bytes(quantity: str) -> int:
    """메모리·디스크 수량(`1Gi`, `512Mi`)을 바이트 정수로. 정수가 아니거나 0 이하면 ValueError."""
    return _to_positive_int(parse_quantity(quantity), quantity)


class WorkspaceSizeService:
    """크기 프리셋 목록. I/O가 없어 동기 메서드다."""

    def __init__(
        self,
        *,
        presets: Mapping[WorkspaceSize, SizePreset],
        prices: Mapping[WorkspaceSize, int],
        default_size: WorkspaceSize,
    ) -> None:
        self._presets = presets
        self._prices = prices
        self._default_size = default_size

    def list_sizes(self) -> WorkspaceSizeListResponse:
        """`WorkspaceSize` 선언 순서(작은 것부터)의 프리셋 전체.

        상수에 없는 크기는 KeyError(500)다. 세 목록의 키 일치는 테스트가 배포 전에 막는다.
        """
        items = []
        for size in WorkspaceSize:
            preset = self._presets[size]
            items.append(
                WorkspaceSizeResponse(
                    size=size,
                    cpu_millicores=to_millicores(preset.cpu),
                    memory_bytes=to_bytes(preset.memory),
                    storage_bytes=to_bytes(preset.storage),
                    price_per_hour=self._prices[size],
                )
            )
        return WorkspaceSizeListResponse(items=items, default_size=self._default_size)
