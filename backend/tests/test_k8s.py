import pytest

from src.core.k8s import load_k8s_request_timeout


# 기본값은 5초다.
def test_timeout_default(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("K8S_REQUEST_TIMEOUT_S", raising=False)
    assert load_k8s_request_timeout() == 5.0


# 양수(소수 포함)를 받는다.
def test_timeout_custom(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("K8S_REQUEST_TIMEOUT_S", "2.5")
    assert load_k8s_request_timeout() == 2.5


# 0·음수·숫자 아님·무한대·NaN은 기동 실패.
@pytest.mark.parametrize("value", ["0", "-1", "abc", "", "inf", "nan"])
def test_timeout_invalid(monkeypatch: pytest.MonkeyPatch, value: str) -> None:
    monkeypatch.setenv("K8S_REQUEST_TIMEOUT_S", value)
    with pytest.raises(RuntimeError):
        load_k8s_request_timeout()
