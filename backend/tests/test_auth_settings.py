import pytest

from src.core.auth_settings import load_auth_settings
from tests.conftest import TEST_JWT_SECRET_KEY


# 키만 있으면 기본 만료는 60분이다.
def test_defaults() -> None:
    settings = load_auth_settings()
    assert settings.secret_key == TEST_JWT_SECRET_KEY
    assert settings.expire_minutes == 60


# 32바이트 키와 지정한 만료 시간을 받는다.
def test_min_key_and_custom_expire(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("JWT_SECRET_KEY", "k" * 32)
    monkeypatch.setenv("JWT_EXPIRE_MINUTES", "15")
    assert load_auth_settings().expire_minutes == 15


# 키가 없으면 시작하지 않는다.
def test_missing_key(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("JWT_SECRET_KEY")
    with pytest.raises(RuntimeError, match="JWT_SECRET_KEY"):
        load_auth_settings()


# 31바이트 키는 거절하고, 메시지에 키 값이 없다.
def test_short_key(monkeypatch: pytest.MonkeyPatch) -> None:
    short_key = "s" * 31
    monkeypatch.setenv("JWT_SECRET_KEY", short_key)
    with pytest.raises(RuntimeError) as exc_info:
        load_auth_settings()
    assert short_key not in str(exc_info.value)


# 바이트 수로 센다. 한글 11자(33바이트)는 통과한다.
def test_key_length_in_bytes(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("JWT_SECRET_KEY", "가" * 11)
    assert load_auth_settings().secret_key == "가" * 11


# 상한 1440분(하루)까지 받는다.
def test_max_expire(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("JWT_EXPIRE_MINUTES", "1440")
    assert load_auth_settings().expire_minutes == 1440


# 만료 시간이 1~1440의 ASCII 숫자가 아니면 시작하지 않는다.
@pytest.mark.parametrize(
    "value", ["0", "-5", "abc", "1.5", "", " 60 ", "+5", "1_0", "１０", "1441"]
)
def test_invalid_expire(monkeypatch: pytest.MonkeyPatch, value: str) -> None:
    monkeypatch.setenv("JWT_EXPIRE_MINUTES", value)
    with pytest.raises(RuntimeError, match="JWT_EXPIRE_MINUTES"):
        load_auth_settings()


# repr에 키가 나오지 않는다.
def test_repr_hides_key() -> None:
    assert TEST_JWT_SECRET_KEY not in repr(load_auth_settings())
