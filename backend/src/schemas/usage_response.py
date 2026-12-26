"""사용량 응답 모델과 `/docs` 응답 example.

금액(`amount`)은 `Decimal`이라 JSON에서 문자열(`"250.00"`)로 나간다. JSON 숫자는 받는 쪽에서 float로 읽혀
float 금지 규칙이 응답 밖에서 깨지기 때문이다(`docs/018-api-usage/spec.md` "Response").
"""

import datetime as dt
from decimal import Decimal
from typing import Any

from pydantic import BaseModel, Field

_USAGE_MS = "사용 시간(밀리초)"
_AMOUNT = '원 단위 금액. 소수 둘째 자리까지 항상 두 자리 문자열(`"0.00"`)'


class UsageTotal(BaseModel):
    """그 달 전체 합계."""

    usage_ms: int = Field(description=_USAGE_MS)
    amount: Decimal = Field(description=_AMOUNT)


class UsageDay(BaseModel):
    """날짜 하나의 합계. 자기 모든 workspace의 합이다."""

    # 필드 이름 `date`가 타입 이름을 가리므로 타입은 모듈로 적는다.
    date: dt.date = Field(description="한국 날짜")
    usage_ms: int = Field(description=f"{_USAGE_MS}. 안 쓴 날은 0")
    amount: Decimal = Field(description=_AMOUNT)


class UsageWorkspace(BaseModel):
    """그 달에 쓴 workspace 하나의 합계. 지우고 같은 이름으로 다시 만든 workspace는 다른 항목이다."""

    name: str = Field(description="workspace 이름. 지운 workspace도 남는다")
    first_date: dt.date = Field(description="그 달에 사용량이 있는 첫 날짜(한국 날짜)")
    last_date: dt.date = Field(
        description="그 달에 사용량이 있는 마지막 날짜(한국 날짜)"
    )
    usage_ms: int = Field(description=_USAGE_MS)
    amount: Decimal = Field(description=_AMOUNT)


class UsageResponse(BaseModel):
    """한 달(한국 달)의 사용량. 금액은 합계마다 정수 원본을 더한 뒤 한 번만 반올림해, 일별·workspace별 금액의
    합이 `total.amount`와 1원 미만으로 다를 수 있다."""

    month: str = Field(description="조회한 달 `YYYY-MM`")
    total: UsageTotal = Field(description="그 달 전체")
    days: list[UsageDay] = Field(
        description="그 달의 모든 날짜(날짜 오름차순). 안 쓴 날은 0"
    )
    workspaces: list[UsageWorkspace] = Field(
        description=(
            "그 달에 쓴 workspace. 금액 내림차순 → 첫 날짜 → 이름 순. 안 쓴 달이면 빈 배열"
        )
    )


# `/docs` 응답 example. 12월 2일 1.5시간 + 3일 1시간(small 100원/시간) 사용, 나머지 날은 0.
def _example_days() -> list[dict[str, Any]]:
    """12월 31일치 일별 example."""
    used = {2: (5_400_000, "150.00"), 3: (3_600_000, "100.00")}
    days = []
    for day in range(1, 32):
        usage_ms, amount = used.get(day, (0, "0.00"))
        days.append(
            {"date": f"2026-12-{day:02d}", "usage_ms": usage_ms, "amount": amount}
        )
    return days


USAGE_RESPONSE_EXAMPLE: dict[str, Any] = {
    "month": "2026-12",
    "total": {"usage_ms": 9_000_000, "amount": "250.00"},
    "days": _example_days(),
    "workspaces": [
        {
            "name": "ml-practice",
            "first_date": "2026-12-02",
            "last_date": "2026-12-03",
            "usage_ms": 9_000_000,
            "amount": "250.00",
        }
    ],
}
