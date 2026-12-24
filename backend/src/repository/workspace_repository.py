"""`Workspace` CR 접근. CR은 원하는 상태의 저장소라 `repository/`에 둔다(레이어 규칙의 예외).

네임스페이스는 유저 ID로 여기서만 정하고, 쿠버네티스 에러는 내부 예외로 바꾼다.
그 밖의 에러(권한 없음, 스키마 위반, 5xx, 연결 실패·타임아웃)는 바꾸지 않고 올린다(500).
"""

from kubernetes.client import CustomObjectsApi
from kubernetes.client.exceptions import ApiException

from src.models.k8s_names import namespace_for
from src.models.workspace_models import (
    CRD_GROUP,
    CRD_VERSION,
    IDLE_STOPPED_GENERATION_ANNOTATION,
    WORKSPACE_PLURAL,
    Workspace,
    WorkspaceDesiredState,
    WorkspaceSpec,
    WorkspaceStatus,
    build_workspace_body,
)
from src.repository.k8s_common import (
    QUOTA_EXCEEDED_MESSAGE,
    QUOTA_NOT_READY_MESSAGE,
    call_k8s,
    error_kind,
    error_message,
)

# 지워지는 중인 네임스페이스 안 생성 거절(`unable to create new content in namespace ... because it
# is being terminated`). `tests/k8s/`가 실제 클러스터로 확인한다.
_NAMESPACE_TERMINATING_MESSAGE = "being terminated"


class WorkspaceAlreadyExists(Exception):
    """같은 이름의 Workspace가 있다(정리 중 포함)."""


class WorkspaceQuotaExceeded(Exception):
    """ResourceQuota `count/workspaces.k8slab.io` 한도를 넘었다."""


class WorkspaceQuotaNotReady(Exception):
    """Quota 컨트롤러가 아직 사용량을 계산하지 않아 생성을 거절했다."""


class NamespaceNotFound(Exception):
    """유저 네임스페이스가 아직 없다(Tenant가 준비되지 않음)."""


class NamespaceTerminating(Exception):
    """유저 네임스페이스가 지워지는 중이다(Tenant가 다시 준비될 때까지 만들 수 없음)."""


class WorkspaceNotFound(Exception):
    """변경·삭제할 Workspace가 없다."""


