import pytest

from src.services.quota_quantity import to_count, to_memory_bytes, to_millicores


# CPU: 코어 수량을 밀리코어 정수로(1코어 = 1000). 기대값은 SPEC "값 바꾸기"의 단위에서 손으로 적었다.
@pytest.mark.parametrize(
    ("quantity", "expected"),
    [("2", 2000), ("1500m", 1500), ("0", 0), ("500m", 500), ("0.5m", 1)],
)
def test_to_millicores(quantity: str, expected: int) -> None:
    assert to_millicores(quantity) == expected


# 메모리: 바이트 정수. 정수가 아니면 올림한다(사용량을 덜 보이지 않게).
@pytest.mark.parametrize(
    ("quantity", "expected"),
    [
        ("4Gi", 4294967296),
        ("1536Mi", 1610612736),
        ("0", 0),
        ("1G", 1000000000),
        ("1500m", 2),
    ],
)
def test_to_memory_bytes(quantity: str, expected: int) -> None:
    assert to_memory_bytes(quantity) == expected


# 개수: Quota의 `count/*` 값(정수 그대로).
@pytest.mark.parametrize(("quantity", "expected"), [("10", 10), ("0", 0), ("1k", 1000)])
def test_to_count(quantity: str, expected: int) -> None:
    assert to_count(quantity) == expected


# 해석할 수 없거나 무한대·NaN·음수·JavaScript 안전 정수(2^53 - 1) 초과면 None("Quota 미준비"로 본다).
# 예외로 500을 내지 않는다(지수가 큰 값은 Decimal Overflow를 던진다).
@pytest.mark.parametrize(
    "quantity",
    ["", "abc", "inf", "NaN", "-1", "-500m", "1e999999", "9007199254740992", "10Pi"],
)
def test_invalid_is_none(quantity: str) -> None:
    assert to_millicores(quantity) is None
    assert to_memory_bytes(quantity) is None
    assert to_count(quantity) is None


# 상한 경계: 2^53 - 1은 그대로 준다(CPU는 밀리코어로 바꾼 뒤의 값으로 본다).
def test_max_safe_int() -> None:
    assert to_count("9007199254740991") == 9007199254740991
    assert to_millicores("9007199254740991m") == 9007199254740991
    assert to_millicores("9007199254740992m") is None
