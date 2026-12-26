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
# 묶음 하나가 보관할 시도 시각의 최대 개수(키 상한 × 한도). 한도를 올리면 키 상한이 줄어 메모리가 묶인다.
MAX_TOTAL_HITS = 200_000
# 표가 찼을 때 지울 키를 찾으며 앞에서부터 볼 키 수. 요청마다 표 전체를 훑지 않는다.
EVICT_SCAN = 16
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
    """키마다 `window_s`초 안의 시도를 `limit`번까지 통과시킨다. 시계는 단조 시계를 주입한다.

    키는 마지막 시도 순서로 둔다. 표가 차면 앞(가장 오래 시도가 없던 키)부터 보되, 한도에 걸린 키는
    지우지 않는다(지우면 0부터 다시 세어 제한이 풀린다). 지울 키가 없으면 새 키를 거절한다.
    """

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
        self._max_keys = max(1, min(max_keys, MAX_TOTAL_HITS // limit))
        # 키 → 창 안의 시도 시각(오래된 것부터). dict 순서는 마지막 시도 순서다(시도마다 끝으로 옮긴다).
        self._hits: dict[str, deque[float]] = {}

    def hit(self, key: str) -> int | None:
        """시도 하나를 센다. 통과면 None, 거절이면 다시 시도까지의 초(올림, 최소 1). 거절은 세지 않는다."""
        now = self._monotonic()
        hits = self._hits.pop(key, None)
        if hits is None:
            retry_after_s = self._make_room(now)
            if retry_after_s is not None:
                return retry_after_s
            hits = deque()
        # 거절된 시도도 "최근"으로 친다. 공격받는 키가 표 앞으로 밀려 지워지지 않게 한다.
        self._hits[key] = hits
        self._drop_expired(hits, now)
        if len(hits) >= self._limit:
            return self._retry_after(hits, now)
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

    def _retry_after(self, hits: deque[float], now: float) -> int:
        """가장 오래된 시도가 창 밖으로 나갈 때까지의 초(올림, 최소 1)."""
        return max(1, math.ceil(hits[0] + self._window_s - now))

    def _drop_expired(self, hits: deque[float], now: float) -> None:
        """창 밖(`window_s`초 이전) 시각을 버린다."""
        while hits and hits[0] <= now - self._window_s:
            hits.popleft()

    def _make_room(self, now: float) -> int | None:
        """새 키를 넣을 자리를 만든다. 자리가 있으면 None, 없으면 다시 시도까지의 초.

        앞에서부터 `EVICT_SCAN`개까지 본다. 창이 지났거나 한도 아래인 키는 지우고, 한도에 걸린 키는 끝으로 옮겨
        남긴다. 모두 한도에 걸렸으면 새 키를 거절한다(fail closed). 그중 가장 먼저 풀리는 키의 초를 돌려준다.
        """
        if len(self._hits) < self._max_keys:
            return None
        soonest: int | None = None
        for _ in range(min(EVICT_SCAN, len(self._hits))):
            key = next(iter(self._hits))
            hits = self._hits.pop(key)
            self._drop_expired(hits, now)
            if len(hits) < self._limit:
                return None
            self._hits[key] = hits
            wait = self._retry_after(hits, now)
            soonest = wait if soonest is None else min(soonest, wait)
        logger.warning("시도 제한 표가 가득 참: bucket=%s", self._name)
        return soonest
