from datetime import UTC, datetime

import pytest
from pydantic import TypeAdapter, ValidationError

from src.models.user_models import (
    Email,
    LoginEmail,
    LoginPassword,
    Password,
    User,
    normalize_email,
)

_EMAIL = TypeAdapter(Email)
_PASSWORD = TypeAdapter(Password)
_LOGIN_EMAIL = TypeAdapter(LoginEmail)
_LOGIN_PASSWORD = TypeAdapter(LoginPassword)
_NOW = datetime(2026, 12, 10, 0, 0, 0, tzinfo=UTC)
_HASH = "$argon2id$v=19$m=65536,t=3,p=4$c2FsdA$aGFzaA"


# 가입 이메일은 전체를 소문자로 정규화한다.
def test_email_lowercased() -> None:
    assert _EMAIL.validate_python("Alice@Example.COM") == "alice@example.com"


# 앞뒤 공백은 지운다. 콘솔을 거치지 않은 API 호출도 같은 값이 된다.
def test_email_strips_whitespace() -> None:
    assert _EMAIL.validate_python("  Alice@Example.COM\t") == "alice@example.com"


# 로그인 정규화도 공백을 지우고 소문자로 바꿔 가입 값과 일치한다.
def test_normalize_email_strips_and_lowercases() -> None:
    assert normalize_email(" Alice@Example.COM ") == "alice@example.com"


# 전체 254자는 통과한다(로컬 64자 + 도메인 189자).
def test_email_max_length_ok() -> None:
    domain = ".".join(["a" * 63, "b" * 63, "c" * 57]) + ".com"
    email = "x" * 64 + "@" + domain
    assert len(email) == 254
    assert _EMAIL.validate_python(email) == email


@pytest.mark.parametrize(
    "value",
    [
        "",
        "not-an-email",
        "Name <a@example.com>",  # 표시 이름 형식
        "ü@example.com",  # 비ASCII 로컬 부분
        "a@bücher.de",  # IDN 도메인
        "a@xn--bcher-kva.de",  # punycode 도메인(normalized가 유니코드로 바뀜)
        "a@ＥＸＡＭＰＬＥ.com",  # 전각 도메인
        "a@localhost",  # 특수 용도 도메인
        "x" * 65 + "@example.com",  # 로컬 부분 65자
        "x" * 64 + "@" + ".".join(["a" * 63, "b" * 63, "c" * 58]) + ".com",  # 255자
    ],
)
def test_email_rejected(value: str) -> None:
    with pytest.raises(ValidationError):
        _EMAIL.validate_python(value)


# 비밀번호 길이 경계: 8·128자 통과, 7·129자 거절. 길이는 문자 수 기준이다.
@pytest.mark.parametrize("length", [8, 128])
def test_password_length_ok(length: int) -> None:
    assert _PASSWORD.validate_python("가" * length) == "가" * length


@pytest.mark.parametrize("length", [7, 129])
def test_password_length_rejected(length: int) -> None:
    with pytest.raises(ValidationError):
        _PASSWORD.validate_python("p" * length)


# 로그인 입력은 길이만 본다: 형식이 틀린 이메일, 짧은 비밀번호도 받는다.
def test_login_types_check_length_only() -> None:
    assert _LOGIN_EMAIL.validate_python("Not An Email") == "Not An Email"
    assert _LOGIN_PASSWORD.validate_python("p") == "p"


@pytest.mark.parametrize(
    ("adapter", "value"),
    [
        (_LOGIN_EMAIL, ""),
        (_LOGIN_EMAIL, "x" * 255),
        (_LOGIN_PASSWORD, ""),
        (_LOGIN_PASSWORD, "p" * 129),
    ],
)
def test_login_types_length_rejected(adapter: TypeAdapter, value: str) -> None:
    with pytest.raises(ValidationError):
        adapter.validate_python(value)


# 짝 없는 서로게이트(JSON "\\ud800")는 해시·DB 조회에서 500이 나므로 입력 단계에서 거절한다.
@pytest.mark.parametrize(
    ("adapter", "value"),
    [
        (_PASSWORD, "abc\ud800defgh"),
        (_LOGIN_PASSWORD, "abc\ud800"),
        (_LOGIN_EMAIL, "a\ud800@example.com"),
        (_EMAIL, "a\ud800@example.com"),
    ],
)
def test_lone_surrogate_rejected(adapter: TypeAdapter, value: str) -> None:
    with pytest.raises(ValidationError):
        adapter.validate_python(value)


# NUL 문자가 든 로그인 이메일은 PostgreSQL 조회에서 500이 나므로 입력 단계에서 거절한다.
# 가입 이메일은 email-validator가 거절한다. 로그인 비밀번호는 DB에 넣지 않으므로 받는다.
@pytest.mark.parametrize("value", ["a\x00@example.com", "\x00", "a@example.com\x00"])
def test_nul_rejected_in_emails(value: str) -> None:
    with pytest.raises(ValidationError):
        _LOGIN_EMAIL.validate_python(value)
    with pytest.raises(ValidationError):
        _EMAIL.validate_python(value)


def test_nul_allowed_in_login_password() -> None:
    assert _LOGIN_PASSWORD.validate_python("abc\x00def") == "abc\x00def"


# 정상 값으로 유저 모델을 만들 수 있다.
def test_user_valid() -> None:
    user = User(
        id="u0123456789ab", email="a@example.com", password_hash=_HASH, created_at=_NOW
    )
    assert user.id == "u0123456789ab"


# 유저 ID 형식 규칙(k8s_names)을 따른다.
def test_user_invalid_id() -> None:
    with pytest.raises(ValidationError):
        User(id="U-BAD", email="a@example.com", password_hash=_HASH, created_at=_NOW)


# repr에도, 검증 에러 메시지에도 해시가 나오지 않는다.
def test_user_hides_password_hash() -> None:
    user = User(
        id="u0123456789ab", email="a@example.com", password_hash=_HASH, created_at=_NOW
    )
    assert _HASH not in repr(user)
    with pytest.raises(ValidationError) as error:
        User.model_validate({"id": "u0123456789ab", "password_hash": _HASH})
    assert _HASH not in str(error.value)
