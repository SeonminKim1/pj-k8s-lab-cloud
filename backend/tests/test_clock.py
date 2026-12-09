from datetime import UTC, datetime

from src.core.clock import SystemClock, truncate_to_millis


# 마이크로초 아래(밀리초 미만)를 버리고 나머지는 그대로 둔다.
def test_truncate_to_millis() -> None:
    value = datetime(2026, 12, 10, 1, 2, 3, 456789, tzinfo=UTC)
    assert truncate_to_millis(value) == datetime(
        2026, 12, 10, 1, 2, 3, 456000, tzinfo=UTC
    )


# 실제 시계는 UTC이고 밀리초 정밀도다.
def test_system_clock_is_utc_millis() -> None:
    now = SystemClock().now()
    assert now.tzinfo == UTC
    assert now.microsecond % 1000 == 0
