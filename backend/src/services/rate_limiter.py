"""가입·로그인 시도 제한기(`docs/045-api-auth-trial-and-rate-limit/spec.md` "시도 제한").

키마다 최근 시도 시각을 창 길이만큼 보관한다(sliding window log). 프로세스 메모리에만 두며,
확인과 기록 사이에 `await`가 없으므로 이벤트 루프에서 부르면 요청끼리 겹치지 않는다.
"""

import ipaddress
import logging
import math
from collections import deque
from collections.abc import Callable

from src.core.exception.my_exception import RateLimitedError

logger = logging.getLogger(__name__)

# 묶음마다 둘 키의 상한. 무작위 이메일·IP로 표를 키우는 공격을 막는다.
DEFAULT_MAX_KEYS = 10_000
# IPv6는 한 회선이 /64를 통째로 받으므로 앞 64비트로 묶는다.
IPV6_PREFIX = 64


def client_ip_key(host: str | None) -> str:
    """클라이언트 주소를 IP 묶음의 키로 바꾼다. IPv6는 /64 대역, 주소가 아니거나 없으면 그대로(없으면 빈 문자열)."""
    if not host:
        return ""
    try:
        address = ipaddress.ip_address(host)
    except ValueError:
        return host
    if isinstance(address, ipaddress.IPv6Address):
        # IPv4가 섞인 IPv6(::ffff:1.2.3.4)는 IPv4로 센다. 아니면 모든 IPv4가 한 /64로 묶인다.
        if address.ipv4_mapped is not None:
            return str(address.ipv4_mapped)
        return str(ipaddress.IPv6Network(f"{address}/{IPV6_PREFIX}", strict=False))
    return str(address)


class SlidingWindowLimiter:
    """키마다 `window_s`초 안의 시도를 `limit`번까지 통과시킨다. 시계는 단조 시계를 주입한다."""

    def __init__(
        self,
        *,
        name: str,
        limit: int,
        window_s: float,
        monotonic: Callable[[], float],
        max_keys: int = DEFAULT_MAX_KEYS,
    ) -> None:
        self._name = name
        self._limit = limit
        self._window_s = window_s
        self._monotonic = monotonic
        self._max_keys = max_keys
        # 키 → 창 안의 시도 시각(오래된 것부터). dict는 넣은 순서를 지켜 가장 먼저 들어온 키를 지울 수 있다.
        self._hits: dict[str, deque[float]] = {}

    def hit(self, key: str) -> int | None:
        """시도 하나를 센다. 통과면 None, 거절이면 다시 시도까지의 초(올림, 최소 1). 거절은 세지 않는다."""
        now = self._monotonic()
        hits = self._hits.get(key)
        if hits is not None:
            self._drop_expired(hits, now)
            if len(hits) >= self._limit:
                return max(1, math.ceil(hits[0] + self._window_s - now))
        else:
            self._make_room(now)
            hits = deque()
            self._hits[key] = hits
        hits.append(now)
        return None

    def check(self, key: str) -> None:
        """시도 하나를 센다. 넘으면 `RateLimitedError`(429). 로그에는 묶음 이름과 초만 남긴다(키는 개인정보)."""
        retry_after_s = self.hit(key)
        if retry_after_s is not None:
            logger.warning(
                "시도 제한 초과: bucket=%s retry_after_s=%s", self._name, retry_after_s
            )
            raise RateLimitedError(retry_after_s)

    def _drop_expired(self, hits: deque[float], now: float) -> None:
        """창 밖(`window_s`초 이전) 시각을 버린다."""
        while hits and hits[0] <= now - self._window_s:
            hits.popleft()

    def _make_room(self, now: float) -> None:
        """새 키를 넣기 전에 상한을 지킨다. 창이 지난 키부터, 그래도 넘치면 가장 먼저 들어온 키를 지운다."""
        if len(self._hits) < self._max_keys:
            return
        for key in list(self._hits):
            hits = self._hits[key]
            self._drop_expired(hits, now)
            if not hits:
                del self._hits[key]
        while len(self._hits) >= self._max_keys:
            del self._hits[next(iter(self._hits))]
