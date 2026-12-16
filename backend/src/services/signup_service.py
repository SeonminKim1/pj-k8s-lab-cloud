"""가입: 유저를 만들고 그 유저의 `Tenant` CR을 만든다. `Tenant` 생성 실패는 가입 결과를 바꾸지 않는다."""

import logging

from src.models.user_models import Email, Password
from src.repository.tenant_repository import TenantRepository
from src.schemas.user_response import UserResponse
from src.services.user_service import UserService

logger = logging.getLogger(__name__)


class SignupService:
    """가입 API의 비즈니스 로직.

    `AuthService`와 나눈 이유: 현재 유저 의존성이 `AuthService`를 받으므로, 거기에 Tenant 저장소를 붙이면
    보호된 API 전체가 쿠버네티스 클라이언트에 의존하게 된다.
    """

    def __init__(
        self, *, user_service: UserService, tenant_repository: TenantRepository
    ) -> None:
        self._user_service = user_service
        self._tenant_repository = tenant_repository

    async def signup(self, *, email: Email, password: Password) -> UserResponse:
        """유저를 만들고(커밋) Tenant를 만든다. 토큰은 주지 않는다(발급 경로는 로그인 하나)."""
        user = await self._user_service.register(email=email, password=password)
        await self._ensure_tenant(user.id)
        return UserResponse.from_user(user)

    async def _ensure_tenant(self, user_id: str) -> None:
        """Tenant를 만든다. 실패하면 경고 로그만 남긴다(보정은 workspace 생성이 한다).

        `Exception`만 잡으므로 요청 취소(`CancelledError`)는 그대로 전파된다.
        로그에는 유저 ID와 예외만 남긴다. 이메일·비밀번호는 이 함수에 오지 않는다.
        """
        try:
            await self._tenant_repository.ensure(user_id)
        except Exception:
            logger.warning(
                "Tenant 생성 실패(가입은 성공): user_id=%s", user_id, exc_info=True
            )
