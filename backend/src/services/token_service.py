"""access token(JWT) 발급·검증. PyJWT는 이 모듈에서만 쓴다."""

import math

import jwt

from src.core.auth_settings import AuthSettings
from src.core.clock import Clock
from src.core.exception.my_exception import ErrorEnum, MyApiError
from src.models.k8s_names import is_user_id
from src.schemas.auth_response import TokenResponse

ALGORITHM = "HS256"
REQUIRED_CLAIMS = ["sub", "iat", "exp"]


def _is_int(value: object) -> bool:
    """JWT 시각(NumericDate)으로 받는 정수인지. bool은 int의 하위 클래스라 따로 뺀다."""
    return isinstance(value, int) and not isinstance(value, bool)


class TokenService:
    """토큰 발급·검증. 시각은 주입한 시계 하나로 발급과 만료 검증을 모두 한다."""

    def __init__(self, *, settings: AuthSettings, clock: Clock) -> None:
        self._settings = settings
        self._clock = clock

    def _now_seconds(self) -> int:
        """현재 시각(초 단위로 내림)."""
        return math.floor(self._clock.now().timestamp())

    def issue(self, user_id: str) -> TokenResponse:
        """유저 ID를 `sub`로 담은 토큰을 만든다."""
        issued_at = self._now_seconds()
        expires_at = issued_at + self._settings.expire_minutes * 60
        token = jwt.encode(
            {"sub": user_id, "iat": issued_at, "exp": expires_at},
            self._settings.secret_key,
            algorithm=ALGORITHM,
        )
        return TokenResponse(access_token=token, expires_in=expires_at - issued_at)

    def verify(self, token: str) -> str:
        """토큰이 유효하면 유저 ID를 돌려준다. 실패 이유와 상관없이 AUTH_INVALID_TOKEN."""
        try:
            # 허용 알고리즘을 HS256 하나로 고정해 `none`·다른 알고리즘 토큰을 막는다.
            # 시각 검증은 PyJWT가 시스템 시각을 쓰므로 끄고 아래에서 주입한 시계로 직접 한다.
            # require는 verify_*를 꺼도 claim 존재를 확인한다.
            claims = jwt.decode(
                token,
                self._settings.secret_key,
                algorithms=[ALGORITHM],
                options={
                    "require": REQUIRED_CLAIMS,
                    "verify_exp": False,
                    "verify_iat": False,
                    "verify_nbf": False,
                },
            )
        except jwt.PyJWTError:
            raise MyApiError(ErrorEnum.AUTH_INVALID_TOKEN) from None

        subject, issued_at, expires_at = claims["sub"], claims["iat"], claims["exp"]
        # 시각 검증을 끄면 PyJWT는 iat·exp의 타입을 보지 않는다.
        if not (_is_int(issued_at) and _is_int(expires_at)):
            raise MyApiError(ErrorEnum.AUTH_INVALID_TOKEN)
        # 만료 시각과 같아지면 만료다(leeway 0).
        if self._now_seconds() >= expires_at:
            raise MyApiError(ErrorEnum.AUTH_INVALID_TOKEN)
        # 형식이 틀린 유저 ID는 DB를 조회하지 않고 거절한다.
        if not isinstance(subject, str) or not is_user_id(subject):
            raise MyApiError(ErrorEnum.AUTH_INVALID_TOKEN)
        return subject
