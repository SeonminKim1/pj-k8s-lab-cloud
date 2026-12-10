from enum import Enum


class ErrorEnum(Enum):
    """비즈니스 에러 종류별로 (코드, HTTP 상태 코드, 메시지)를 한 번에 정의한다."""

    INVALID_PARAMETER = ("invalid_parameter", 400, "요청 값이 유효하지 않습니다.")

    # job
    JOB_LIMIT_EXCEEDED = (
        "job_limit_exceeded",
        400,
        "job 개수 한도를 넘었습니다.",
    )
    JOB_NAME_DUPLICATED = (
        "job_name_duplicated",
        400,
        "같은 이름의 job이 이미 있습니다.",
    )
    # 요청 검증 에러의 `name` 필드 코드. 검증 표는 필드 이름 기준이라 다른 리소스의 `name`도 받는다.
    JOB_INVALID_NAME = (
        "job_invalid_name",
        400,
        (
            "job 이름은 1~30자이고, 영소문자로 시작해 영소문자나 숫자로 끝나야 하며,"
            " 영소문자·숫자·'-'만 쓸 수 있습니다."
        ),
    )
    # 없음·남의 것·삭제됨·잘못된 ID를 구분하지 않는다(존재 여부를 숨김).
    JOB_NOT_FOUND = ("job_not_found", 404, "job을 찾을 수 없습니다.")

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
