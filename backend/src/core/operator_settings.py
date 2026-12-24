"""operator 설정(환경 변수). 시작 때 한 번 읽고, 틀리면 RuntimeError로 operator가 시작하지 않는다.

값의 의미와 기본값은 `docs/009-component-operator-tenant/spec.md`, `docs/011-component-operator-workspace/spec.md`,
`docs/013-domain-workspace-notebook/spec.md`, `docs/016-component-metering/spec.md`,
`docs/017-component-billing-daily/spec.md`, `docs/034-component-idle-stop/spec.md`의 "설정"이 기준이다.
"""

import math
import os
import re
from dataclasses import dataclass
from urllib.parse import urlsplit

from kubernetes.utils import parse_quantity

from src.core.k8s import load_k8s_request_timeout
from src.models.k8s_names import (
    is_dns_name,
    is_label_key,
    is_label_value,
    is_namespace_name,
)

DEFAULT_QUOTA_CPU = "2"
DEFAULT_QUOTA_MEMORY = "4Gi"
DEFAULT_QUOTA_STORAGE = "100Gi"
DEFAULT_QUOTA_PVC = "10"
DEFAULT_INGRESS_NAMESPACE = "kube-system"
DEFAULT_INGRESS_POD_LABEL = "app.kubernetes.io/name=traefik"
DEFAULT_RECONCILE_INTERVAL_S = "60"
DEFAULT_RETRY_S = "2"
DEFAULT_UNSCHEDULABLE_TIMEOUT_S = "300"
DEFAULT_USAGE_SWEEP_INTERVAL_S = "300"
DEFAULT_BILLING_INTERVAL_S = "300"
DEFAULT_IDLE_TIMEOUT_S = "1800"
# 훑기 주기는 반영 주기의 이 배수 이상이어야 한다. 반영 중인 workspace의 구간은 마지막 확인 시각이
# 반영 주기마다 오르므로, 훑기의 "오래됨" 기준(= 훑기 주기)이 이보다 길면 반영 중인 구간을 닫지 않는다.
USAGE_SWEEP_MIN_RECONCILE_MULTIPLE = 2
# 접속 URL 기본값은 로컬 k3d(로드밸런서 8080 → Traefik 80)다.
DEFAULT_WORKSPACE_HOST_DOMAIN = "127.0.0.1.sslip.io"
DEFAULT_WORKSPACE_URL_SCHEME = "http"
DEFAULT_WORKSPACE_URL_PORT = "8080"
# 호스트 = `w` + 16자 + `.` + 도메인. 도메인 200자면 호스트 218자로 DNS 한도(253자) 안이다.
WORKSPACE_HOST_DOMAIN_MAX_LENGTH = 200
_URL_SCHEMES = ("http", "https")
_PORT_MAX = 65535

# 쿠버네티스 수량 문법(부호, ASCII 숫자, 접미사 하나). `parse_quantity`는 공백·`_`·`inf`·유니코드 숫자도
# 받아, 그대로 매니페스트에 넣으면 API 서버가 거절하므로 문법을 먼저 맞춘다. 값의 크기는 검증하지 않는다.
_QUANTITY_RE = re.compile(
    r"[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+|Ki|Mi|Gi|Ti|Pi|Ei|n|u|m|k|M|G|T|P|E)?",
    re.ASCII,
)


@dataclass(frozen=True)
class OperatorSettings:
    """operator가 쓰는 설정. 수량은 쿠버네티스 표기 문자열 그대로 매니페스트에 넣는다."""

    quota_cpu: str
    quota_memory: str
    quota_storage: str
    quota_pvc: int
    ingress_namespace: str
    ingress_pod_label: tuple[str, str]  # (키, 값)
    reconcile_interval_s: float
    retry_s: float
    request_timeout_s: float
    # 배치 실패(`PodScheduled=False`)를 `unschedulable`로 보기까지의 시간(component-operator-workspace).
    unschedulable_timeout_s: float
    # 접속 호스트의 뒤 부분과 URL의 scheme·포트(domain-workspace-notebook). 포트 None은 scheme의 기본 포트.
    workspace_host_domain: str
    workspace_url_scheme: str
    workspace_url_port: int | None
    # 고아 사용 구간 훑기 주기이자 "마지막 확인이 이보다 오래됨" 기준(component-metering).
    # 기본값을 둬 설정을 직접 만드는 테스트가 이 값을 몰라도 되게 한다.
    usage_sweep_interval_s: float = float(DEFAULT_USAGE_SWEEP_INTERVAL_S)
    # 일 집계 주기(component-billing-daily). 집계는 잠금으로 하나만 돌아 하한은 양수뿐이다.
    billing_interval_s: float = float(DEFAULT_BILLING_INTERVAL_S)
    # 유휴 자동 중지(component-idle-stop): 활동 없이 이만큼 지나면 멈춘다. 모든 유저에게 같다.
    idle_timeout_s: float = float(DEFAULT_IDLE_TIMEOUT_S)
    # 노트북에 붙는 주소. None이면 클러스터 안 Service 주소, 값이 있으면 그 주소에 Host 헤더를 붙인다
    # (클러스터 밖 operator, 클러스터 테스트).
    notebook_endpoint: str | None = None


