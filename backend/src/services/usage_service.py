"""사용량 조회: 로그인한 유저의 한 달(한국 달) 사용량(`docs/018-api-usage/spec.md`)."""

from datetime import date
from typing import Protocol

from src.core.clock import Clock
from src.models.daily_usage_models import USAGE_ZONE, DailyUsage
from src.models.user_models import User
from src.schemas.usage_response import UsageResponse
from src.services.usage_summary import month_bounds, summarize_month


class DailyUsageReader(Protocol):
    """이 서비스가 쓰는 `daily_usage` 조회. 실제 구현은 `DailyUsageRepository`."""

    async def list_for_owner(
        self, *, owner_id: str, first_day: date, last_day: date
    ) -> list[DailyUsage]: ...


class UsageService:
    """한 달 사용량 조회. `daily_usage`만 읽는다."""

    def __init__(self, *, repository: DailyUsageReader, clock: Clock) -> None:
        self._repository = repository
        self._clock = clock

    async def get_month(self, user: User, month: str | None) -> UsageResponse:
        """`month`(`YYYY-MM`, 형식은 요청 스키마가 검증)의 사용량. None이면 지금의 한국 달."""
        if month is None:
            # 달 경계는 일 집계와 같은 한국 시간이다(UTC 말일 15시부터 한국은 다음 달 1일).
            now = self._clock.now().astimezone(USAGE_ZONE)
            year, month_number = now.year, now.month
        else:
            year_text, month_text = month.split("-")
            year, month_number = int(year_text), int(month_text)
        first_day, last_day = month_bounds(year, month_number)
        rows = await self._repository.list_for_owner(
            owner_id=user.id, first_day=first_day, last_day=last_day
        )
        return summarize_month(rows, year=year, month=month_number)
