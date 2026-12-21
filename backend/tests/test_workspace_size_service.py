"""WorkspaceSizeService: 상수 → 응답 변환, 순서, 기본 크기, 수량 변환 규칙."""

import pytest

from src.models.usage_segment_models import UNIT_PRICES
from src.models.workspace_models import (
    DEFAULT_WORKSPACE_SIZE,
    SIZE_PRESETS,
    SizePreset,
    WorkspaceSize,
)
from src.schemas.workspace_size_response import (
    WORKSPACE_SIZE_LIST_EXAMPLE,
    WorkspaceSizeListResponse,
)
from src.services.workspace_size_service import (
    WorkspaceSizeService,
    to_bytes,
    to_millicores,
)


def _real_service() -> WorkspaceSizeService:
    return WorkspaceSizeService(
        presets=SIZE_PRESETS, prices=UNIT_PRICES, default_size=DEFAULT_WORKSPACE_SIZE
    )


# 실제 상수의 값이 그대로 나온다(PRD 완료 기준).
def test_real_constants_are_returned() -> None:
    result = _real_service().list_sizes()

    assert result.default_size is WorkspaceSize.SMALL
    assert [
        (
            item.size,
            item.cpu_millicores,
            item.memory_bytes,
            item.storage_bytes,
            item.price_per_hour,
        )
        for item in result.items
    ] == [
        (
            size,
            to_millicores(SIZE_PRESETS[size].cpu),
            to_bytes(SIZE_PRESETS[size].memory),
            to_bytes(SIZE_PRESETS[size].storage),
            UNIT_PRICES[size],
        )
        for size in WorkspaceSize
    ]


# 순서는 `WorkspaceSize` 선언 순서다. 넘겨받은 dict의 순서에 기대지 않는다.
def test_order_follows_enum_not_mapping() -> None:
    reversed_presets = dict(reversed(list(SIZE_PRESETS.items())))
    service = WorkspaceSizeService(
        presets=reversed_presets, prices=UNIT_PRICES, default_size=WorkspaceSize.SMALL
    )

    sizes = [item.size for item in service.list_sizes().items]

    assert sizes == list(WorkspaceSize)


# 상수의 값을 바꾸면 코드 수정 없이 응답이 따라온다(PRD 완료 기준).
def test_follows_injected_constants() -> None:
    presets = {
        WorkspaceSize.SMALL: SizePreset(cpu="250m", memory="512Mi", storage="1Gi"),
        WorkspaceSize.MEDIUM: SizePreset(cpu="3", memory="6Gi", storage="30Gi"),
        WorkspaceSize.LARGE: SizePreset(cpu="8", memory="16Gi", storage="100Gi"),
    }
    prices = {
        WorkspaceSize.SMALL: 50,
        WorkspaceSize.MEDIUM: 600,
        WorkspaceSize.LARGE: 1600,
    }
    service = WorkspaceSizeService(
        presets=presets, prices=prices, default_size=WorkspaceSize.MEDIUM
    )

    result = service.list_sizes()

    assert result.default_size is WorkspaceSize.MEDIUM
    assert [
        (i.cpu_millicores, i.memory_bytes, i.storage_bytes, i.price_per_hour)
        for i in result.items
    ] == [
        (250, 512 * 2**20, 2**30, 50),
        (3000, 6 * 2**30, 30 * 2**30, 600),
        (8000, 16 * 2**30, 100 * 2**30, 1600),
    ]


# 실제 프리셋 전부가 0보다 큰 정수 기본 단위로 바뀐다(SPEC "배포 전에 테스트가 막는다").
@pytest.mark.parametrize("size", list(WorkspaceSize))
def test_real_presets_convert_to_positive_ints(size: WorkspaceSize) -> None:
    preset = SIZE_PRESETS[size]

    assert to_millicores(preset.cpu) > 0
    assert to_bytes(preset.memory) > 0
    assert to_bytes(preset.storage) > 0


# 응답 example은 응답 모델로 검증되고, 실제 응답과 같다. 상수를 바꾸고 example을 그대로 두면 `/docs`에
# 옛 단가가 남으므로 여기서 실패한다(코드 리뷰 반영).
def test_example_matches_real_response() -> None:
    WorkspaceSizeListResponse.model_validate(WORKSPACE_SIZE_LIST_EXAMPLE)

    real = _real_service().list_sizes().model_dump(mode="json")

    assert real == WORKSPACE_SIZE_LIST_EXAMPLE


@pytest.mark.parametrize(
    ("quantity", "expected"),
    [("500m", 500), ("1", 1000), ("2", 2000), ("1500m", 1500)],
)
def test_to_millicores(quantity: str, expected: int) -> None:
    assert to_millicores(quantity) == expected


@pytest.mark.parametrize(
    ("quantity", "expected"),
    [
        ("1Gi", 2**30),
        ("512Mi", 512 * 2**20),
        # parse_quantity가 Decimal('1610612736.0')을 돌려준다. 소수점이 있어도 정수 값이다.
        ("1.5Gi", 1610612736),
        ("1G", 10**9),
    ],
)
def test_to_bytes(quantity: str, expected: int) -> None:
    assert to_bytes(quantity) == expected


# 밀리코어 아래가 남는 CPU, 0은 거절한다.
# `inf`는 parse_quantity가 `Decimal('Infinity')`로 받는다. OverflowError가 아니라 ValueError여야 한다.
@pytest.mark.parametrize("quantity", ["0.5m", "0", "0m", "inf"])
def test_to_millicores_rejects(quantity: str) -> None:
    with pytest.raises(ValueError, match="정수 단위"):
        to_millicores(quantity)


# 바이트가 정수가 아닌 값, 0은 거절한다.
@pytest.mark.parametrize("quantity", ["0.5", "1500m", "0", "0Gi", "Infinity"])
def test_to_bytes_rejects(quantity: str) -> None:
    with pytest.raises(ValueError, match="정수 단위"):
        to_bytes(quantity)
