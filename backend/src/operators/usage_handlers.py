"""고아 사용 구간 훑기 반복. 판단은 `WorkspaceMeteringService.sweep`에 있고, 여기서는 반복·기다림·로그 수준만 정한다.

CR이 없는 열린 구간은 객체별 handler가 볼 수 없어 객체와 상관없는 반복이 하나 필요하다
(`docs/016-component-metering/spec.md` "고아 구간 훑기"). operator startup이 태스크로 띄우고(첫 회차는 바로 돈다)
cleanup이 취소한다. kopf를 import하지 않는다(단위 테스트는 함수를 바로 부른다).
"""

import asyncio
import logging

from src.core.db.postgres import is_transient_db_error
from src.services.k8s_service import is_transient_error
from src.services.workspace_metering_service import WorkspaceMeteringService

logger = logging.getLogger(__name__)


async def run_usage_sweep(
    *, service: WorkspaceMeteringService, interval_s: float
) -> None:
    """훑기 → interval_s 기다림을 취소될 때까지 반복한다. 첫 회차는 바로 돈다(operator가 꺼진 동안 지운 CR의 구간).

    훑기 전체의 실패(구간 목록 조회 등)는 로그만 남기고 다음 주기에 다시 한다. 구간 하나의 실패는 서비스가 잡는다.
    일시적 오류(DB·쿠버네티스 연결 실패)는 경고 한 줄, 그 밖은 버그일 수 있어 스택을 담은 에러다. 취소는 잡지 않는다.
    """
    while True:
        try:
            closed = await service.sweep()
            if closed:
                logger.info("CR이 없는 사용 구간 %s개를 닫았다", closed)
        except Exception as error:
            if is_transient_error(error) or is_transient_db_error(error):
                logger.warning(
                    "사용 구간 훑기 실패(일시적), %s초 뒤 다시: %s", interval_s, error
                )
            else:
                logger.exception("사용 구간 훑기 실패, %s초 뒤 다시", interval_s)
        await asyncio.sleep(interval_s)
