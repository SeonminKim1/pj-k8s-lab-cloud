"""auth 라우터의 응답 모델과 `/docs` 응답 example."""

from typing import Any, Literal

from pydantic import BaseModel, Field


class TokenResponse(BaseModel):
    """로그인 응답. `access_token`을 `Authorization: Bearer <토큰>`으로 보낸다."""

    access_token: str = Field(description="access token(JWT, HS256)")
    token_type: Literal["bearer"] = Field(
        default="bearer", description="토큰 종류. 항상 `bearer`"
    )
    expires_in: int = Field(
        description="발급 시각부터 만료까지의 초. 받은 시점의 실제 남은 시간은 1초 안쪽만큼 짧다"
    )


TOKEN_RESPONSE_EXAMPLE: dict[str, Any] = {
    "access_token": (
        "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9."
        "eyJzdWIiOiJ1M2Y5YzJhMWI3ZDBlIiwiaWF0IjoxNzk2ODY1MjAwLCJleHAiOjE3OTY4Njg4MDB9."
        "c2lnbmF0dXJl"
    ),
    "token_type": "bearer",
    "expires_in": 3600,
}
