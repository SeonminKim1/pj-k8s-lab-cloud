"""현재 시각. 현재 시각은 입력만으로 정해지지 않으므로 서비스에 생성자로 주입한다."""

from datetime import UTC, datetime
from typing import Protocol


class Clock(Protocol):
    """현재 시각을 돌려주는 객체. 테스트는 고정 시각을 돌려주는 가짜를 넣는다."""

    def now(self) -> datetime:
        """UTC, 밀리초 정밀도의 현재 시각."""
        ...


def truncate_to_millis(value: datetime) -> datetime:
    """저장 정밀도(밀리초, `CLAUDE.md` "시각")에 맞춰 마이크로초 아래를 버린다(반올림하지 않는다)."""
    return value.replace(microsecond=value.microsecond // 1000 * 1000)


class SystemClock:
    """실제 시계. UTC 현재 시각을 밀리초로 잘라 돌려준다."""

    def now(self) -> datetime:
        """UTC, 밀리초 정밀도의 현재 시각."""
        return truncate_to_millis(datetime.now(UTC))