def _quantity(name: str, default: str) -> str:
    """0보다 큰 쿠버네티스 수량(`2`, `500m`, `4Gi` 등). 원래 문자열을 돌려준다."""
    raw = os.getenv(name, default)
    if _QUANTITY_RE.fullmatch(raw) is None:
        raise RuntimeError(f"{name}는 쿠버네티스 수량(예: 2, 4Gi)이어야 합니다.")
    value = parse_quantity(raw)
    if value <= 0:
        raise RuntimeError(f"{name}는 0보다 커야 합니다.")
    return raw


def _positive_int(name: str, default: str) -> int:
    """1 이상의 정수(ASCII 숫자만)."""
    raw = os.getenv(name, default)
    # int()는 공백·`_`·`+`·유니코드 숫자도 받으므로 ASCII 숫자만 허용한다.
    if not (raw.isascii() and raw.isdigit()) or int(raw) < 1:
        raise RuntimeError(f"{name}는 1 이상의 정수여야 합니다.")
    return int(raw)


# 초 설정의 상한(1년). 더 큰 값은 쓸 일이 없고, 아주 큰 값은 `timedelta`·시각 계산이 반영 중에 넘친다
# (시작 때 막지 않으면 에러 로그만 남고 기능이 조용히 멈춘다).
MAX_SECONDS = 365 * 24 * 3600


def _positive_seconds(name: str, default: str) -> float:
    """0보다 크고 1년 이하인 유한한 숫자(초)."""
    raw = os.getenv(name, default)
    message = f"{name}는 0보다 크고 {MAX_SECONDS} 이하인 숫자(초)여야 합니다."
    try:
        value = float(raw)
    except ValueError:
        raise RuntimeError(message) from None
    # float()는 "nan"·"inf"도 받으므로 유한한 양수만 허용한다.
    if not math.isfinite(value) or value <= 0 or value > MAX_SECONDS:
        raise RuntimeError(message)
    return value


def _namespace(name: str, default: str) -> str:
    """네임스페이스 이름 형식."""
    raw = os.getenv(name, default)
    if not is_namespace_name(raw):
        raise RuntimeError(f"{name}는 네임스페이스 이름 형식이어야 합니다.")
    return raw


def _label(name: str, default: str) -> tuple[str, str]:
    """`키=값` 하나. 키·값이 라벨 문법에 맞아야 한다(틀리면 모든 apply가 거절되므로 시작 때 막는다)."""
    raw = os.getenv(name, default)
    key, sep, value = raw.partition("=")
    if not sep or not is_label_key(key) or not is_label_value(value):
        raise RuntimeError(f"{name}는 라벨 문법에 맞는 `키=값` 하나여야 합니다.")
    return key, value


def _dns_name(name: str, default: str, max_length: int) -> str:
    """DNS 이름(소문자 label들). Ingress 호스트에 그대로 들어가므로 시작 때 막는다."""
    raw = os.getenv(name, default)
    if not is_dns_name(raw, max_length=max_length):
        raise RuntimeError(
            f"{name}는 소문자 DNS 이름(예: 127.0.0.1.sslip.io, {max_length}자 이하)이어야 합니다."
        )
    return raw


def _choice(name: str, default: str, choices: tuple[str, ...]) -> str:
    """정해진 값 중 하나."""
    raw = os.getenv(name, default)
    if raw not in choices:
        raise RuntimeError(f"{name}는 {', '.join(choices)} 중 하나여야 합니다.")
    return raw