class WorkspaceRepository:
    """Workspace CR의 만들기·조회·목록·원하는 상태 변경·삭제."""

    def __init__(self, api: CustomObjectsApi, request_timeout_s: float) -> None:
        self._api = api
        self._timeout = request_timeout_s

    async def create(
        self, *, owner_id: str, name: str, spec: WorkspaceSpec
    ) -> Workspace:
        """Workspace를 만든다. 모르는 필드는 Strict 검증으로 거절된다(기본 Warn은 조용히 버린다)."""
        namespace = namespace_for(owner_id)
        body = build_workspace_body(name=name, namespace=namespace, spec=spec)
        try:
            obj = await call_k8s(
                self._api.create_namespaced_custom_object,
                request_timeout_s=self._timeout,
                group=CRD_GROUP,
                version=CRD_VERSION,
                namespace=namespace,
                plural=WORKSPACE_PLURAL,
                body=body,
                field_validation="Strict",
            )
        except ApiException as error:
            if error.status == 409:
                raise WorkspaceAlreadyExists from error
            if error.status == 403:
                message = error_message(error)
                if QUOTA_EXCEEDED_MESSAGE in message:
                    raise WorkspaceQuotaExceeded from error
                if QUOTA_NOT_READY_MESSAGE in message:
                    raise WorkspaceQuotaNotReady from error
                if _NAMESPACE_TERMINATING_MESSAGE in message:
                    raise NamespaceTerminating from error
            if error.status == 404 and error_kind(error) == "namespaces":
                raise NamespaceNotFound from error
            raise
        return Workspace.from_k8s(obj)

    async def get(self, owner_id: str, name: str) -> Workspace | None:
        """Workspace 하나. 없으면 None. 정리 중이어도 돌려준다(`deleting`으로 구분)."""
        try:
            obj = await call_k8s(
                self._api.get_namespaced_custom_object,
                request_timeout_s=self._timeout,
                group=CRD_GROUP,
                version=CRD_VERSION,
                namespace=namespace_for(owner_id),
                plural=WORKSPACE_PLURAL,
                name=name,
            )
        except ApiException as error:
            if error.status == 404:
                return None
            raise
        return Workspace.from_k8s(obj)

    async def set_desired_state(
        self, *, owner_id: str, name: str, desired_state: WorkspaceDesiredState
    ) -> Workspace:
        """`spec.desiredState`만 merge patch한다. status는 건드리지 않는다. 정리 중인 CR도 바뀐다."""
        try:
            obj = await call_k8s(
                self._api.patch_namespaced_custom_object,
                request_timeout_s=self._timeout,
                group=CRD_GROUP,
                version=CRD_VERSION,
                namespace=namespace_for(owner_id),
                plural=WORKSPACE_PLURAL,
                name=name,
                # 클라이언트의 dict 본문 기본 Content-Type은 merge patch다.
                body={"spec": {"desiredState": desired_state.value}},
            )
        except ApiException as error:
            if error.status == 404:
                raise WorkspaceNotFound from error
            raise
        return Workspace.from_k8s(obj)

    async def delete(self, owner_id: str, name: str) -> None:
        """Foreground 전파로 지운다(하위 리소스가 지워진 뒤 CR이 사라진다). 이미 정리 중이면 성공이다."""
        try:
            await call_k8s(
                self._api.delete_namespaced_custom_object,
                request_timeout_s=self._timeout,
                group=CRD_GROUP,
                version=CRD_VERSION,
                namespace=namespace_for(owner_id),
                plural=WORKSPACE_PLURAL,
                name=name,
                propagation_policy="Foreground",
            )
        except ApiException as error:
            if error.status == 404:
                raise WorkspaceNotFound from error
            raise

    async def patch_status(
        self, *, namespace: str, name: str, status: WorkspaceStatus
    ) -> bool:
        """status 서브리소스에 `phase`·`reason`·`observedGeneration`·`url`을 쓴다. operator만 부른다.

        네임스페이스를 직접 받는다: `tenant_not_found`는 유저 네임스페이스가 아닌 곳의 CR에도 써야 한다.
        merge patch라 None은 null로 보내 그 필드를 지운다. CR이 없으면(404, 반영 중 지워짐) False.
        """
        try:
            await call_k8s(
                self._api.patch_namespaced_custom_object_status,
                request_timeout_s=self._timeout,
                group=CRD_GROUP,
                version=CRD_VERSION,
                namespace=namespace,
                plural=WORKSPACE_PLURAL,
                name=name,
                body={"status": status.model_dump(mode="json", by_alias=True)},
                _content_type="application/merge-patch+json",
            )
        except ApiException as error:
            if error.status == 404:
                return False
            raise
        return True

    async def stop_idle(
        self, *, namespace: str, name: str, resource_version: str, idle_generation: int
    ) -> bool:
        """유휴 자동 중지: `desiredState=Stopped`와 사유 annotation을 한 merge patch로 쓴다. operator만 부른다.

        본문의 `metadata.resourceVersion`이 조건이 된다: 읽은 뒤 CR이 바뀌었으면(유저의 시작·중지 요청 등)
        API 서버가 409로 거절한다. idle_generation은 이 patch로 오를 generation(읽은 값 + 1)이다.
        409·404면 False(다음 반영에서 다시 판정한다), 성공하면 True. 그 밖의 실패는 올린다.
        """
        # 빈 값이면 조건 없는 patch가 되어 유저 요청을 덮어쓸 수 있다.
        if not resource_version:
            raise ValueError("resourceVersion 없이 유휴 자동 중지를 쓰지 않는다")
        body = {
            "metadata": {
                "resourceVersion": resource_version,
                "annotations": {
                    IDLE_STOPPED_GENERATION_ANNOTATION: str(idle_generation)
                },
            },
            "spec": {"desiredState": WorkspaceDesiredState.STOPPED.value},
        }
        try:
            await call_k8s(
                self._api.patch_namespaced_custom_object,
                request_timeout_s=self._timeout,
                group=CRD_GROUP,
                version=CRD_VERSION,
                namespace=namespace,
                plural=WORKSPACE_PLURAL,
                name=name,
                body=body,
                _content_type="application/merge-patch+json",
            )
        except ApiException as error:
            if error.status in (404, 409):
                return False
            raise
        return True

    # 내장 `list`를 가리므로 맨 끝에 둔다(뒤에 오는 메서드의 `list[...]` 주석이 이 메서드를 가리키게 된다).
    async def list(self, owner_id: str) -> list[Workspace]:
        """유저의 Workspace 전체(정리 중 포함, 정렬 안 함). 네임스페이스가 없으면 빈 목록이다."""
        result = await call_k8s(
            self._api.list_namespaced_custom_object,
            request_timeout_s=self._timeout,
            group=CRD_GROUP,
            version=CRD_VERSION,
            namespace=namespace_for(owner_id),
            plural=WORKSPACE_PLURAL,
        )
        return [Workspace.from_k8s(item) for item in result["items"]]
