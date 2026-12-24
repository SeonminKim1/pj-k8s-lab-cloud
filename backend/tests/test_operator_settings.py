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
    "WORKSPACE_HOST_DOMAIN",
    "WORKSPACE_URL_SCHEME",
    "WORKSPACE_URL_PORT",
    "OPERATOR_USAGE_SWEEP_INTERVAL_S",
    "OPERATOR_BILLING_INTERVAL_S",
    "OPERATOR_IDLE_TIMEOUT_S",
    "OPERATOR_NOTEBOOK_ENDPOINT",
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
        workspace_host_domain="127.0.0.1.sslip.io",
        workspace_url_scheme="http",
        workspace_url_port=8080,
        usage_sweep_interval_s=300.0,
        billing_interval_s=300.0,
        idle_timeout_s=1800.0,
        notebook_endpoint=None,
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
    monkeypatch.setenv("WORKSPACE_HOST_DOMAIN", "lab.example.com")
    monkeypatch.setenv("WORKSPACE_URL_SCHEME", "https")
    monkeypatch.setenv("WORKSPACE_URL_PORT", "443")
    monkeypatch.setenv("OPERATOR_USAGE_SWEEP_INTERVAL_S", "4")
    monkeypatch.setenv("OPERATOR_BILLING_INTERVAL_S", "30")
    monkeypatch.setenv("OPERATOR_IDLE_TIMEOUT_S", "20")
    monkeypatch.setenv("OPERATOR_NOTEBOOK_ENDPOINT", "http://127.0.0.1:8080")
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
    assert settings.workspace_host_domain == "lab.example.com"
    assert settings.workspace_url_scheme == "https"
    assert settings.workspace_url_port == 443
    assert settings.usage_sweep_interval_s == 4.0
    assert settings.billing_interval_s == 30.0
    assert settings.idle_timeout_s == 20.0
    assert settings.notebook_endpoint == "http://127.0.0.1:8080"


# 포트를 비우면 scheme의 기본 포트(URL에 포트를 넣지 않는다)다.
def test_empty_url_port(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("WORKSPACE_URL_PORT", "")
    assert load_operator_settings().workspace_url_port is None


# 도메인은 200자까지 받는다(호스트 전체가 DNS 한도 253자 안).
def test_host_domain_max_length(monkeypatch: pytest.MonkeyPatch) -> None:
    domain = ".".join(["a" * 49] * 4)  # 49*4 + 3 = 199자
    monkeypatch.setenv("WORKSPACE_HOST_DOMAIN", domain + "b")
    assert load_operator_settings().workspace_host_domain == domain + "b"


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
        ("WORKSPACE_HOST_DOMAIN", ""),
        ("WORKSPACE_HOST_DOMAIN", "Lab.example.com"),
        ("WORKSPACE_HOST_DOMAIN", "lab..example.com"),
        ("WORKSPACE_HOST_DOMAIN", ".example.com"),
        ("WORKSPACE_HOST_DOMAIN", "-lab.example.com"),
        ("WORKSPACE_HOST_DOMAIN", "lab.example.com:8080"),
        ("WORKSPACE_HOST_DOMAIN", "lab_x.example.com"),
        ("WORKSPACE_HOST_DOMAIN", "a" * 64 + ".com"),
        ("WORKSPACE_HOST_DOMAIN", ".".join(["a" * 50] * 4) + "a"),
        ("WORKSPACE_URL_SCHEME", "HTTP"),
        ("WORKSPACE_URL_SCHEME", "ftp"),
        ("WORKSPACE_URL_SCHEME", ""),
        ("WORKSPACE_URL_PORT", "0"),
        ("WORKSPACE_URL_PORT", "65536"),
        ("WORKSPACE_URL_PORT", " 80"),
        ("WORKSPACE_URL_PORT", "٨٠"),
        ("WORKSPACE_URL_PORT", "80.0"),
        ("OPERATOR_USAGE_SWEEP_INTERVAL_S", "0"),
        ("OPERATOR_USAGE_SWEEP_INTERVAL_S", "nan"),
        ("OPERATOR_BILLING_INTERVAL_S", "0"),
        ("OPERATOR_BILLING_INTERVAL_S", "-5"),
        ("OPERATOR_BILLING_INTERVAL_S", "inf"),
        ("OPERATOR_IDLE_TIMEOUT_S", "0"),
        ("OPERATOR_IDLE_TIMEOUT_S", "nan"),
        # 1년을 넘으면 거절한다(아주 큰 값은 반영 중 `timedelta`가 넘친다).
        ("OPERATOR_IDLE_TIMEOUT_S", "31536001"),
        ("OPERATOR_IDLE_TIMEOUT_S", "1e15"),
        ("WORKSPACE_UNSCHEDULABLE_TIMEOUT_S", "1e15"),
        ("OPERATOR_NOTEBOOK_ENDPOINT", "127.0.0.1:8080"),
        ("OPERATOR_NOTEBOOK_ENDPOINT", "ftp://nb.example.com"),
        ("OPERATOR_NOTEBOOK_ENDPOINT", "http://"),
        ("OPERATOR_NOTEBOOK_ENDPOINT", "http://nb.example.com/api"),
        ("OPERATOR_NOTEBOOK_ENDPOINT", "http://nb.example.com/"),
        ("OPERATOR_NOTEBOOK_ENDPOINT", "http://nb.example.com?x=1"),
        ("OPERATOR_NOTEBOOK_ENDPOINT", "http://nb.example.com#x"),
        ("OPERATOR_NOTEBOOK_ENDPOINT", "http://user:pw@nb.example.com"),
        ("OPERATOR_NOTEBOOK_ENDPOINT", "http://nb.example.com:99999"),
        ("OPERATOR_NOTEBOOK_ENDPOINT", " http://nb.example.com"),
    ],
)
def test_invalid_values(monkeypatch: pytest.MonkeyPatch, name: str, value: str) -> None:
    monkeypatch.setenv(name, value)
    with pytest.raises(RuntimeError, match=name):
        load_operator_settings()


# 훑기 주기는 반영 주기의 2배 이상이어야 한다(반영 중인 구간을 고아로 닫지 않게). 딱 2배는 받는다.
def test_usage_sweep_interval_must_cover_two_reconciles(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("OPERATOR_RECONCILE_INTERVAL_S", "60")
    monkeypatch.setenv("OPERATOR_USAGE_SWEEP_INTERVAL_S", "120")
    assert load_operator_settings().usage_sweep_interval_s == 120.0
    monkeypatch.setenv("OPERATOR_USAGE_SWEEP_INTERVAL_S", "119.9")
    with pytest.raises(RuntimeError, match="OPERATOR_USAGE_SWEEP_INTERVAL_S"):
        load_operator_settings()


# 노트북 주소는 scheme과 호스트(포트 선택)만 받는다. 빈 값은 클러스터 안 Service 주소다(SPEC "노트북 주소").
@pytest.mark.parametrize(
    ("value", "expected"),
    [
        ("", None),
        ("http://127.0.0.1:8080", "http://127.0.0.1:8080"),
        ("https://nb.example.com", "https://nb.example.com"),
    ],
)
def test_notebook_endpoint(
    monkeypatch: pytest.MonkeyPatch, value: str, expected: str | None
) -> None:
    monkeypatch.setenv("OPERATOR_NOTEBOOK_ENDPOINT", value)
    assert load_operator_settings().notebook_endpoint == expected


# 초 설정의 상한은 1년(경계값은 받는다).
def test_seconds_upper_bound(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("OPERATOR_IDLE_TIMEOUT_S", "31536000")
    assert load_operator_settings().idle_timeout_s == 31536000
