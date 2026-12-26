"""시도 제한기: `docs/045-api-auth-trial-and-rate-limit/spec.md` "시도 제한"."""

import logging

import pytest

from src.core.exception.my_exception import RateLimitedError
from src.services.rate_limiter import (
    EVICT_SCAN,
    MAX_TOTAL_HITS,
    SlidingWindowLimiter,
    client_ip_key,
)


class FakeMonotonic:
    """테스트가 움직이는 단조 시계."""

    def __init__(self) -> None:
        self.now = 1000.0

    def __call__(self) -> float:
        return self.now


def make_limiter(
    clock: FakeMonotonic, *, limit: int = 3, window_s: float = 60, max_keys: int = 100
) -> SlidingWindowLimiter:
    return SlidingWindowLimiter(
        name="test", limit=limit, window_s=window_s, monotonic=clock, max_keys=max_keys
    )


# 한도까지는 통과하고, 넘으면 가장 오래된 시도가 창을 벗어날 때까지의 초를 돌려준다.
def test_allows_up_to_limit_then_rejects() -> None:
    clock = FakeMonotonic()
    limiter = make_limiter(clock)
    assert [limiter.hit("a") for _ in range(3)] == [None, None, None]
    clock.now += 10
    assert limiter.hit("a") == 50


# 키마다 따로 센다.
def test_keys_are_independent() -> None:
    clock = FakeMonotonic()
    limiter = make_limiter(clock, limit=1)
    assert limiter.hit("a") is None
    assert limiter.hit("b") is None
    assert limiter.hit("a") is not None


# 거절한 시도는 세지 않는다: 계속 보내도 가장 오래된 시도가 창을 벗어나면 풀린다.
def test_rejected_attempts_are_not_counted() -> None:
    clock = FakeMonotonic()
    limiter = make_limiter(clock, limit=1, window_s=60)
    assert limiter.hit("a") is None
    for _ in range(5):
        clock.now += 10
        assert limiter.hit("a") is not None
    clock.now += 10  # 처음 시도 뒤 60초
    assert limiter.hit("a") is None


# 창은 미끄러진다: 오래된 시도만 빠지고 최근 시도는 남는다.
def test_window_slides() -> None:
    clock = FakeMonotonic()
    limiter = make_limiter(clock, limit=2, window_s=60)
    assert limiter.hit("a") is None  # t=0
    clock.now += 30
    assert limiter.hit("a") is None  # t=30
    clock.now += 30  # t=60: 첫 시도가 빠진다
    assert limiter.hit("a") is None
    assert limiter.hit("a") == 30  # t=30 시도가 빠지는 t=90까지


# 다시 시도까지의 초는 올림하고 최소 1이다.
@pytest.mark.parametrize(("elapsed", "expected"), [(0.5, 60), (59.2, 1), (59.99, 1)])
def test_retry_after_rounds_up(elapsed: float, expected: int) -> None:
    clock = FakeMonotonic()
    limiter = make_limiter(clock, limit=1, window_s=60)
    limiter.hit("a")
    clock.now += elapsed
    assert limiter.hit("a") == expected


# 키 상한을 넘기면 창이 지난 키부터 지운다(최근 키는 남는다).
def test_max_keys_drops_expired_first() -> None:
    clock = FakeMonotonic()
    limiter = make_limiter(clock, limit=1, window_s=60, max_keys=2)
    limiter.hit("old")
    clock.now += 61
    limiter.hit("recent")
    limiter.hit("new")  # 상한: 창이 지난 "old"를 지운다
    assert limiter.hit("recent") is not None


# 창이 지난 키가 없으면 가장 오래 시도가 없던(한도 아래인) 키를 지운다. 순서는 넣은 순서가 아니라 마지막 시도다.
def test_max_keys_drops_least_recent_under_limit() -> None:
    clock = FakeMonotonic()
    limiter = make_limiter(clock, limit=2, window_s=60, max_keys=2)
    limiter.hit("first")
    limiter.hit("second")
    limiter.hit("first")  # "first"가 가장 최근이 된다
    assert limiter.hit("third") is None  # "second"를 지운다
    assert limiter.hit("first") is not None  # 2번 센 그대로 남았다
    assert limiter.hit("second") is None  # 지워져 0부터 센다(이때 "third"가 지워진다)


