"""가입·로그인 API."""

from typing import Annotated

from fastapi import APIRouter, Body, Depends, status

from src.core.dependencies import (
    check_ip_rate_limit,
    get_login_service,
    get_signup_service,
    get_trial_service,
)
from src.schemas.auth_request import (
    LOGIN_EXAMPLES,
    SIGNUP_EXAMPLES,
    LoginRequest,
    SignupRequest,
)
from src.schemas.auth_response import TOKEN_RESPONSE_EXAMPLE, TokenResponse
from src.schemas.error_response import ERROR_400, ERROR_429, ERROR_500, LOGIN_ERROR_401
from src.schemas.user_response import USER_RESPONSE_EXAMPLE, UserResponse
from src.services.auth_service import AuthService
from src.services.signup_service import SignupService
from src.services.trial_service import TrialService

# 에러 code 목록의 기준은 기능 문서의 에러 표다.
_ERRORS_DOC = (
    "에러 code: `docs/003-api-auth/spec.md`, "
    "`docs/045-api-auth-trial-and-rate-limit/spec.md`"
)
# 가입·로그인·체험 로그인은 클라이언트 IP로 시도를 센다(본문 검증보다 먼저).
_IP_LIMIT = [Depends(check_ip_rate_limit)]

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
        201: {"content": {"application/json": {"example": USER_RESPONSE_EXAMPLE}}},
        **ERROR_429,
    },
    dependencies=_IP_LIMIT,
)
async def signup(
    body: Annotated[SignupRequest, Body(openapi_examples=SIGNUP_EXAMPLES)],
    signup_service: Annotated[SignupService, Depends(get_signup_service)],
) -> UserResponse:
    return await signup_service.signup(email=body.email, password=body.password)


@router.post(
    "/login",
    summary="로그인",
    description=(
        "이메일과 비밀번호가 맞으면 access token을 발급한다. "
        f"IP별·이메일별 시도 제한이 있다. {_ERRORS_DOC}"
    ),
    responses={
        200: {"content": {"application/json": {"example": TOKEN_RESPONSE_EXAMPLE}}},
        **LOGIN_ERROR_401,
        **ERROR_429,
    },
    dependencies=_IP_LIMIT,
)
async def login(
    body: Annotated[LoginRequest, Body(openapi_examples=LOGIN_EXAMPLES)],
    auth_service: Annotated[AuthService, Depends(get_login_service)],
) -> TokenResponse:
    return await auth_service.login(email=body.email, password=body.password)


@router.post(
    "/trial",
    summary="체험 계정 로그인",
    description=(
        "공용 체험 계정의 access token을 발급한다(비밀번호 없음, 요청 본문 없음). "
        "체험 계정이 없으면 만든다. 체험 계정은 workspace를 1개만 가질 수 있다. "
        f"IP별 시도 제한이 있다. {_ERRORS_DOC}"
    ),
    responses={
        200: {"content": {"application/json": {"example": TOKEN_RESPONSE_EXAMPLE}}},
        **ERROR_429,
    },
    dependencies=_IP_LIMIT,
)
async def trial_login(
    trial_service: Annotated[TrialService, Depends(get_trial_service)],
) -> TokenResponse:
    return await trial_service.login()
