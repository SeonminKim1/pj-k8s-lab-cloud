"""DailyUsageService: 배치 반복, 끝 조건, 잠금 실패, 결과 합산, 실패 전파(가짜 저장소)."""

import pytest

from src.models.daily_usage_models import DailyUsageBatch
from src.services.daily_usage_service import BATCH_SIZE, DailyUsageService


class FakeBatchRepository:
    """정해 둔 배치 결과를 차례로 돌려준다. 예외를 넣으면 그 차례에 던진다."""

    def __init__(self, results: list[DailyUsageBatch | None | Exception]) -> None:
        self._results = list(results)
        self.batch_sizes: list[int] = []

    async def aggregate_batch(self, *, batch_size: int) -> DailyUsageBatch | None:
        self.batch_sizes.append(batch_size)
        result = self._results.pop(0)
        if isinstance(result, Exception):
            raise result
        return result


def _batch(segments: int, rows: int = 0) -> DailyUsageBatch:
    return DailyUsageBatch(
        segments_aggregated=segments, workspaces=1, rows_written=rows
    )


def test_default_batch_size() -> None:
    assert BATCH_SIZE == 500


# 배치 크기가 0 이하면 끝 조건이 참이 되지 않으므로 만들 때 거절한다.
@pytest.mark.parametrize("batch_size", [0, -1])
def test_rejects_non_positive_batch_size(batch_size: int) -> None:
    with pytest.raises(ValueError):
        DailyUsageService(FakeBatchRepository([]), batch_size=batch_size)


# 반영한 닫힌 구간이 배치 크기보다 적으면 한 번으로 끝난다.
async def test_single_batch() -> None:
    repo = FakeBatchRepository([_batch(1, rows=2)])
    assert await DailyUsageService(repo, batch_size=3).aggregate() == _batch(1, rows=2)
    assert repo.batch_sizes == [3]


# 배치가 차면 다음 배치를 돌고, 결과를 모두 더한다. 딱 맞게 차면 빈 마지막 배치(열린 구간)까지 돈다.
async def test_repeats_until_last_batch_and_sums() -> None:
    repo = FakeBatchRepository(
        [_batch(3, rows=1), _batch(3, rows=2), _batch(0, rows=4)]
    )
    total = await DailyUsageService(repo, batch_size=3).aggregate()
    assert total == DailyUsageBatch(segments_aggregated=6, workspaces=3, rows_written=7)
    assert repo.batch_sizes == [3, 3, 3]


# 첫 배치에서 잠금을 못 얻으면 None(다른 operator가 집계 중).
async def test_first_batch_locked() -> None:
    repo = FakeBatchRepository([None])
    assert await DailyUsageService(repo, batch_size=3).aggregate() is None


# 중간 배치에서 잠금을 못 얻으면 앞 배치까지 합친 결과를 돌려주고 끝낸다.
async def test_later_batch_locked_returns_so_far() -> None:
    repo = FakeBatchRepository([_batch(3, rows=1), None])
    assert await DailyUsageService(repo, batch_size=3).aggregate() == _batch(3, rows=1)
    assert repo.batch_sizes == [3, 3]


# 배치 실패는 그대로 올린다(앞 배치는 저장소에서 이미 커밋됐다).
async def test_failure_propagates() -> None:
    repo = FakeBatchRepository([_batch(3), RuntimeError("db down")])
    with pytest.raises(RuntimeError, match="db down"):
        await DailyUsageService(repo, batch_size=3).aggregate()
