"""사용량 요청·응답 타입: `month` 형식, 응답 example, 금액 직렬화."""

from datetime import date
from decimal import Decimal
from typing import Annotated

import pytest
from pydantic import Field, TypeAdapter, ValidationError

from src.schemas.usage_request import USAGE_MONTH_PATTERN
from src.schemas.usage_response import (
    USAGE_RESPONSE_EXAMPLE,
    UsageDay,
    UsageResponse,
    UsageTotal,
)

# 라우터의 `Query(pattern=...)`와 같은 Pydantic 엔진으로 검증한다(Python `re`와 다를 수 있다).
_MONTH = TypeAdapter(Annotated[str, Field(pattern=USAGE_MONTH_PATTERN)])


@pytest.mark.parametrize(
    "month", ["0001-01", "0010-06", "0100-12", "1999-09", "2026-12", "9999-12"]
)
def test_month_accepts_valid(month: str) -> None:
    assert _MONTH.validate_python(month) == month


@pytest.mark.parametrize(
    "month",
    [
        "0000-01",  # 연도 0000은 없다
        "2026-1",  # 월 한 자리
        "2026-13",
        "2026-00",
        "26-12",
        "20261-12",
        "",
        "2026-12\n",  # 끝 줄바꿈
        " 2026-12",
        "2026/12",
        "2०२६-12",  # 비ASCII 숫자(데바나가리). `\d`라면 통과한다
        "２０２６-12",  # 전각 숫자
    ],
)
def test_month_rejects_invalid(month: str) -> None:
    with pytest.raises(ValidationError):
        _MONTH.validate_python(month)


def test_response_example_matches_schema() -> None:
    response = UsageResponse.model_validate(USAGE_RESPONSE_EXAMPLE)
    # example은 31일 달이고 금액 문자열은 JSON 그대로 돌아온다.
    assert len(response.days) == 31
    assert response.model_dump(mode="json") == USAGE_RESPONSE_EXAMPLE


def test_amount_serializes_as_string() -> None:
    day = UsageDay(date=date(2026, 12, 1), usage_ms=0, amount=Decimal("0.00"))
    total = UsageTotal(usage_ms=1, amount=Decimal("1234.50"))
    assert day.model_dump(mode="json")["amount"] == "0.00"
    assert total.model_dump_json() == '{"usage_ms":1,"amount":"1234.50"}'