def _optional_port(name: str, default: str) -> int | None:
    """빈 값(None)이거나 1~65535의 정수(ASCII 숫자만)."""
    raw = os.getenv(name, default)
    if raw == "":
        return None
    if not (raw.isascii() and raw.isdigit()) or not 1 <= int(raw) <= _PORT_MAX:
        raise RuntimeError(f"{name}는 빈 값이거나 1~{_PORT_MAX}의 정수여야 합니다.")
    return int(raw)


def _optional_endpoint(name: str) -> str | None:
    """빈 값(None)이거나 `http(s)://호스트[:포트]`. 경로·쿼리·조각·사용자 정보는 받지 않는다."""
    raw = os.getenv(name, "")
    if raw == "":
        return None
    error = RuntimeError(
        f"{name}는 빈 값이거나 http(s)://호스트[:포트] 형식이어야 합니다(경로 없이)."
    )
    try:
        parts = urlsplit(raw)
        port = parts.port  # 범위를 벗어나면 ValueError
    except ValueError:
        raise error from None
    if (
        parts.scheme not in _URL_SCHEMES
        or not parts.hostname
        or parts.path
        or parts.query
        or parts.fragment
        or parts.username is not None
        or raw != raw.strip()
        or (port is not None and port == 0)
    ):
        raise error
    return raw


def load_operator_settings() -> OperatorSettings:
    """환경 변수를 읽어 설정을 만든다. 하나라도 틀리면 RuntimeError."""
    reconcile_interval_s = _positive_seconds(
        "OPERATOR_RECONCILE_INTERVAL_S", DEFAULT_RECONCILE_INTERVAL_S
    )
    usage_sweep_interval_s = _positive_seconds(
        "OPERATOR_USAGE_SWEEP_INTERVAL_S", DEFAULT_USAGE_SWEEP_INTERVAL_S
    )
    if (
        usage_sweep_interval_s
        < reconcile_interval_s * USAGE_SWEEP_MIN_RECONCILE_MULTIPLE
    ):
        raise RuntimeError(
            "OPERATOR_USAGE_SWEEP_INTERVAL_S는 OPERATOR_RECONCILE_INTERVAL_S의 "
            f"{USAGE_SWEEP_MIN_RECONCILE_MULTIPLE}배 이상이어야 합니다."
        )
    return OperatorSettings(
        quota_cpu=_quantity("TENANT_QUOTA_CPU", DEFAULT_QUOTA_CPU),
        quota_memory=_quantity("TENANT_QUOTA_MEMORY", DEFAULT_QUOTA_MEMORY),
        quota_storage=_quantity("TENANT_QUOTA_STORAGE", DEFAULT_QUOTA_STORAGE),
        quota_pvc=_positive_int("TENANT_QUOTA_PVC", DEFAULT_QUOTA_PVC),
        ingress_namespace=_namespace("INGRESS_NAMESPACE", DEFAULT_INGRESS_NAMESPACE),
        ingress_pod_label=_label("INGRESS_POD_LABEL", DEFAULT_INGRESS_POD_LABEL),
        reconcile_interval_s=reconcile_interval_s,
        retry_s=_positive_seconds("OPERATOR_RETRY_S", DEFAULT_RETRY_S),
        request_timeout_s=load_k8s_request_timeout(),
        unschedulable_timeout_s=_positive_seconds(
            "WORKSPACE_UNSCHEDULABLE_TIMEOUT_S", DEFAULT_UNSCHEDULABLE_TIMEOUT_S
        ),
        workspace_host_domain=_dns_name(
            "WORKSPACE_HOST_DOMAIN",
            DEFAULT_WORKSPACE_HOST_DOMAIN,
            WORKSPACE_HOST_DOMAIN_MAX_LENGTH,
        ),
        workspace_url_scheme=_choice(
            "WORKSPACE_URL_SCHEME", DEFAULT_WORKSPACE_URL_SCHEME, _URL_SCHEMES
        ),
        workspace_url_port=_optional_port(
            "WORKSPACE_URL_PORT", DEFAULT_WORKSPACE_URL_PORT
        ),
        usage_sweep_interval_s=usage_sweep_interval_s,
        billing_interval_s=_positive_seconds(
            "OPERATOR_BILLING_INTERVAL_S", DEFAULT_BILLING_INTERVAL_S
        ),
        idle_timeout_s=_positive_seconds(
            "OPERATOR_IDLE_TIMEOUT_S", DEFAULT_IDLE_TIMEOUT_S
        ),
        notebook_endpoint=_optional_endpoint("OPERATOR_NOTEBOOK_ENDPOINT"),
    )
