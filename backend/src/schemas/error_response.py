"""에러 응답 모델과 상태 코드별 `/docs` 응답 문서.

라우터는 모든 엔드포인트가 돌려주는 것은 `APIRouter(responses=...)`에, 일부만 돌려주는 것은
엔드포인트의 `responses`에 붙인다. 엔드포인트별 code 목록의 기준은 기능 문서의 에러 표다.
"""

from typing import Any

from pydantic import BaseModel, Field

from src.core.exception.my_exception import ErrorEnum


class ErrorResponse(BaseModel):
    """모든 에러 응답의 본문."""

    code: str = Field(description="에러 종류. 클라이언트는 이 값으로 분기한다")
    message: str = Field(
        description="사람이 읽는 설명. 바뀔 수 있으므로 분기에 쓰지 않는다"
    )


# 전역 500 핸들러와 문서가 함께 쓰는 본문.
UNKNOWN_ERROR_BODY: dict[str, str] = {
    "code": "unknown_error",
    "message": "알 수 없는 오류가 발생했습니다.",
}


def _error_doc(description: str, example: dict[str, str]) -> dict[str, Any]:
    """상태 코드 하나의 응답 문서(모양 + 대표 example 하나)."""
    return {
        "model": ErrorResponse,
        "description": description,
        "content": {"application/json": {"example": example}},
    }


def _enum_body(error: ErrorEnum) -> dict[str, str]:
    """`ErrorEnum` 항목의 응답 본문."""
    return {"code": error.code, "message": error.message}


ERROR_400: dict[int | str, dict[str, Any]] = {
    400: _error_doc(
        "잘못된 요청·규칙 위반·중복", _enum_body(ErrorEnum.USER_INVALID_EMAIL)
    )
}
ERROR_401: dict[int | str, dict[str, Any]] = {
    401: _error_doc(
        "인증 실패(토큰 없음·잘못됨·만료, 없는 유저)",
        _enum_body(ErrorEnum.AUTH_INVALID_TOKEN),
    )
}
# 로그인 실패 401. 로그인은 토큰 에러가 아니라 자격 증명 에러를 돌려주므로 example이 다르다.
LOGIN_ERROR_401: dict[int | str, dict[str, Any]] = {
    401: _error_doc(
        "이메일 또는 비밀번호가 틀림(없는 이메일과 구분하지 않음)",
        _enum_body(ErrorEnum.USER_INVALID_CREDENTIALS),
    )
}
# 준비 중 400만 내는 엔드포인트(쿼터 조회). 다른 400 example(이메일 형식)이 보이지 않게 따로 둔다.
TENANT_NOT_READY_400: dict[int | str, dict[str, Any]] = {
    400: _error_doc(
        "계정 준비 중(Tenant·Quota가 아직 준비되지 않음)",
        _enum_body(ErrorEnum.TENANT_NOT_READY),
    )
}
# 지금은 workspace만 404를 내므로 example을 workspace로 둔다. 다른 리소스가 404를 내면 example을 나눈다.
ERROR_404: dict[int | str, dict[str, Any]] = {
    404: _error_doc(
        "없음·남의 것·정리 중·잘못된 이름(구분하지 않음)",
        _enum_body(ErrorEnum.WORKSPACE_NOT_FOUND),
    )
}
ERROR_500: dict[int | str, dict[str, Any]] = {
    500: _error_doc("서버 내부 오류", UNKNOWN_ERROR_BODY)
}

# 시도 제한 초과 429. `Retry-After`(초)를 함께 보낸다.
ERROR_429: dict[int | str, dict[str, Any]] = {
    429: {
        **_error_doc(
            "시도 제한 초과(가입·로그인·체험 로그인)",
            _enum_body(ErrorEnum.AUTH_RATE_LIMITED),
        ),
        "headers": {
            "Retry-After": {
                "description": "다시 시도할 수 있을 때까지의 초",
                "schema": {"type": "integer", "minimum": 1},
            }
        },
    }
}
