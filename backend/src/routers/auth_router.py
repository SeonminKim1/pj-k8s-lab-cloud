"""가입·로그인 API."""

from typing import Annotated

from fastapi import APIRouter, Body, Depends, status

from src.core.dependencies import get_auth_service, get_signup_service
from src.schemas.auth_request import (
    LOGIN_EXAMPLES,
    SIGNUP_EXAMPLES,
    LoginRequest,
    SignupRequest,
)
from src.schemas.auth_response import TOKEN_RESPONSE_EXAMPLE, TokenResponse
from src.schemas.error_response import ERROR_400, ERROR_500, LOGIN_ERROR_401
from src.schemas.user_response import USER_RESPONSE_EXAMPLE, UserResponse
from src.services.auth_service import AuthService
from src.services.signup_service import SignupService

# 에러 code 목록의 기준은 기능 문서의 에러 표다.
_ERRORS_DOC = "에러 code: `docs/003-api-auth/spec.md`"

router = APIRouter(prefix="/auth", tags=["auth"], responses={**ERROR_400, **ERROR_500})


@router.post(
    "/signup",
    status_code=status.HTTP_201_CREATED,
    summary="가입",
    description=(
        "이메일과 비밀번호로 유저를 만들고 그 유저의 Tenant를 만든다"
        "(Tenant 생성이 실패해도 가입은 성공). 토큰은 주지 않는다. "
        f"{_ERRORS_DOC}"
    ),
    responses={
        201: {"content": {"application/json": {"example": USER_RESPONSE_EXAMPLE}}}
    },
)
async def signup(
    body: Annotated[SignupRequest, Body(openapi_examples=SIGNUP_EXAMPLES)],
    signup_service: Annotated[SignupService, Depends(get_signup_service)],
) -> UserResponse:
    return await signup_service.signup(email=body.email, password=body.password)


@router.post(
    "/login",
    summary="로그인",
    description=f"이메일과 비밀번호가 맞으면 access token을 발급한다. {_ERRORS_DOC}",
    responses={
        200: {"content": {"application/json": {"example": TOKEN_RESPONSE_EXAMPLE}}},
        **LOGIN_ERROR_401,
    },
)
async def login(
    body: Annotated[LoginRequest, Body(openapi_examples=LOGIN_EXAMPLES)],
    auth_service: Annotated[AuthService, Depends(get_auth_service)],
) -> TokenResponse:
    return await auth_service.login(email=body.email, password=body.password)
