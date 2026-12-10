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
