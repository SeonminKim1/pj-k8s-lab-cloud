"""사용량 라우터의 요청 쿼리 타입과 `/docs` 쿼리 example."""

from typing import Annotated, Any

from fastapi import Query

# `YYYY-MM`. 연은 `0001`~`9999`, 월은 `01`~`12`(`docs/018-api-usage/spec.md` "Request").
# - `0000`을 빼려고 연도를 갈래로 나눈다. Pydantic 기본 엔진(Rust `regex`)에는 lookahead가 없다.
# - `\d`는 유니코드 숫자(예: 데바나가리)에도 맞으므로 `[0-9]`만 쓴다.
USAGE_MONTH_PATTERN = (
    r"^(000[1-9]|00[1-9][0-9]|0[1-9][0-9]{2}|[1-9][0-9]{3})-(0[1-9]|1[0-2])$"
)

USAGE_MONTH_EXAMPLES: dict[str, Any] = {
    "month": {"summary": "2026년 12월", "value": "2026-12"},
}

# 조회할 달. 생략하면 이번 달(한국 시간). 형식이 틀리면 검증 에러(→ `invalid_parameter` 400).
UsageMonthQuery = Annotated[
    str | None,
    Query(
        description="조회할 달(한국 시간) `YYYY-MM`. 생략하면 이번 달",
        pattern=USAGE_MONTH_PATTERN,
        openapi_examples=USAGE_MONTH_EXAMPLES,
    ),
]
