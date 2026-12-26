"""일 집계 반복: 바로 한 번, 그 뒤 주기마다. 실패해도 다음 주기에 다시 한다. kopf 없이 함수만 부른다."""

import asyncio
import logging
from typing import cast

import pytest
from sqlalchemy.exc import OperationalError

from src.models.daily_usage_models import DailyUsageBatch
from src.operators import billing_handlers
from src.operators.billing_handlers import run_daily_usage_aggregation
from src.services.daily_usage_service import DailyUsageService


class FakeService:
    """`aggregate`의 결과를 차례로 돌려주거나 던진다. 다 쓰면 반복을 멈추려고 취소한다."""

    def __init__(self, results: list[DailyUsageBatch | None | BaseException]) -> None:
        self.results = results
        self.calls = 0

    async def aggregate(self) -> DailyUsageBatch | None:
        self.calls += 1
        if not self.results:
            raise asyncio.CancelledError
        result = self.results.pop(0)
        if isinstance(result, BaseException):
            raise result
        return result


async def _run(fake: FakeService) -> None:
    with pytest.raises(asyncio.CancelledError):
        async with asyncio.timeout(1):
            await run_daily_usage_aggregation(
                service=cast(DailyUsageService, fake), interval_s=0.01
            )


def _records(caplog: pytest.LogCaptureFixture) -> list[logging.LogRecord]:
    return [r for r in caplog.records if r.name == billing_handlers.logger.name]


# 첫 회차는 기다리지 않고 바로 돈다(operator가 꺼진 동안 밀린 구간).
async def test_first_run_is_immediate() -> None:
    fake = FakeService([])
    await _run(fake)
    assert fake.calls == 1


# 실패해도 멈추지 않고 다음 주기에 다시 한다. 일시적 DB 오류는 경고, 그 밖은 스택을 담은 에러.
# 쓴 것이 있으면 개수만 정보 로그, 아무것도 안 했으면 로그 없음, 잠금을 못 얻으면 디버그.
async def test_continues_after_failures_with_log_levels(
    caplog: pytest.LogCaptureFixture,
) -> None:
    fake = FakeService(
        [
            OperationalError("SELECT", {}, Exception("connection refused")),
            RuntimeError("bug"),
            DailyUsageBatch(segments_aggregated=2, workspaces=1, rows_written=3),
            DailyUsageBatch(),
            None,
        ]
    )
    with caplog.at_level(logging.DEBUG, logger=billing_handlers.logger.name):
        await _run(fake)

    assert fake.calls == 6
    records = _records(caplog)
    assert [r.levelno for r in records] == [
        logging.WARNING,
        logging.ERROR,
        logging.INFO,
        logging.DEBUG,
    ]
    assert records[0].exc_info is None
    assert records[1].exc_info is not None
    assert "구간 2개" in records[2].getMessage()


# 취소는 잡지 않는다(operator 종료). 기다리는 중에 취소해도 그대로 끝난다.
async def test_cancel_while_sleeping_propagates() -> None:
    fake = FakeService([DailyUsageBatch()] * 100)
    task = asyncio.create_task(
        run_daily_usage_aggregation(
            service=cast(DailyUsageService, fake), interval_s=10
        )
    )
    await asyncio.sleep(0.01)
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task
    assert fake.calls == 1


# 다시 집계는 반영한 구간이 없어도 정보 로그 한 줄을 남긴다(배포 뒤 운영자가 확인한다).
async def test_rebuild_is_logged_even_without_segments(
    caplog: pytest.LogCaptureFixture,
) -> None:
    fake = FakeService([DailyUsageBatch(rebuilt=True)])
    with caplog.at_level(logging.DEBUG, logger=billing_handlers.logger.name):
        await _run(fake)

    records = _records(caplog)
    assert [r.levelno for r in records] == [logging.INFO]
    assert "Asia/Seoul 날짜로 다시 만들었다" in records[0].getMessage()
