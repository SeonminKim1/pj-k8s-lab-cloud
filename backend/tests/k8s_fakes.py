"""CR 저장소 단위 테스트용 가짜 `CustomObjectsApi`와 쿠버네티스 에러."""

import json
from typing import Any

from kubernetes.client.exceptions import ApiException


def api_error(status: int, message: str = "", kind: str | None = None) -> ApiException:
    """쿠버네티스 Status 본문을 가진 ApiException."""
    body: dict[str, Any] = {"kind": "Status", "code": status, "message": message}
    if kind is not None:
        body["details"] = {"kind": kind}
    return ApiException(status=status, reason="", body=json.dumps(body))


class FakeCustomObjectsApi:
    """메서드 이름별로 돌려줄 값 또는 던질 예외를 정해 두고, 받은 인자를 기록한다."""

    def __init__(self) -> None:
        self.calls: list[tuple[str, dict[str, Any]]] = []
        # 메서드 이름 → 돌려줄 값(dict) 또는 던질 예외. 여러 번 부르면 앞에서부터 하나씩 쓴다.
        self.results: dict[str, list[Any]] = {}

    def set_result(self, method: str, *results: Any) -> None:
        """method가 차례로 돌려줄 값·예외를 정한다."""
        self.results[method] = list(results)

    def _call(self, method: str, kwargs: dict[str, Any]) -> Any:
        self.calls.append((method, kwargs))
        result = self.results[method].pop(0)
        if isinstance(result, BaseException):
            raise result
        return result

    def create_namespaced_custom_object(self, **kwargs: Any) -> Any:
        return self._call("create_namespaced_custom_object", kwargs)

    def get_namespaced_custom_object(self, **kwargs: Any) -> Any:
        return self._call("get_namespaced_custom_object", kwargs)

    def list_namespaced_custom_object(self, **kwargs: Any) -> Any:
        return self._call("list_namespaced_custom_object", kwargs)

    def patch_namespaced_custom_object(self, **kwargs: Any) -> Any:
        return self._call("patch_namespaced_custom_object", kwargs)

    def delete_namespaced_custom_object(self, **kwargs: Any) -> Any:
        return self._call("delete_namespaced_custom_object", kwargs)

    def patch_namespaced_custom_object_status(self, **kwargs: Any) -> Any:
        return self._call("patch_namespaced_custom_object_status", kwargs)

    def create_cluster_custom_object(self, **kwargs: Any) -> Any:
        return self._call("create_cluster_custom_object", kwargs)

    def get_cluster_custom_object(self, **kwargs: Any) -> Any:
        return self._call("get_cluster_custom_object", kwargs)

    def patch_cluster_custom_object_status(self, **kwargs: Any) -> Any:
        return self._call("patch_cluster_custom_object_status", kwargs)


class FakeK8sApiClient:
    """lifespan 테스트용 쿠버네티스 클라이언트. 닫혔는지만 기록하고 클러스터에 붙지 않는다."""

    def __init__(self) -> None:
        self.closed = False

    def close(self) -> None:
        self.closed = True
