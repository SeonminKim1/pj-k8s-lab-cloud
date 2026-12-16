from pathlib import Path

import pytest
from kubernetes.config import kube_config

from src.core.k8s import build_k8s_api_client, load_k8s_request_timeout

_KUBECONFIG = """apiVersion: v1
kind: Config
clusters:
- name: c
  cluster: {server: "https://127.0.0.1:6443"}
users:
- name: u
  user: {token: t}
contexts:
- name: x
  context: {cluster: c, user: u}
current-context: x
"""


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


# 클라이언트는 자동 재시도를 끈다(urllib3 기본값은 연결 실패를 3번 더 시도한다). 클러스터에는 붙지 않는다.
def test_client_without_retries(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    kubeconfig = tmp_path / "config"
    kubeconfig.write_text(_KUBECONFIG)
    monkeypatch.delenv("KUBERNETES_SERVICE_HOST", raising=False)
    # 기본 경로는 import 시점에 `KUBECONFIG`로 정해지므로 환경 변수가 아니라 상수를 바꾼다.
    monkeypatch.setattr(kube_config, "KUBE_CONFIG_DEFAULT_LOCATION", str(kubeconfig))
    api_client = build_k8s_api_client()
    try:
        assert api_client.configuration.retries == 0
        assert api_client.configuration.host == "https://127.0.0.1:6443"
    finally:
        api_client.close()
