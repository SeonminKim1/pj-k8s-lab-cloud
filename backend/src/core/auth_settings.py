"""JWT 설정. 환경 변수를 호출 시점에 읽는다(import만으로는 키가 필요 없게)."""

import os
from dataclasses import dataclass, field

# HMAC-SHA256 키는 해시 길이(32바이트) 이상이어야 한다(RFC 7518 3.2).
MIN_SECRET_KEY_BYTES = 32
DEFAULT_EXPIRE_MINUTES = 60
# 만료 상한(하루). 아주 큰 값으로 사실상 만료 없는 토큰이 되는 것을 막는다.
MAX_EXPIRE_MINUTES = 1440

_EXPIRE_ERROR = f"JWT_EXPIRE_MINUTES는 1~{MAX_EXPIRE_MINUTES} 사이의 정수여야 합니다."


@dataclass(frozen=True)
class AuthSettings:
    """JWT 서명 키와 만료 시간. 키는 repr에 나오지 않는다."""

    secret_key: str = field(repr=False)
    expire_minutes: int


def load_auth_settings() -> AuthSettings:
    """`JWT_SECRET_KEY`·`JWT_EXPIRE_MINUTES`를 읽어 검증한다. 틀리면 RuntimeError(API가 시작하지 않는다).

    에러 메시지에 키 값을 넣지 않는다.
    """
    secret_key = os.getenv("JWT_SECRET_KEY", "")
    if len(secret_key.encode("utf-8")) < MIN_SECRET_KEY_BYTES:
        raise RuntimeError(
            f"JWT_SECRET_KEY가 없거나 {MIN_SECRET_KEY_BYTES}바이트보다 짧습니다."
        )

    raw_minutes = os.getenv("JWT_EXPIRE_MINUTES", str(DEFAULT_EXPIRE_MINUTES))
    # int()는 " 60 ", "+5", "1_0"도 받으므로 ASCII 숫자만 허용한다.
    if not (raw_minutes.isascii() and raw_minutes.isdigit()):
        raise RuntimeError(_EXPIRE_ERROR)
    expire_minutes = int(raw_minutes)
    if not 1 <= expire_minutes <= MAX_EXPIRE_MINUTES:
        raise RuntimeError(_EXPIRE_ERROR)

    return AuthSettings(secret_key=secret_key, expire_minutes=expire_minutes)


# 시도 제한 기본값(`docs/045-api-auth-trial-and-rate-limit/spec.md` "시도 제한").
DEFAULT_IP_LIMIT = 20
DEFAULT_IP_WINDOW_S = 60
DEFAULT_EMAIL_LIMIT = 10
DEFAULT_EMAIL_WINDOW_S = 900
# 창 길이 상한(하루). 아주 큰 값으로 사실상 풀리지 않는 제한이 되는 것을 막는다.
MAX_WINDOW_S = 86400
# 시도 한도의 최댓값. 제한기는 키마다 시각을 한도만큼 두므로 메모리를 묶는다(키 상한도 한도에 맞춰 준다).
MAX_LIMIT = 1000


@dataclass(frozen=True)
class RateLimitSettings:
    """가입·로그인·체험 로그인의 시도 제한 값. IP 묶음과 이메일 묶음마다 (한도, 창 길이 초)."""

    ip_limit: int
    ip_window_s: int
    email_limit: int
    email_window_s: int


def _read_int(name: str, default: int, *, maximum: int | None = None) -> int:
    """ASCII 숫자만 받아 1 이상(상한이 있으면 그 이하)인지 본다. 틀리면 RuntimeError."""
    raw = os.getenv(name, str(default))
    rule = f"1~{maximum}" if maximum is not None else "1 이상"
    error = f"{name}는 {rule}의 정수여야 합니다."
    # int()는 " 20 ", "+5", "1_0"도 받으므로 ASCII 숫자만 허용한다.
    if not (raw.isascii() and raw.isdigit()):
        raise RuntimeError(error)
    value = int(raw)
    if value < 1 or (maximum is not None and value > maximum):
        raise RuntimeError(error)
    return value


def load_rate_limit_settings() -> RateLimitSettings:
    """`AUTH_IP_LIMIT`·`AUTH_IP_WINDOW_S`·`AUTH_EMAIL_LIMIT`·`AUTH_EMAIL_WINDOW_S`를 읽어 검증한다.

    틀리면 RuntimeError(API가 시작하지 않는다).
    """
    return RateLimitSettings(
        ip_limit=_read_int("AUTH_IP_LIMIT", DEFAULT_IP_LIMIT, maximum=MAX_LIMIT),
        ip_window_s=_read_int(
            "AUTH_IP_WINDOW_S", DEFAULT_IP_WINDOW_S, maximum=MAX_WINDOW_S
        ),
        email_limit=_read_int(
            "AUTH_EMAIL_LIMIT", DEFAULT_EMAIL_LIMIT, maximum=MAX_LIMIT
        ),
        email_window_s=_read_int(
            "AUTH_EMAIL_WINDOW_S", DEFAULT_EMAIL_WINDOW_S, maximum=MAX_WINDOW_S
        ),
    )
