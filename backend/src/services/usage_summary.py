"""사용량 조회의 합계 계산(순수 함수): `daily_usage` 행 → 한 달 응답.

규칙은 `docs/018-api-usage/spec.md` "비즈니스 로직 단계" 2·4·5다.
- 합계는 모두 정수(`usage_ms`, `price_ms`)로 더한 뒤, 원 단위 변환·반올림은 합계마다 한 번만 한다.
  반올림한 금액끼리 더하지 않으므로 일별·workspace별 금액의 합은 월 합계와 1원 미만으로 다를 수 있다.
- 날짜 자르기·단가 계산은 집계(`models/daily_usage_models.py`)가 이미 했다. 여기서 다시 하지 않는다.
"""

import calendar
from collections import defaultdict
from collections.abc import Iterable
from datetime import date
from decimal import ROUND_HALF_UP, Decimal

from src.models.daily_usage_models import DailyUsage
from src.schemas.usage_response import (
    UsageDay,
    UsageResponse,
    UsageTotal,
    UsageWorkspace,
)

# 금액 원본 `price_ms`(단가(원/시간) × 밀리초)를 원으로 바꾸는 나눗수: 1시간 = 3,600,000밀리초.
_MS_PER_HOUR = Decimal(3_600_000)
_CENT = Decimal("0.01")


def month_bounds(year: int, month: int) -> tuple[date, date]:
    """그 달의 첫날과 마지막 날(양끝 포함). 다음 달 1일을 만들지 않아 `9999-12`에서도 넘치지 않는다."""
    last_day = calendar.monthrange(year, month)[1]
    return date(year, month, 1), date(year, month, last_day)


def to_amount(price_ms: int) -> Decimal:
    """금액 원본 → 원 단위 금액. 소수 둘째 자리에서 `ROUND_HALF_UP`, 항상 두 자리(`0.00`).

    `price_ms`는 BIGINT(최대 19자리)이고 `Decimal` 기본 정밀도는 28자리라 나눗셈·반올림이 정확하다.
    """
    return (Decimal(price_ms) / _MS_PER_HOUR).quantize(_CENT, rounding=ROUND_HALF_UP)


def summarize_month(
    rows: Iterable[DailyUsage], *, year: int, month: int
) -> UsageResponse:
    """한 달의 행 → 응답. 행은 그 유저·그 달의 것이어야 한다(저장소가 거른다). 순서는 상관없다."""
    first_day, last_day = month_bounds(year, month)
    # 날짜별·workspace(uid)별 정수 합. workspace는 이름과 첫·마지막 날짜도 모은다.
    day_totals: dict[date, list[int]] = defaultdict(lambda: [0, 0])
    ws_totals: dict[str, list[int]] = defaultdict(lambda: [0, 0])
    ws_names: dict[str, str] = {}
    ws_dates: dict[str, list[date]] = {}
    total_ms = total_price = 0
    for row in rows:
        day_totals[row.usage_date][0] += row.usage_ms
        day_totals[row.usage_date][1] += row.price_ms
        ws_totals[row.workspace_uid][0] += row.usage_ms
        ws_totals[row.workspace_uid][1] += row.price_ms
        # CR 이름은 바뀌지 않아 uid마다 이름이 하나다.
        ws_names[row.workspace_uid] = row.workspace_name
        bounds = ws_dates.setdefault(row.workspace_uid, [row.usage_date] * 2)
        bounds[0] = min(bounds[0], row.usage_date)
        bounds[1] = max(bounds[1], row.usage_date)
        total_ms += row.usage_ms
        total_price += row.price_ms

    # 그 달의 모든 날짜. 행이 없는 날은 0이다.
    # 날짜를 하루씩 더하지 않고 일(日)로 만든다(`9999-12-31` 다음 날은 없다).
    days = []
    for day_number in range(first_day.day, last_day.day + 1):
        day = date(year, month, day_number)
        usage_ms, price_ms = day_totals.get(day, (0, 0))
        days.append(UsageDay(date=day, usage_ms=usage_ms, amount=to_amount(price_ms)))

    # 금액 원본 내림차순 → 첫 날짜 → 이름 → uid(응답에 없지만 순서를 결정적으로 만든다).
    ordered = sorted(
        ws_totals,
        key=lambda uid: (-ws_totals[uid][1], ws_dates[uid][0], ws_names[uid], uid),
    )
    workspaces = [
        UsageWorkspace(
            name=ws_names[uid],
            first_date=ws_dates[uid][0],
            last_date=ws_dates[uid][1],
            usage_ms=ws_totals[uid][0],
            amount=to_amount(ws_totals[uid][1]),
        )
        for uid in ordered
    ]

    return UsageResponse(
        # 입력 문자열이 아니라 정한 연·월로 다시 만든다.
        month=f"{year:04d}-{month:02d}",
        total=UsageTotal(usage_ms=total_ms, amount=to_amount(total_price)),
        days=days,
        workspaces=workspaces,
    )
