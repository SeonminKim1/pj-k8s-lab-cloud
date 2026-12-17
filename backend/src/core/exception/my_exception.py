from enum import Enum

from src.models.k8s_names import WORKSPACE_NAME_RULE


class ErrorEnum(Enum):
    """비즈니스 에러 종류별로 (코드, HTTP 상태 코드, 메시지)를 한 번에 정의한다."""

    INVALID_PARAMETER = ("invalid_parameter", 400, "요청 값이 유효하지 않습니다.")

    # workspace
    # 요청 검증 에러의 `name` 필드 코드. 검증 표는 필드 이름 기준이라 다른 리소스의 `name`도 받는다.
    WORKSPACE_INVALID_NAME = (
        "workspace_invalid_name",
        400,
        WORKSPACE_NAME_RULE,
    )
    # 없음·남의 것·정리 중·잘못된 이름을 구분하지 않는다(존재 여부를 숨김).
    WORKSPACE_NOT_FOUND = (
        "workspace_not_found",
        404,
        "workspace를 찾을 수 없습니다.",
    )

    # user
    USER_EMAIL_DUPLICATED = (
        "user_email_duplicated",
        400,
        "이미 가입된 이메일입니다.",
    )
    # 없는 이메일과 틀린 비밀번호를 구분하지 않는다(로그인에서 가입 여부를 숨김).
    USER_INVALID_CREDENTIALS = (
        "user_invalid_credentials",
        401,
        "이메일 또는 비밀번호가 올바르지 않습니다.",
    )

    # 요청 검증 에러(422 → 400)의 필드별 코드. 비밀번호 메시지에 길이를 쓰지 않는 것은
    # 가입(8~128자)과 로그인(1~128자)이 함께 쓰기 때문이다.
    USER_INVALID_EMAIL = (
        "user_invalid_email",
        400,
        "이메일 형식이 올바르지 않습니다.",
    )
    USER_INVALID_PASSWORD = (
        "user_invalid_password",
        400,
        "비밀번호 형식이 올바르지 않습니다.",
    )

    # auth
    # 헤더 없음·형식 오류·서명 불일치·만료·없는 유저를 구분하지 않는다.
    AUTH_INVALID_TOKEN = (
        "auth_invalid_token",
        401,
        "인증 토큰이 없거나 올바르지 않습니다.",
    )

    def __init__(self, code: str, status_code: int, message: str) -> None:
        self.code = code
        self.status_code = status_code
        self.message = message


class MyApiError(Exception):
    """services에서 발생시키는 모든 비즈니스 에러는 이 예외로 감싸서 던진다."""

    def __init__(self, error_enum: ErrorEnum) -> None:
        self.error_enum = error_enum
        super().__init__(error_enum.message)
