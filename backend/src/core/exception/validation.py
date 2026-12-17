"""요청 검증 에러(FastAPI 422)를 필드별 `ErrorEnum` 하나로 바꾸는 규칙.

새 필드에 전용 코드가 필요하면 `VALIDATION_FIELD_ERRORS`에 추가한다.
이 표는 엔드포인트와 상관없이 body 최상위 필드 이름으로만 찾는다. 다른 의미의 필드에
`email`·`password`·`name` 같은 이름을 쓰지 않는다(예: 노트북 토큰은 `password`가 아니라 `notebook_token`).
"""

from collections.abc import Mapping, Sequence
from typing import Any

from src.core.exception.my_exception import ErrorEnum

# body 필드 이름 → 에러 항목. 표에 없는 필드는 INVALID_PARAMETER.
VALIDATION_FIELD_ERRORS: Mapping[str, ErrorEnum] = {
    "email": ErrorEnum.USER_INVALID_EMAIL,
    "password": ErrorEnum.USER_INVALID_PASSWORD,
    "name": ErrorEnum.WORKSPACE_INVALID_NAME,
}


def error_for_validation(errors: Sequence[Mapping[str, Any]]) -> ErrorEnum:
    """첫 번째 에러의 위치(`loc`)로 에러 항목을 고른다.

    `loc`만 읽는다. 에러에 담긴 입력값(`input`, 비밀번호 원문일 수 있음)은 다루지 않는다.
    """
    if not errors:
        return ErrorEnum.INVALID_PARAMETER
    loc = errors[0].get("loc", ())
    # ("body", "email"), ("body", "email", ...) 형태만 필드 에러로 본다.
    # ("body",)는 body 없음·객체 아님·JSON 깨짐, ("body", 1)도 JSON 깨짐(위치 번호)이다.
    if len(loc) >= 2 and loc[0] == "body" and isinstance(loc[1], str):
        return VALIDATION_FIELD_ERRORS.get(loc[1], ErrorEnum.INVALID_PARAMETER)
    return ErrorEnum.INVALID_PARAMETER
