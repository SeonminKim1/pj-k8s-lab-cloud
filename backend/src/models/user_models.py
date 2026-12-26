"""user 도메인 모델: `users` 테이블의 행, 가입·로그인 입력 타입, 이메일 정규화."""

from typing import Annotated

from email_validator import validate_email
from pydantic import (
    AfterValidator,
    AwareDatetime,
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
)

from src.models.k8s_names import UserId

# 이메일 전체 최대 길이(RFC 5321). 로그인 입력 상한과 `users.email` 컬럼 길이에 쓴다.
EMAIL_MAX_LENGTH = 254
PASSWORD_MIN_LENGTH = 8
PASSWORD_MAX_LENGTH = 128

# 공용 체험 계정(`docs/045-api-auth-trial-and-rate-limit/spec.md` "체험 계정").
# 유저 ID는 랜덤 ID(`u` + 16진수 12자)와 겹치지 않는 고정값이고, operator가 이 이름으로 개수 한도를 정한다.
TRIAL_USER_ID = "trial"
# `.invalid`는 가입 형식 검증이 거절하는 예약 도메인이라 누구도 이 이메일로 가입할 수 없다.
TRIAL_EMAIL = "trial@k8slab.invalid"


def normalize_email(value: str) -> str:
    """이메일 정규화(앞뒤 공백 제거 + 전체 소문자). 가입·로그인이 함께 쓰는 유일한 정규화 함수다."""
    # 콘솔을 거치지 않고 API를 바로 호출해도 같은 값이 되도록 서버에서도 정리한다.
    return value.strip().lower()


def validate_utf8(value: str) -> str:
    """UTF-8로 인코딩할 수 없는 문자열(짝 없는 서로게이트, 예: JSON "\\ud800")이면 ValueError.

    이런 값은 argon2 해시와 DB 조회에서 UnicodeEncodeError를 내 500이 된다.
    입력 단계에서 거절해 형식 오류(400)로 만든다.
    """
    try:
        value.encode("utf-8")
    except UnicodeEncodeError:
        raise ValueError("문자열에 인코딩할 수 없는 문자가 있습니다.") from None
    return value


def validate_no_nul(value: str) -> str:
    """NUL 문자(`\\x00`)가 있으면 ValueError.

    PostgreSQL 문자열에는 NUL을 넣을 수 없어 조회 파라미터로 보내면 500이 된다.
    DB 조회에 쓰는 로그인 이메일에만 붙인다(가입 이메일은 email-validator가, 비밀번호는 DB에 넣지 않아 해당 없음).
    """
    if "\x00" in value:
        raise ValueError("문자열에 NUL 문자가 있습니다.")
    return value


def validate_email_address(value: str) -> str:
    """가입 이메일을 검증하고 정규화한 값을 돌려준다. 틀리면 ValueError."""
    # email-validator는 앞뒤 공백을 거절하므로 먼저 지운다(로그인과 같은 규칙).
    value = value.strip()
    # 도메인 실제 존재는 확인하지 않는다. strict=True는 로컬 부분 64자 제한을 위해 둔다.
    # 실패하면 EmailNotValidError(ValueError의 하위 클래스)가 그대로 올라간다.
    result = validate_email(
        value, check_deliverability=False, allow_smtputf8=False, strict=True
    )
    # allow_smtputf8=False는 로컬 부분만 막는다. IDN·전각 도메인과 punycode(`xn--`)는
    # normalized가 유니코드로 바뀌거나 표기가 달라 중복 검사를 피할 수 있으므로 거절한다.
    if not value.isascii() or not result.normalized.isascii():
        raise ValueError("이메일은 ASCII 문자만 쓸 수 있습니다.")
    return normalize_email(result.normalized)


# 가입 입력 타입. 형식 규칙은 이 모듈에만 둔다.
Email = Annotated[str, AfterValidator(validate_email_address)]
Password = Annotated[
    str,
    StringConstraints(min_length=PASSWORD_MIN_LENGTH, max_length=PASSWORD_MAX_LENGTH),
    AfterValidator(validate_utf8),
]

# 로그인 입력 타입. 형식 규칙이 바뀌어도 기존 유저가 로그인할 수 있게 길이만 본다.
# 형식은 보지 않지만 해시·DB 조회가 실패하지 않도록 두 필드 모두 UTF-8 인코딩 가능 여부를 보고,
# 이메일은 NUL 문자도 거절한다.
LoginEmail = Annotated[
    str,
    StringConstraints(min_length=1, max_length=EMAIL_MAX_LENGTH),
    AfterValidator(validate_utf8),
    AfterValidator(validate_no_nul),
]
LoginPassword = Annotated[
    str,
    StringConstraints(min_length=1, max_length=PASSWORD_MAX_LENGTH),
    AfterValidator(validate_utf8),
]


class User(BaseModel):
    """`users` 테이블의 행. 행 ↔ 모델 변환은 저장소에서만 한다."""

    # 깨진 행을 검증할 때 에러 메시지에 행 전체(해시 포함)가 찍히지 않게 한다.
    model_config = ConfigDict(hide_input_in_errors=True)

    id: UserId = Field(description="유저 ID(`u` + 소문자 16진수 12자). 서버가 만든다")
    # DB에서 읽을 때 email-validator를 다시 돌리지 않는다(규칙이 바뀌어도 읽을 수 있게).
    email: str = Field(
        max_length=EMAIL_MAX_LENGTH,
        description="정규화한(소문자) 이메일. 유저가 정한다",
    )
    password_hash: str = Field(
        repr=False, description="argon2id 해시(PHC 문자열). 서버가 만든다"
    )
    created_at: AwareDatetime = Field(description="가입 시각(UTC, 밀리초)")
