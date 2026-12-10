from datetime import UTC, datetime, timedelta
from typing import Any

import jwt
import pytest

from src.core.auth_settings import AuthSettings
from src.core.exception.my_exception import ErrorEnum, MyApiError
from src.services.token_service import TokenService

# 64바이트: HS512로 위조하는 테스트에서도 키 길이 경고 없이 "같은 키, 다른 알고리즘"을 확인한다.
_KEY = "token-test-secret-key-" + "0123456789abcdef" * 2 + "0123456789"
_USER_ID = "u0123456789ab"
# 밀리초가 있는 시각. iat는 초 단위로 내린 값이어야 한다.
_NOW = datetime(2026, 12, 10, 0, 0, 0, 900000, tzinfo=UTC)
_NOW_SECONDS = int(datetime(2026, 12, 10, tzinfo=UTC).timestamp())


class MutableClock:
    """테스트가 시각을 옮길 수 있는 가짜 시계."""

    def __init__(self, now: datetime) -> None:
        self.current = now

    def now(self) -> datetime:
        return self.current


@pytest.fixture
def clock() -> MutableClock:
    return MutableClock(_NOW)


@pytest.fixture
def service(clock: MutableClock) -> TokenService:
    return TokenService(
        settings=AuthSettings(secret_key=_KEY, expire_minutes=60), clock=clock
    )


def _sign(payload: dict[str, Any], key: str = _KEY, algorithm: str = "HS256") -> str:
    """테스트용으로 임의의 claim을 서명한다."""
    return jwt.encode(payload, key, algorithm=algorithm)


def _assert_invalid(service: TokenService, token: str) -> None:
    with pytest.raises(MyApiError) as exc_info:
        service.verify(token)
    assert exc_info.value.error_enum is ErrorEnum.AUTH_INVALID_TOKEN


# 발급한 토큰을 검증하면 유저 ID가 나온다. claim은 sub·iat·exp뿐이고 iat는 초 단위로 내린다.
def test_issue_and_verify(service: TokenService) -> None:
    issued = service.issue(_USER_ID)
    assert issued.token_type == "bearer"
    assert issued.expires_in == 3600
    # 고정 시각 토큰이라 PyJWT의 시스템 시각 만료 검증은 끄고 claim만 본다.
    claims = jwt.decode(
        issued.access_token,
        _KEY,
        algorithms=["HS256"],
        options={"verify_exp": False, "verify_iat": False},
    )
    assert claims == {
        "sub": _USER_ID,
        "iat": _NOW_SECONDS,
        "exp": _NOW_SECONDS + 3600,
    }
    assert service.verify(issued.access_token) == _USER_ID


# 만료 1초 전까지는 통과하고, 만료 시각이 되면 실패한다(leeway 0, 주입한 시계 기준).
def test_expiry_boundary(service: TokenService, clock: MutableClock) -> None:
    token = service.issue(_USER_ID).access_token
    clock.current = datetime.fromtimestamp(_NOW_SECONDS + 3599, tz=UTC)
    assert service.verify(token) == _USER_ID
    clock.current = datetime.fromtimestamp(_NOW_SECONDS + 3600, tz=UTC)
    _assert_invalid(service, token)


# 시스템 시각이 아니라 주입한 시계로 만료를 본다(먼 과거 시각의 토큰도 시계가 같으면 통과).
def test_uses_injected_clock(clock: MutableClock) -> None:
    clock.current = datetime(2000, 1, 1, tzinfo=UTC)
    service = TokenService(
        settings=AuthSettings(secret_key=_KEY, expire_minutes=1), clock=clock
    )
    token = service.issue(_USER_ID).access_token
    clock.current += timedelta(seconds=30)
    assert service.verify(token) == _USER_ID


# 다른 키로 서명한 토큰은 거절한다.
def test_wrong_key(service: TokenService) -> None:
    token = _sign(
        {"sub": _USER_ID, "iat": _NOW_SECONDS, "exp": _NOW_SECONDS + 60},
        key="other-secret-key-0123456789abcdefgh",
    )
    _assert_invalid(service, token)


# alg none과 HS256이 아닌 알고리즘은 같은 키여도 거절한다.
@pytest.mark.parametrize("algorithm", ["none", "HS512"])
def test_other_algorithms(service: TokenService, algorithm: str) -> None:
    payload = {"sub": _USER_ID, "iat": _NOW_SECONDS, "exp": _NOW_SECONDS + 60}
    key = None if algorithm == "none" else _KEY
    token = jwt.encode(payload, key, algorithm=algorithm)
    _assert_invalid(service, token)


# JWT 형식이 아닌 문자열은 거절한다.
@pytest.mark.parametrize("token", ["", "not-a-jwt", "a.b.c"])
def test_malformed(service: TokenService, token: str) -> None:
    _assert_invalid(service, token)


# sub·iat·exp 중 하나라도 없으면 거절한다(시각 검증을 꺼도 require가 확인한다).
@pytest.mark.parametrize("missing", ["sub", "iat", "exp"])
def test_missing_claim(service: TokenService, missing: str) -> None:
    payload = {"sub": _USER_ID, "iat": _NOW_SECONDS, "exp": _NOW_SECONDS + 60}
    del payload[missing]
    _assert_invalid(service, _sign(payload))


# iat·exp가 정수가 아니면(문자열, bool, 실수) 거절한다.
@pytest.mark.parametrize("claim", ["iat", "exp"])
@pytest.mark.parametrize("value", ["9999999999", True, 9999999999.5])
def test_non_int_times(service: TokenService, claim: str, value: object) -> None:
    payload: dict[str, Any] = {
        "sub": _USER_ID,
        "iat": _NOW_SECONDS,
        "exp": _NOW_SECONDS + 60,
    }
    payload[claim] = value
    _assert_invalid(service, _sign(payload))


# sub가 유저 ID 형식이 아니거나 문자열이 아니면 거절한다.
@pytest.mark.parametrize("subject", ["Alice", "", "u" + "a" * 60, 123])
def test_invalid_subject(service: TokenService, subject: object) -> None:
    token = _sign({"sub": subject, "iat": _NOW_SECONDS, "exp": _NOW_SECONDS + 60})
    _assert_invalid(service, token)
