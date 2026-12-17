import pytest

from src.core.exception.my_exception import ErrorEnum
from src.core.exception.validation import error_for_validation


# body의 email·password·name 에러는 필드별 코드다. 누락(type missing)도 같다.
@pytest.mark.parametrize(
    ("loc", "error_type", "expected"),
    [
        (("body", "email"), "value_error", ErrorEnum.USER_INVALID_EMAIL),
        (("body", "email"), "missing", ErrorEnum.USER_INVALID_EMAIL),
        (("body", "password"), "string_too_short", ErrorEnum.USER_INVALID_PASSWORD),
        (("body", "password"), "missing", ErrorEnum.USER_INVALID_PASSWORD),
        (("body", "name"), "value_error", ErrorEnum.WORKSPACE_INVALID_NAME),
        (("body", "name"), "missing", ErrorEnum.WORKSPACE_INVALID_NAME),
    ],
)
def test_field_errors(
    loc: tuple[str, ...], error_type: str, expected: ErrorEnum
) -> None:
    errors = [{"loc": loc, "type": error_type, "input": "secret-password"}]
    assert error_for_validation(errors) is expected


# body 없음·JSON 객체 아님·깨진 JSON은 ("body",) 또는 ("body", 위치)다. 다른 필드도 일반 코드다.
@pytest.mark.parametrize(
    "loc",
    [("body",), ("body", 1), ("body", "size"), ("query", "email"), ()],
)
def test_other_errors(loc: tuple[str | int, ...]) -> None:
    assert error_for_validation([{"loc": loc}]) is ErrorEnum.INVALID_PARAMETER


# 첫 번째 에러만 본다. email과 password가 둘 다 틀리면 앞의 것이다.
def test_first_error_wins() -> None:
    errors = [{"loc": ("body", "password")}, {"loc": ("body", "email")}]
    assert error_for_validation(errors) is ErrorEnum.USER_INVALID_PASSWORD


# 에러가 비어 있으면 일반 코드다.
def test_no_errors() -> None:
    assert error_for_validation([]) is ErrorEnum.INVALID_PARAMETER
