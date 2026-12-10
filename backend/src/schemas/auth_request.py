"""auth 라우터의 요청 모델과 `/docs` 요청 example."""

from typing import Any

from pydantic import BaseModel, Field

from src.models.user_models import Email, LoginEmail, LoginPassword, Password


class SignupRequest(BaseModel):
    """가입 요청. 형식 규칙은 `models/user_models.py`의 가입 입력 타입이 검증한다."""

    email: Email = Field(
        description="이메일. ASCII만, 최대 254자. 앞뒤 공백을 지우고 소문자로 저장한다"
    )
    password: Password = Field(description="비밀번호. 8~128자")


class LoginRequest(BaseModel):
    """로그인 요청. 가입 형식 규칙은 적용하지 않고 길이만 본다(규칙이 바뀌어도 기존 유저가 로그인할 수 있게)."""

    email: LoginEmail = Field(description="가입한 이메일. 대소문자를 무시한다. 1~254자")
    password: LoginPassword = Field(description="비밀번호. 1~128자")


SIGNUP_EXAMPLES: dict[str, Any] = {
    "signup": {
        "summary": "가입",
        "value": {"email": "alice@example.com", "password": "correct-horse-battery"},
    },
}

LOGIN_EXAMPLES: dict[str, Any] = {
    "login": {
        "summary": "로그인",
        "value": {"email": "alice@example.com", "password": "correct-horse-battery"},
    },
}