# 리뷰 시나리오: 한도에 걸린 키는 새 키로 표를 채워도 지워지지 않는다(지우면 제한이 풀린다).
def test_blocked_key_survives_flood_of_new_keys() -> None:
    clock = FakeMonotonic()
    limiter = make_limiter(clock, limit=2, window_s=60, max_keys=3)
    limiter.hit("victim")
    limiter.hit("victim")
    assert limiter.hit("victim") is not None
    for i in range(50):
        limiter.hit(f"random-{i}")
    assert limiter.hit("victim") is not None


# 볼 수 있는 키가 모두 한도에 걸렸으면 새 키를 거절한다(fail closed). 가장 먼저 풀리는 키의 초를 준다.
def test_new_key_rejected_when_all_keys_blocked() -> None:
    clock = FakeMonotonic()
    limiter = make_limiter(clock, limit=1, window_s=60, max_keys=2)
    limiter.hit("a")
    clock.now += 10
    limiter.hit("b")
    assert limiter.hit("new") == 50
    assert limiter.hit("a") is not None
    assert limiter.hit("b") is not None
    clock.now += 50  # "a"의 창이 지났다
    assert limiter.hit("new") is None


# 표가 차도 한 번에 앞의 `EVICT_SCAN`개만 본다(요청마다 표 전체를 훑지 않는다).
def test_eviction_scans_bounded_number_of_keys() -> None:
    clock = FakeMonotonic()
    size = EVICT_SCAN + 4
    limiter = make_limiter(clock, limit=2, window_s=60, max_keys=size)
    for i in range(EVICT_SCAN):
        limiter.hit(f"blocked-{i}")
        limiter.hit(f"blocked-{i}")
    for i in range(size - EVICT_SCAN):
        limiter.hit(
            f"tail-{i}"
        )  # 한도 아래라 지울 수 있지만 앞의 EVICT_SCAN개 뒤에 있다
    assert limiter.hit("new") is not None
    # 본 키는 끝으로 옮겨져, 다음 새 키는 한도 아래인 "tail-0"을 지우고 들어온다.
    assert limiter.hit("new") is None
    assert "tail-0" not in limiter._hits
    assert all(f"blocked-{i}" in limiter._hits for i in range(EVICT_SCAN))


# 키 상한은 한도에 맞춰 줄어 보관할 시각 수(키 × 한도)가 `MAX_TOTAL_HITS`를 넘지 않는다.
def test_max_keys_shrinks_with_limit() -> None:
    clock = FakeMonotonic()
    limiter = make_limiter(clock, limit=MAX_TOTAL_HITS // 2, window_s=60, max_keys=100)
    for key in ("a", "b", "c", "d"):
        limiter.hit(key)
    assert len(limiter._hits) == 2


# IPv4는 그대로, IPv6는 /64로 묶는다. IPv4가 섞인 IPv6는 IPv4로, 주소가 아니면 그대로, 없으면 빈 문자열.
@pytest.mark.parametrize(
    ("host", "key"),
    [
        ("203.0.113.7", "203.0.113.7"),
        ("2001:db8:1:2:aaaa::1", "2001:db8:1:2::/64"),
        ("2001:db8:1:2:ffff:ffff:ffff:ffff", "2001:db8:1:2::/64"),
        ("::ffff:203.0.113.7", "203.0.113.7"),
        ("testclient", "testclient"),
        (None, ""),
        ("", ""),
    ],
)
def test_client_ip_key(host: str | None, key: str) -> None:
    assert client_ip_key(host) == key


# `check`는 넘으면 `RateLimitedError`(다시 시도까지의 초)를 던지고, 로그에는 키(IP·이메일)를 남기지 않는다.
def test_check_raises_without_logging_key(caplog: pytest.LogCaptureFixture) -> None:
    clock = FakeMonotonic()
    limiter = make_limiter(clock, limit=1, window_s=60)
    limiter.check("alice@example.com")
    with caplog.at_level(logging.WARNING), pytest.raises(RateLimitedError) as exc_info:
        limiter.check("alice@example.com")
    assert exc_info.value.retry_after_s == 60
    assert "bucket=test" in caplog.text
    assert "alice" not in caplog.text
