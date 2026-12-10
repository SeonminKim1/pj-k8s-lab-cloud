"""현재 유저 API."""

from typing import Annotated

from fastapi import APIRouter, Depends

from src.core.dependencies import CurrentUser, get_auth_service
from src.schemas.error_response import ERROR_401, ERROR_500
from src.schemas.user_response import USER_RESPONSE_EXAMPLE, UserResponse
from src.services.auth_service import AuthService

router = APIRouter(
    prefix="/users", tags=["users"], responses={**ERROR_401, **ERROR_500}
)


@router.get(
    "/me",
    summary="내 정보 조회",
    description="현재 유저의 정보. 에러 code: `docs/003-api-auth/spec.md`",
    responses={
        200: {"content": {"application/json": {"example": USER_RESPONSE_EXAMPLE}}}
    },
)
async def get_me(
    user: CurrentUser,
    auth_service: Annotated[AuthService, Depends(get_auth_service)],
) -> UserResponse:
    return auth_service.me(user)
