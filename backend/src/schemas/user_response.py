"""유저 응답 모델과 `/docs` 응답 example. 가입과 내 정보 조회가 함께 쓴다."""

from typing import Any

from pydantic import BaseModel, Field

from src.models.user_models import User
from src.schemas.common_response import ResponseDatetime


class UserResponse(BaseModel):
    """유저 정보. 비밀번호 해시는 담지 않는다."""

    id: str = Field(
        description="유저 ID(`u` + 소문자 16진수 12자, 공용 체험 계정은 고정 `trial`). 서버가 만든다"
    )
    email: str = Field(description="정규화한(소문자) 이메일")
    created_at: ResponseDatetime = Field(description="가입 시각(UTC, 밀리초)")

    @classmethod
    def from_user(cls, user: User) -> "UserResponse":
        """`User`에서 공개할 필드만 골라 옮긴다(`password_hash`는 옮기지 않는다)."""
        return cls(id=user.id, email=user.email, created_at=user.created_at)


USER_RESPONSE_EXAMPLE: dict[str, Any] = {
    "id": "u3f9c2a1b7d0e",
    "email": "alice@example.com",
    "created_at": "2026-12-10T09:30:00.123Z",
}
