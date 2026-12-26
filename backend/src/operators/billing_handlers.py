"""일 집계 반복. 판단은 `DailyUsageService`·집계 저장소에 있고, 여기서는 반복·기다림·로그 수준만 정한다.

객체와 상관없는 주기 작업이라 객체별 handler가 아니라 태스크 하나로 돈다(`docs/017-component-billing-daily/spec.md`).
operator startup이 띄우고(첫 회차는 바로 돈다) cleanup이 취소한다. kopf를 import하지 않는다(단위 테스트는 함수를 바로 부른다).
"""

import asyncio
import logging

from src.core.db.postgres import is_transient_db_error
from src.models.daily_usage_models import USAGE_TIME_ZONE
from src.services.daily_usage_service import DailyUsageService

logger = logging.getLogger(__name__)


async def run_daily_usage_aggregation(
    *, service: DailyUsageService, interval_s: float
) -> None:
    """집계 → interval_s 기다림을 취소될 때까지 반복한다. 첫 회차는 바로 돈다(operator가 꺼진 동안 밀린 구간).

    - 잠금을 못 얻으면(다른 operator가 집계 중) 정상이라 디버그 로그만 남긴다.
    - 실패는 로그만 남기고 다음 주기에 다시 한다. 이미 커밋한 배치는 남는다(배치마다 완결).
      일시적 DB 오류(연결 실패, 타임아웃, 풀 대기)는 경고 한 줄, 그 밖은 버그일 수 있어 스택을 담은 에러다.
    - 로그에는 개수만 남긴다(유저 정보를 싣지 않는다). 취소는 잡지 않는다.
    """
    while True:
        try:
            result = await service.aggregate()
            if result is None:
                logger.debug("다른 집계가 잠금을 쥐고 있어 이번 일 집계를 건너뛴다")
            elif result.rebuilt:
                # 반영한 구간이 없어도 남긴다(배포 뒤 한 번 일어나는 일이라 운영자가 확인할 수 있게).
                logger.info(
                    "일 집계를 %s 날짜로 다시 만들었다: 구간 %s개 반영, workspace %s개, 행 %s개 씀",
                    USAGE_TIME_ZONE,
                    result.segments_aggregated,
                    result.workspaces,
                    result.rows_written,
                )
            elif result.workspaces or result.segments_aggregated:
                logger.info(
                    "일 집계: 구간 %s개 반영, workspace %s개, 행 %s개 씀, %s개 지움",
                    result.segments_aggregated,
                    result.workspaces,
                    result.rows_written,
                    result.rows_deleted,
                )
        except Exception as error:
            if is_transient_db_error(error):
                logger.warning(
                    "일 집계 실패(일시적), %s초 뒤 다시: %s", interval_s, error
                )
            else:
                logger.exception("일 집계 실패, %s초 뒤 다시", interval_s)
        await asyncio.sleep(interval_s)
