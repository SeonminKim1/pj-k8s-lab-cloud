"""`Tenant` CR 접근(클러스터 스코프, 이름 = 유저 ID). CR 저장소라 `repository/`에 둔다."""

from kubernetes.client import CustomObjectsApi
from kubernetes.client.exceptions import ApiException

from src.models.tenant_models import TENANT_PLURAL, Tenant, build_tenant_body
from src.models.workspace_models import CRD_GROUP, CRD_VERSION
from src.repository.k8s_common import call_k8s


class TenantRepository:
    """Tenant CR의 멱등 생성과 조회. 그 밖의 에러는 바꾸지 않고 올린다(500)."""

    def __init__(self, api: CustomObjectsApi, request_timeout_s: float) -> None:
        self._api = api
        self._timeout = request_timeout_s

    async def ensure(self, user_id: str) -> Tenant:
        """Tenant를 만든다. 이미 있으면(409) 조회해 돌려준다. 동시에 불러도 결과가 같다."""
        try:
            obj = await call_k8s(
                self._api.create_cluster_custom_object,
                request_timeout_s=self._timeout,
                group=CRD_GROUP,
                version=CRD_VERSION,
                plural=TENANT_PLURAL,
                body=build_tenant_body(user_id),
                field_validation="Strict",
            )
        except ApiException as error:
            if error.status != 409:
                raise
            tenant = await self.get(user_id)
            # Tenant는 지우지 않으므로 409 뒤에는 항상 있다. 없으면 예상 밖이라 올린다(500).
            if tenant is None:
                raise RuntimeError(f"Tenant가 409 뒤에 없습니다: {user_id}") from error
            return tenant
        return Tenant.from_k8s(obj)

    async def get(self, user_id: str) -> Tenant | None:
        """Tenant 하나. 없으면 None."""
        try:
            obj = await call_k8s(
                self._api.get_cluster_custom_object,
                request_timeout_s=self._timeout,
                group=CRD_GROUP,
                version=CRD_VERSION,
                plural=TENANT_PLURAL,
                name=user_id,
            )
        except ApiException as error:
            if error.status == 404:
                return None
            raise
        return Tenant.from_k8s(obj)
