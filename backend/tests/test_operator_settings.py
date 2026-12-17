import pytest

from src.core.operator_settings import OperatorSettings, load_operator_settings

_ENV_NAMES = [
    "TENANT_QUOTA_CPU",
    "TENANT_QUOTA_MEMORY",
    "TENANT_QUOTA_STORAGE",
    "TENANT_QUOTA_PVC",
    "INGRESS_NAMESPACE",
    "INGRESS_POD_LABEL",
    "OPERATOR_RECONCILE_INTERVAL_S",
    "OPERATOR_RETRY_S",
    "K8S_REQUEST_TIMEOUT_S",
    "WORKSPACE_UNSCHEDULABLE_TIMEOUT_S",
]


@pytest.fixture(autouse=True)
def _clean_env(monkeypatch: pytest.MonkeyPatch) -> None:
    """개발자 셸의 값이 기본값 테스트에 섞이지 않게 지운다."""
    for name in _ENV_NAMES:
        monkeypatch.delenv(name, raising=False)


# 환경 변수가 없으면 SPEC "설정"의 기본값이다.
def test_defaults() -> None:
    assert load_operator_settings() == OperatorSettings(
        quota_cpu="2",
        quota_memory="4Gi",
        quota_storage="100Gi",
        quota_pvc=10,
        ingress_namespace="kube-system",
        ingress_pod_label=("app.kubernetes.io/name", "traefik"),
        reconcile_interval_s=60.0,
        retry_s=2.0,
        request_timeout_s=5.0,
        unschedulable_timeout_s=300.0,
    )


# 환경 변수를 주면 그 값을 쓴다. 수량은 원래 표기 그대로 둔다.
def test_env_overrides(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("TENANT_QUOTA_CPU", "1500m")
    monkeypatch.setenv("TENANT_QUOTA_MEMORY", "3G")
    monkeypatch.setenv("TENANT_QUOTA_STORAGE", "50Gi")
    monkeypatch.setenv("TENANT_QUOTA_PVC", "3")
    monkeypatch.setenv("INGRESS_NAMESPACE", "ingress-nginx")
    monkeypatch.setenv("INGRESS_POD_LABEL", "app=ingress")
    monkeypatch.setenv("OPERATOR_RECONCILE_INTERVAL_S", "2")
    monkeypatch.setenv("OPERATOR_RETRY_S", "0.5")
    monkeypatch.setenv("K8S_REQUEST_TIMEOUT_S", "1.5")
    monkeypatch.setenv("WORKSPACE_UNSCHEDULABLE_TIMEOUT_S", "30")
    settings = load_operator_settings()
    assert settings.quota_cpu == "1500m"
    assert settings.quota_memory == "3G"
    assert settings.quota_storage == "50Gi"
    assert settings.quota_pvc == 3
    assert settings.ingress_namespace == "ingress-nginx"
    assert settings.ingress_pod_label == ("app", "ingress")
    assert settings.reconcile_interval_s == 2.0
    assert settings.retry_s == 0.5
    assert settings.request_timeout_s == 1.5
    assert settings.unschedulable_timeout_s == 30.0


# 라벨 값은 빈 문자열도 된다(쿠버네티스 라벨 규칙).
def test_label_with_empty_value(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("INGRESS_POD_LABEL", "ingress=")
    assert load_operator_settings().ingress_pod_label == ("ingress", "")


# 잘못된 값이면 RuntimeError로 operator가 시작하지 않는다. 메시지에 변수 이름이 들어간다.
@pytest.mark.parametrize(
    ("name", "value"),
    [
        ("TENANT_QUOTA_CPU", "two"),
        ("TENANT_QUOTA_CPU", "0"),
        ("TENANT_QUOTA_CPU", "-1"),
        ("TENANT_QUOTA_MEMORY", "4GB"),
        ("TENANT_QUOTA_STORAGE", ""),
        ("TENANT_QUOTA_CPU", "NaN"),
        ("TENANT_QUOTA_CPU", "inf"),
        ("TENANT_QUOTA_CPU", " 2"),
        ("TENANT_QUOTA_CPU", "1_000"),
        ("TENANT_QUOTA_CPU", "٣"),
        ("TENANT_QUOTA_MEMORY", "Gi"),
        ("TENANT_QUOTA_PVC", "0"),
        ("TENANT_QUOTA_PVC", "1.5"),
        ("TENANT_QUOTA_PVC", " 3"),
        ("TENANT_QUOTA_PVC", "٣"),
        ("INGRESS_NAMESPACE", "Kube-System"),
        ("INGRESS_NAMESPACE", ""),
        ("INGRESS_POD_LABEL", "traefik"),
        ("INGRESS_POD_LABEL", "=traefik"),
        ("INGRESS_POD_LABEL", "app name=traefik"),
        ("INGRESS_POD_LABEL", "app=trae fik"),
        ("INGRESS_POD_LABEL", "a=b,c=d"),
        ("OPERATOR_RECONCILE_INTERVAL_S", "0"),
        ("OPERATOR_RECONCILE_INTERVAL_S", "nan"),
        ("OPERATOR_RETRY_S", "-1"),
        ("OPERATOR_RETRY_S", "inf"),
        ("OPERATOR_RETRY_S", "soon"),
        ("K8S_REQUEST_TIMEOUT_S", "0"),
        ("WORKSPACE_UNSCHEDULABLE_TIMEOUT_S", "0"),
        ("WORKSPACE_UNSCHEDULABLE_TIMEOUT_S", "inf"),
    ],
)
def test_invalid_values(monkeypatch: pytest.MonkeyPatch, name: str, value: str) -> None:
    monkeypatch.setenv(name, value)
    with pytest.raises(RuntimeError, match=name):
        load_operator_settings()
