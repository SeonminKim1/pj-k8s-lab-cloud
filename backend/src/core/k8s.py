"""쿠버네티스 API 클라이언트와 설정. CR 저장소(`repository/`)와 operator의 래퍼가 함께 쓴다.

API는 lifespan이 클라이언트를 하나 만들어 `app.state`에 두고 종료 때 닫는다.
"""

import math
import os

from kubernetes import client, config

DEFAULT_REQUEST_TIMEOUT_S = 5.0
_TIMEOUT_ERROR = "K8S_REQUEST_TIMEOUT_S는 0보다 큰 숫자(초)여야 합니다."


def load_k8s_request_timeout() -> float:
    """`K8S_REQUEST_TIMEOUT_S`(요청 하나의 타임아웃, 초)를 읽는다. 틀리면 RuntimeError(기동 실패)."""
    raw = os.getenv("K8S_REQUEST_TIMEOUT_S", str(DEFAULT_REQUEST_TIMEOUT_S))
    try:
        timeout = float(raw)
    except ValueError:
        raise RuntimeError(_TIMEOUT_ERROR) from None
    # float()는 "nan"·"inf"도 받으므로 유한한 양수만 허용한다.
    if not math.isfinite(timeout) or timeout <= 0:
        raise RuntimeError(_TIMEOUT_ERROR)
    return timeout


def build_k8s_api_client() -> client.ApiClient:
    """클러스터 안이면 서비스 계정, 밖이면 kubeconfig(현재 컨텍스트)로 클라이언트를 만든다.

    전역 기본 설정을 바꾸지 않게 새 `Configuration`에 읽는다.
    자동 재시도는 끈다: 설정이 없으면 urllib3 기본값으로 연결 실패를 3번 더 시도해
    요청 하나가 타임아웃의 4배까지 걸린다. 재시도는 호출하는 쪽이 정한다.
    """
    configuration = client.Configuration()
    configuration.retries = 0
    if os.getenv("KUBERNETES_SERVICE_HOST"):
        config.load_incluster_config(client_configuration=configuration)
        return client.ApiClient(configuration)
    # persist_config=False: 토큰을 갱신해도 개발자의 kubeconfig 파일을 고쳐 쓰지 않는다.
    return config.new_client_from_config(
        persist_config=False, client_configuration=configuration
    )
