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
    # 없음·남의 것·삭제됨·잘못된 ID를 구분하지 않는다(존재 여부를 숨김).
    JOB_NOT_FOUND = ("job_not_found", 404, "job을 찾을 수 없습니다.")

    def __init__(self, code: str, status_code: int, message: str) -> None:
        self.code = code
        self.status_code = status_code
        self.message = message


class MyApiError(Exception):
    """services에서 발생시키는 모든 비즈니스 에러는 이 예외로 감싸서 던진다."""

    def __init__(self, error_enum: ErrorEnum) -> None:
        self.error_enum = error_enum
        super().__init__(error_enum.message)
