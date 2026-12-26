"""체험 계정 로그인(`docs/045-api-auth-trial-and-rate-limit/spec.md` "API: 체험 계정 로그인").

토큰 발급과 `Tenant` 저장소를 함께 쓰므로 `AuthService`와 나눈다. `AuthService`에 `Tenant` 저장소를 붙이면
현재 유저 의존성을 쓰는 보호된 API 전체가 쿠버네티스 클라이언트에 의존하게 된다.
"""

import logging

from src.repository.tenant_repository import TenantRepository
from src.schemas.auth_response import TokenResponse
from src.services.token_service import TokenService
from src.services.user_service import UserService

logger = logging.getLogger(__name__)


class TrialService:
    """체험 계정 로그인 API의 비즈니스 로직."""

    def __init__(
        self,
        *,
        user_service: UserService,
        token_service: TokenService,
        tenant_repository: TenantRepository,
    ) -> None:
        self._user_service = user_service
        self._token_service = token_service
        self._tenant_repository = tenant_repository

    async def login(self) -> TokenResponse:
        """체험 계정의 access token. 없으면 만들고, 이 요청이 만들었을 때만 `Tenant`를 만든다.

        `Tenant` 생성 실패는 가입처럼 경고 로그만 남긴다(보정은 workspace 생성이 한다).
        """
        user, created = await self._user_service.ensure_trial_user()
        if created:
            try:
                await self._tenant_repository.ensure(user.id)
            except Exception:
                logger.warning(
                    "Tenant 생성 실패(체험 로그인은 성공): user_id=%s",
                    user.id,
                    exc_info=True,
                )
        return self._token_service.issue(user.id)
