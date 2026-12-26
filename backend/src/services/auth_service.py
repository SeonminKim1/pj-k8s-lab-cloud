"""로그인·현재 유저 확인. 유저 규칙은 `UserService`, 토큰은 `TokenService`에 맡긴다.

가입은 `Tenant` 생성이 함께 있어 `SignupService`에 있다.
"""

from src.core.exception.my_exception import ErrorEnum, MyApiError
from src.models.user_models import LoginEmail, LoginPassword, User, normalize_email
from src.schemas.auth_response import TokenResponse
from src.schemas.user_response import UserResponse
from src.services.rate_limiter import SlidingWindowLimiter
from src.services.token_service import TokenService
from src.services.user_service import UserService


class AuthService:
    """auth API의 비즈니스 로직. 라우터는 이 클래스의 함수 하나만 부른다."""

    def __init__(
        self,
        *,
        user_service: UserService,
        token_service: TokenService,
        email_limiter: SlidingWindowLimiter | None = None,
    ) -> None:
        """`email_limiter`는 로그인 API만 넣는다. 현재 유저 확인은 제한을 세지 않는다."""
        self._user_service = user_service
        self._token_service = token_service
        self._email_limiter = email_limiter

    async def login(
        self, *, email: LoginEmail, password: LoginPassword
    ) -> TokenResponse:
        """자격 증명이 맞으면 access token을 발급한다. 틀리면 USER_INVALID_CREDENTIALS.

        이메일 묶음을 비밀번호 검증 전에 센다. 넘으면 AUTH_RATE_LIMITED(429)이고 해시 풀을 쓰지 않는다.
        """
        if self._email_limiter is not None:
            self._email_limiter.check(normalize_email(email))
        user = await self._user_service.authenticate(email=email, password=password)
        return self._token_service.issue(user.id)

    async def current_user(self, token: str | None) -> User:
        """Bearer 토큰의 유저. 토큰 없음·무효·없는 유저는 모두 AUTH_INVALID_TOKEN.

        token이 None이면 헤더 없음·Bearer 아님·빈 토큰이다(의존성이 그렇게 넘긴다).
        DB 실패는 401로 바꾸지 않고 그대로 올려 500이 되게 한다.
        """
        if not token:
            raise MyApiError(ErrorEnum.AUTH_INVALID_TOKEN)
        user_id = self._token_service.verify(token)
        user = await self._user_service.find_user(user_id)
        if user is None:
            raise MyApiError(ErrorEnum.AUTH_INVALID_TOKEN)
        return user

    def me(self, user: User) -> UserResponse:
        """현재 유저를 응답으로 바꾼다. 라우터가 `User` 필드를 직접 다루지 않게 한다."""
        return UserResponse.from_user(user)
