"""일 집계 한 회차: 집계 저장소의 배치를 마지막 배치까지 반복하고 결과를 모은다.

판단(날짜 자르기·범위)은 `models/daily_usage_models.py`, 배치 하나(트랜잭션 하나)는 `repository/daily_usage_repository.py`에 있다.
여기서는 반복과 끝 조건만 정한다(`docs/017-component-billing-daily/spec.md` "집계 한 번").
"""

from typing import Protocol

from src.models.daily_usage_models import DailyUsageBatch

# 배치 하나에서 반영하는 닫힌 구간 수의 상한. 트랜잭션 길이(집계 잠금을 쥐는 시간)를 짧게 둔다.
BATCH_SIZE = 500


class DailyUsageBatchRepository(Protocol):
    """집계 저장소에서 서비스가 쓰는 부분(테스트는 가짜를 넣는다)."""

    async def aggregate_batch(self, *, batch_size: int) -> DailyUsageBatch | None: ...


class DailyUsageService:
    """일 집계 회차를 돈다. 상태를 갖지 않는다."""

    def __init__(
        self, repository: DailyUsageBatchRepository, batch_size: int = BATCH_SIZE
    ) -> None:
        # 0 이하면 끝 조건(반영 수 < 배치 크기)이 참이 되지 않아 끝없이 돈다.
        if batch_size < 1:
            raise ValueError("batch_size는 1 이상이어야 한다")
        self._repository = repository
        self._batch_size = batch_size

    async def aggregate(self) -> DailyUsageBatch | None:
        """배치를 마지막 배치까지 반복하고 합친 결과를 돌려준다.

        - 반영한 닫힌 구간이 배치 크기보다 적으면 마지막 배치다(저장소가 열린 구간까지 계산했다).
        - 첫 배치에서 잠금을 못 얻으면(다른 operator가 집계 중) None. 중간 배치에서 못 얻으면 끼어든 쪽이
          나머지를 하므로 앞 배치까지 합친 결과를 돌려주고 끝낸다.
        - 배치 실패는 그대로 올린다. 앞 배치는 이미 커밋돼 있다(배치마다 완결).
        """
        total: DailyUsageBatch | None = None
        while True:
            batch = await self._repository.aggregate_batch(batch_size=self._batch_size)
            if batch is None:
                return total
            total = batch if total is None else total.plus(batch)
            if batch.segments_aggregated < self._batch_size:
                return total
