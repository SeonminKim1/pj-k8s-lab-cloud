"""고아 구간 훑기 반복: 바로 한 번, 그 뒤 주기마다. 실패해도 다음 주기에 다시 한다. kopf 없이 함수만 부른다."""

import asyncio
import logging
from typing import cast

import pytest
from sqlalchemy.exc import OperationalError

from src.operators import usage_handlers
from src.operators.usage_handlers import run_usage_sweep
from src.services.workspace_metering_service import WorkspaceMeteringService


class FakeMetering:
    """`sweep`의 결과를 차례로 돌려주거나 던진다. 다 쓰면 반복을 멈추려고 취소한다."""

    def __init__(self, results: list[int | BaseException]) -> None:
        self.results = results
        self.calls = 0

    async def sweep(self) -> int:
        self.calls += 1
        if not self.results:
            raise asyncio.CancelledError
        result = self.results.pop(0)
        if isinstance(result, BaseException):
            raise result
        return result


async def _run(fake: FakeMetering) -> None:
    with pytest.raises(asyncio.CancelledError):
        async with asyncio.timeout(1):
            await run_usage_sweep(
                service=cast(WorkspaceMeteringService, fake), interval_s=0.01
            )


# 첫 회차는 기다리지 않고 바로 돈다(operator 시작 때 훑기).
async def test_first_sweep_runs_immediately() -> None:
    fake = FakeMetering([])
    await _run(fake)
    assert fake.calls == 1


# 실패해도 멈추지 않고 다음 주기에 다시 한다. 일시적 DB 오류는 경고, 그 밖은 스택을 담은 에러, 닫았으면 정보 로그.
async def test_sweep_continues_after_failures(
    caplog: pytest.LogCaptureFixture,
) -> None:
    fake = FakeMetering(
        [
            OperationalError("SELECT", {}, Exception("connection refused")),
            RuntimeError("bug"),
            2,
            0,
        ]
    )
    with caplog.at_level(logging.INFO, logger=usage_handlers.logger.name):
        await _run(fake)

    assert fake.calls == 5
    records = [r for r in caplog.records if r.name == usage_handlers.logger.name]
    assert [r.levelno for r in records] == [
        logging.WARNING,
        logging.ERROR,
        logging.INFO,
    ]
    assert records[0].exc_info is None
    assert records[1].exc_info is not None
