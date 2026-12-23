"""ResourceQuota 수량 문자열 → 응답 정수(순수 함수). 기준은 `docs/028-api-quota/spec.md` "값 바꾸기"다.

크기 API의 변환(`workspace_size_service.py`)과 규칙이 다르다: 사용량은 0일 수 있고, 정수가 아니면
예외 대신 올림한다(형식 때문에 500을 내지 않고 사용량을 덜 보이지 않게). 해석할 수 없으면 None이다.
"""

from decimal import ROUND_CEILING, Decimal

from kubernetes.utils import parse_quantity

_MILLI_PER_CORE = 1000


def _to_int(quantity: str, *, scale: int) -> int | None:
    """수량에 scale을 곱해 올림한 0 이상의 정수. 해석할 수 없거나 무한대·NaN·음수면 None."""
    try:
        value: Decimal = parse_quantity(quantity) * scale
    except ValueError:
        return None
    # `parse_quantity`는 `inf`·`NaN`·음수도 받는다. NaN 비교는 예외 없이 False라 is_finite를 먼저 본다.
    if not value.is_finite() or value < 0:
        return None
    return int(value.to_integral_value(rounding=ROUND_CEILING))


def to_millicores(quantity: str) -> int | None:
    """CPU 수량(`2`, `1500m`)을 밀리코어 정수로(1코어 = 1000)."""
    return _to_int(quantity, scale=_MILLI_PER_CORE)


def to_memory_bytes(quantity: str) -> int | None:
    """메모리 수량(`4Gi`)을 바이트 정수로."""
    return _to_int(quantity, scale=1)


def to_count(quantity: str) -> int | None:
    """개수 수량(`count/*`, `10`)을 정수로."""
    return _to_int(quantity, scale=1)
